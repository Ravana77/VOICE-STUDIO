"""Known speech engines."""

from __future__ import annotations

import os

from .base import SpeechEngine
from .f5 import F5Engine
from .indicf5 import IndicF5Engine
from .mock import MockEngine
from .sinhala import SinhalaEngine


def _factories() -> dict:
    factories = {"f5-en": F5Engine, "indicf5": IndicF5Engine, "dilu-si": SinhalaEngine, "mock": MockEngine}
    if os.environ.get("VOICE_STUDIO_TEST_ENGINES") == "1":
        from .testing import TEST_ENGINES

        factories.update(TEST_ENGINES)
    return factories


_instances: dict[str, SpeechEngine] = {}


def available_engines() -> list[SpeechEngine]:
    return [get_engine(engine_id) for engine_id in _factories()]


def get_engine(engine_id: str) -> SpeechEngine:
    factories = _factories()
    if engine_id not in factories:
        raise KeyError(f"Unknown engine: {engine_id}")
    if engine_id not in _instances:
        _instances[engine_id] = factories[engine_id]()
    return _instances[engine_id]
