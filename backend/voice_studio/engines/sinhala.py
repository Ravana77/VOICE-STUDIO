"""Sinhala standard voice: "Dilu" (chaturadilan/dilu-tts), a Piper VITS voice.

This is NOT voice cloning. It always speaks in one fixed female Sinhala voice;
the selected voice sample isn't used. No open model that clones voices in
Sinhala was found (see MODEL_COMPARISON.md), so this is offered as the honest
next best thing and labelled experimental.

Model: MIT licence, about 61 MB, 22.05 kHz. Runtime: piper-tts (GPL-3.0),
which bundles espeak-ng for Sinhala pronunciation and runs on the processor.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

import numpy as np

from .base import EngineInfo, ProgressFn, SettingSpec, SpeechEngine, SynthesisRequest, SynthesisResult
from .f5 import _cached, hf_cache

REPO = "chaturadilan/dilu-tts"
MODEL_FILE = "onnx/si_LK-dilu-medium.onnx"
CONFIG_FILE = "onnx/si_LK-dilu-medium.onnx.json"
DOWNLOAD_SIZE_MB = 65


def downloaded(base: Path | None = None) -> bool:
    if importlib.util.find_spec("huggingface_hub") is None:
        return False
    cache = hf_cache(base)
    return all(_cached(REPO, f, cache) for f in (MODEL_FILE, CONFIG_FILE))


def download(base: Path | None = None) -> None:
    from huggingface_hub import hf_hub_download

    cache = hf_cache(base)
    cache.mkdir(parents=True, exist_ok=True)
    for f in (MODEL_FILE, CONFIG_FILE):
        hf_hub_download(repo_id=REPO, filename=f, cache_dir=str(cache))


class SinhalaEngine(SpeechEngine):
    download_size_mb = DOWNLOAD_SIZE_MB

    def __init__(self, base_dir: Path | None = None) -> None:
        self._base = base_dir
        self._voice = None

    def info(self) -> EngineInfo:
        return EngineInfo(
            id="dilu-si",
            name="Dilu (Sinhala standard voice)",
            description=(
                "Experimental. Speaks Sinhala in one fixed female voice. It does not clone: "
                "your voice sample isn't used. Medium quality; standard Sinhala spelling works best."
            ),
            languages=("si",),
            sample_rate=22_050,
            licence="Model MIT · Piper runtime GPL-3.0",
            commercial_use=True,
            needs_reference_text=False,
            experimental=True,
            clones_voice=False,
            settings=(
                SettingSpec("speed", "Speed", "number", 1.0, 0.7, 1.4, 0.05, help="Slower or faster speech."),
            ),
        )

    def availability(self) -> tuple[bool, str]:
        if importlib.util.find_spec("piper_tts") is None:
            return False, "The Sinhala voice software (Piper) isn't installed. Run setup with the speech engine option."
        if not downloaded(self._base):
            return False, f"The Sinhala voice isn't downloaded yet (about {DOWNLOAD_SIZE_MB} MB)."
        return True, ""

    def preferred_device(self, preference: str) -> str:
        return "cpu"  # small model; the processor is fast enough and keeps the graphics card free

    def download(self) -> None:
        download(self._base)

    @property
    def loaded(self) -> bool:
        return self._voice is not None

    def load(self, device: str) -> None:
        if self._voice is not None:
            return
        cache = hf_cache(self._base)
        model, config = _cached(REPO, MODEL_FILE, cache), _cached(REPO, CONFIG_FILE, cache)
        if not model or not config:
            raise RuntimeError("The Sinhala voice isn't downloaded yet.")
        from piper_tts import PiperVoice

        self._voice = PiperVoice.load(model, config_path=config, use_cuda=False)

    def unload(self) -> None:
        self._voice = None

    def synthesize(self, request: SynthesisRequest, progress: ProgressFn | None = None) -> SynthesisResult:
        if not request.text.strip():
            raise ValueError("Text is empty")
        settings = self.validate_settings(request.settings)
        if self._voice is None:
            raise RuntimeError("Model not loaded")
        from piper_tts import SynthesisConfig

        config = SynthesisConfig(length_scale=1.0 / float(settings["speed"]))
        chunks = list(self._voice.synthesize(request.text.strip(), syn_config=config))
        if not chunks:
            raise RuntimeError("The Sinhala voice produced no audio for this text.")
        audio = np.concatenate([np.asarray(c.audio_float_array, dtype=np.float32).reshape(-1) for c in chunks])
        if progress:
            progress(1.0)
        return SynthesisResult(audio=audio, sample_rate=int(chunks[0].sample_rate))
