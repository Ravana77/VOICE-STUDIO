import numpy as np
import pytest

from voice_studio.engines import SynthesisRequest, get_engine


def _req(text="Hello there world", **settings):
    return SynthesisRequest(text=text, language="en", reference_wav=None, reference_text="", settings=settings)


def test_mock_engine_produces_audio():
    engine = get_engine("mock")
    result = engine.synthesize(_req())
    assert result.sample_rate == 24_000
    assert result.audio.dtype == np.float32
    assert 0 < len(result.audio) / result.sample_rate <= 30
    assert np.abs(result.audio).max() <= 1.0


def test_speed_changes_length():
    engine = get_engine("mock")
    slow = engine.synthesize(_req(speed=0.5))
    fast = engine.synthesize(_req(speed=2.0))
    assert len(slow.audio) > len(fast.audio)


def test_rejects_unsupported_settings_and_empty_text():
    engine = get_engine("mock")
    with pytest.raises(ValueError):
        engine.synthesize(_req(pitch=3))
    with pytest.raises(ValueError):
        engine.synthesize(_req(speed=5))
    with pytest.raises(ValueError):
        engine.synthesize(_req(text="   "))
