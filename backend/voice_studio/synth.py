"""Run one generation as a series of parts and join the audio."""

from __future__ import annotations

from typing import Callable

import numpy as np

from .engines import SpeechEngine, SynthesisRequest
from .text import split_text

SENTENCE_PAUSE_S = 0.25
PARAGRAPH_PAUSE_S = 0.6


class LongSynthesis:
    """Keeps finished parts, so a retry (for example on the CPU) carries on where it stopped."""

    def __init__(self, request: SynthesisRequest, limit: int | None = None) -> None:
        self.request = request
        self.parts = split_text(request.text, limit) if limit else split_text(request.text)
        if not self.parts:
            raise ValueError("Text is empty")
        self.audio: list[np.ndarray] = []
        self.sample_rate: int | None = None

    def run(self, engine: SpeechEngine, progress: Callable[[float], None] | None = None,
            should_stop: Callable[[], bool] | None = None) -> tuple[np.ndarray, int]:
        total = len(self.parts)
        for index in range(len(self.audio), total):
            if should_stop and should_stop():
                raise InterruptedError("Cancelled")
            part = self.parts[index]
            sub = SynthesisRequest(
                text=part.text,
                language=self.request.language,
                reference_wav=self.request.reference_wav,
                reference_text=self.request.reference_text,
                settings=self.request.settings,
            )

            def part_progress(fraction: float, index: int = index) -> None:
                if progress:
                    progress((index + max(0.0, min(1.0, fraction))) / total)

            result = engine.synthesize(sub, part_progress)
            if self.sample_rate is None:
                self.sample_rate = result.sample_rate
            elif result.sample_rate != self.sample_rate:
                raise RuntimeError("The engine changed sample rate between parts.")
            audio = np.asarray(result.audio, dtype=np.float32).reshape(-1)
            if index < total - 1:
                pause = PARAGRAPH_PAUSE_S if part.paragraph_end else SENTENCE_PAUSE_S
                audio = np.concatenate([audio, np.zeros(int(pause * self.sample_rate), dtype=np.float32)])
            self.audio.append(audio)
            if progress:
                progress((index + 1) / total)
        joined = np.concatenate(self.audio) if self.audio else np.zeros(0, dtype=np.float32)
        return joined, int(self.sample_rate or 24_000)
