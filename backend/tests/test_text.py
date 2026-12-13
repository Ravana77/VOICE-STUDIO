from pathlib import Path

import numpy as np
import pytest

from voice_studio.engines import SpeechEngine, SynthesisRequest, SynthesisResult
from voice_studio.engines.mock import MockEngine
from voice_studio.synth import LongSynthesis
from voice_studio.text import split_text


def test_short_text_is_one_part():
    parts = split_text("Hello there. How are you?")
    assert [p.text for p in parts] == ["Hello there. How are you?"]
    assert parts[0].paragraph_end


def test_paragraphs_and_sentences():
    text = ("One. " * 150).strip() + "\n\nSecond paragraph here."
    parts = split_text(text, limit=200)
    assert all(len(p.text) <= 200 for p in parts)
    assert parts[-1].text == "Second paragraph here."
    assert parts[-2].paragraph_end and not parts[0].paragraph_end
    # Nothing is lost or reordered.
    assert " ".join(p.text for p in parts).split() == text.split()


def test_hindi_danda_and_tamil():
    hindi = "यह पहला वाक्य है। यह दूसरा वाक्य है। " * 20
    tamil = "இது ஒரு சோதனை. இது இரண்டாவது வாக்கியம். " * 20
    for text in (hindi, tamil):
        parts = split_text(text, limit=120)
        assert len(parts) > 1 and all(len(p.text) <= 120 for p in parts)
        assert all(p.text.endswith(("।", ".")) for p in parts)


def test_long_sentence_without_punctuation_and_long_word():
    words = " ".join(["word"] * 400)
    parts = split_text(words, limit=100)
    assert all(len(p.text) <= 100 for p in parts) and " ".join(p.text for p in parts) == words
    assert all(len(p.text) <= 50 for p in split_text("x" * 230, limit=50))


def test_empty_text():
    assert split_text("   \n\n  ") == []
    with pytest.raises(ValueError):
        LongSynthesis(SynthesisRequest(" ", "en", None, "", {}))


def _request(text):
    return SynthesisRequest(text=text, language="en", reference_wav=None, reference_text="", settings={})


def test_long_synthesis_joins_parts_with_pauses_and_reports_progress():
    engine = MockEngine()
    job = LongSynthesis(_request(("A short sentence here. " * 60).strip()), limit=200)
    seen = []
    audio, sr = job.run(engine, seen.append)
    assert len(job.parts) > 3 and sr == 24_000
    assert seen == sorted(seen) and seen[-1] == 1.0
    assert audio.dtype == np.float32 and len(audio) > 24_000 * 0.25 * (len(job.parts) - 1)


class FailsOnce(SpeechEngine):
    """Fails on the third part the first time, like running out of GPU memory midway."""

    def __init__(self):
        self.calls = []
        self.failed = False

    def info(self):
        return MockEngine().info()

    def load(self, device):
        pass

    def unload(self):
        pass

    @property
    def loaded(self):
        return True

    def synthesize(self, request, progress=None):
        self.calls.append(request.text)
        if len(self.calls) == 3 and not self.failed:
            self.failed = True
            raise RuntimeError("CUDA out of memory")
        return SynthesisResult(audio=np.ones(10, dtype=np.float32) * 0.1, sample_rate=1000)


def test_retry_carries_on_from_the_failed_part():
    engine = FailsOnce()
    job = LongSynthesis(_request("One. " * 40 + "\n\nTwo."), limit=20)
    with pytest.raises(RuntimeError):
        job.run(engine)
    done_before = len(job.audio)
    audio, sr = job.run(engine)
    assert done_before == 2
    # Each part was made exactly once, except the one that failed.
    assert len(engine.calls) == len(job.parts) + 1
    assert sr == 1000 and len(audio) > 10 * len(job.parts)
