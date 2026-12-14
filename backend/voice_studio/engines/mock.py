"""A test engine that makes a short tone instead of speech.

It lets the whole app (library, studio, history, downloads) be built and tested
on machines without a GPU or model files. The UI labels it clearly as a test
engine; it never pretends to be real speech.
"""

from __future__ import annotations

import numpy as np

from .base import EngineInfo, ProgressFn, SettingSpec, SpeechEngine, SynthesisRequest, SynthesisResult

SAMPLE_RATE = 24_000


class MockEngine(SpeechEngine):
    def __init__(self) -> None:
        self._loaded = False

    def info(self) -> EngineInfo:
        return EngineInfo(
            id="mock",
            name="Test tone engine",
            description="Makes a short tone, not speech. Used to test the app without a speech model.",
            languages=("en", "ta", "hi", "si"),
            sample_rate=SAMPLE_RATE,
            licence="MIT (part of Voice Studio)",
            commercial_use=True,
            needs_reference_text=False,
            is_test_engine=True,
            clones_voice=False,
            settings=(
                SettingSpec(
                    key="speed",
                    label="Speed",
                    kind="number",
                    default=1.0,
                    minimum=0.5,
                    maximum=2.0,
                    step=0.05,
                    help="Shorter or longer output.",
                ),
            ),
        )

    @property
    def loaded(self) -> bool:
        return self._loaded

    def load(self, device: str) -> None:
        self._loaded = True

    def unload(self) -> None:
        self._loaded = False

    def synthesize(self, request: SynthesisRequest, progress: ProgressFn | None = None) -> SynthesisResult:
        if not request.text.strip():
            raise ValueError("Text is empty")
        settings = self.validate_settings(request.settings)
        if not self._loaded:
            self.load("cpu")
        words = max(1, len(request.text.split()))
        seconds = min(30.0, 0.35 * words / settings["speed"])
        t = np.arange(int(seconds * SAMPLE_RATE), dtype=np.float32) / SAMPLE_RATE
        tone = 0.2 * np.sin(2 * np.pi * 220.0 * t)
        fade = min(len(t) // 10, SAMPLE_RATE // 20)
        if fade:
            ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
            tone[:fade] *= ramp
            tone[-fade:] *= ramp[::-1]
        if progress:
            progress(1.0)
        return SynthesisResult(audio=tone.astype(np.float32), sample_rate=SAMPLE_RATE)
