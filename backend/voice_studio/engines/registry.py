"""Known speech engines. Real model adapters (F5-TTS, IndicF5) are added in Milestone 4."""

from __future__ import annotations

from .base import SpeechEngine
from .mock import MockEngine

_FACTORIES = {
    "mock": MockEngine,
}
_instances: dict[str, SpeechEngine] = {}


def available_engines() -> list[SpeechEngine]:
    return [get_engine(engine_id) for engine_id in _FACTORIES]


def get_engine(engine_id: str) -> SpeechEngine:
    if engine_id not in _FACTORIES:
        raise KeyError(f"Unknown engine: {engine_id}")
    if engine_id not in _instances:
        _instances[engine_id] = _FACTORIES[engine_id]()
    return _instances[engine_id]
