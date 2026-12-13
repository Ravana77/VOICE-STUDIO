"""Engines used only by the automated tests (enabled with VOICE_STUDIO_TEST_ENGINES=1)."""

from __future__ import annotations

import time
from dataclasses import replace

from .base import ProgressFn, SynthesisRequest, SynthesisResult
from .mock import MockEngine


class SlowEngine(MockEngine):
    def info(self):
        return replace(super().info(), id="test-slow", name="Slow test engine")

    def synthesize(self, request: SynthesisRequest, progress: ProgressFn | None = None) -> SynthesisResult:
        for i in range(30):
            time.sleep(0.1)
            if progress:
                progress((i + 1) / 30)
        return super().synthesize(request, None)


class FailingEngine(MockEngine):
    def info(self):
        return replace(super().info(), id="test-fail", name="Failing test engine")

    def synthesize(self, request, progress=None):
        raise ValueError("The test engine failed on purpose.")


class CrashingEngine(MockEngine):
    def info(self):
        return replace(super().info(), id="test-crash", name="Crashing test engine")

    def synthesize(self, request, progress=None):
        import os

        os._exit(3)  # simulate the worker process dying (e.g. a driver crash)


class OutOfMemoryOnGpuEngine(MockEngine):
    """Pretends to have a GPU that runs out of memory, then works on the CPU."""

    def __init__(self) -> None:
        super().__init__()
        self.device = None

    def info(self):
        return replace(super().info(), id="test-oom", name="Out-of-memory test engine")

    def preferred_device(self, preference: str) -> str:
        return "cpu" if preference == "cpu" else "cuda"

    def load(self, device: str) -> None:
        super().load(device)
        self.device = device

    def synthesize(self, request, progress=None):
        if self.device == "cuda":
            raise RuntimeError("CUDA out of memory. Tried to allocate 512.00 MiB")
        return super().synthesize(request, progress)


TEST_ENGINES = {
    "test-slow": SlowEngine,
    "test-fail": FailingEngine,
    "test-crash": CrashingEngine,
    "test-oom": OutOfMemoryOnGpuEngine,
}
