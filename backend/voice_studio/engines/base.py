"""The speech engine interface.

The rest of the app talks only to this interface, so a model can be swapped
for another one without changing the voice library, the API or the UI.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Callable

import numpy as np

ProgressFn = Callable[[float], None]


@dataclass(frozen=True)
class SettingSpec:
    """A generation setting an engine genuinely supports. The UI renders only these."""

    key: str
    label: str
    kind: str  # "number" | "choice"
    default: float | str
    minimum: float | None = None
    maximum: float | None = None
    step: float | None = None
    choices: tuple[str, ...] = ()
    help: str = ""


@dataclass(frozen=True)
class EngineInfo:
    id: str
    name: str
    description: str
    languages: tuple[str, ...]
    sample_rate: int
    licence: str
    commercial_use: bool
    needs_reference_text: bool
    is_test_engine: bool = False
    experimental: bool = False
    clones_voice: bool = True  # False: speaks in the model's own fixed voice
    settings: tuple[SettingSpec, ...] = field(default_factory=tuple)

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class SynthesisRequest:
    text: str
    language: str
    reference_wav: Path | None
    reference_text: str
    settings: dict


@dataclass(frozen=True)
class SynthesisResult:
    audio: np.ndarray  # float32 mono, range -1..1
    sample_rate: int


class SpeechEngine(ABC):
    @abstractmethod
    def info(self) -> EngineInfo: ...

    @abstractmethod
    def load(self, device: str) -> None:
        """Load model weights onto "cuda" or "cpu"."""

    @abstractmethod
    def unload(self) -> None:
        """Release model weights and GPU memory."""

    @property
    @abstractmethod
    def loaded(self) -> bool: ...

    @abstractmethod
    def synthesize(self, request: SynthesisRequest, progress: ProgressFn | None = None) -> SynthesisResult: ...

    def availability(self) -> tuple[bool, str]:
        """(ready, reason). Ready means the engine can run now: software installed and model files present."""
        return True, ""

    def preferred_device(self, preference: str) -> str:
        from .devices import resolve_device

        return resolve_device(preference)

    def validate_settings(self, settings: dict) -> dict:
        """Fill defaults and reject unknown or out-of-range settings."""
        specs = {s.key: s for s in self.info().settings}
        unknown = set(settings) - set(specs)
        if unknown:
            raise ValueError(f"Unsupported setting(s) for {self.info().name}: {', '.join(sorted(unknown))}")
        clean: dict = {}
        for key, spec in specs.items():
            value = settings.get(key, spec.default)
            if spec.kind == "number":
                value = float(value)
                if spec.minimum is not None and value < spec.minimum:
                    raise ValueError(f"{spec.label} must be at least {spec.minimum}")
                if spec.maximum is not None and value > spec.maximum:
                    raise ValueError(f"{spec.label} must be at most {spec.maximum}")
                if spec.step is not None and float(spec.step).is_integer():
                    value = int(value)
            elif spec.kind == "choice" and value not in spec.choices:
                raise ValueError(f"{spec.label} must be one of {', '.join(spec.choices)}")
            clean[key] = value
        return clean
