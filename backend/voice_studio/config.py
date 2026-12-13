"""Application configuration.

Everything lives inside the project folder by default, so nothing is written to
the user's profile or system folders. Each path can be overridden with an
environment variable (used by the tests).
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]

LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}


@dataclass(frozen=True)
class Config:
    data_dir: Path
    models_dir: Path
    frontend_dist: Path
    host: str = "127.0.0.1"
    port: int = 8750

    @property
    def db_path(self) -> Path:
        return self.data_dir / "app.db"

    @property
    def voices_dir(self) -> Path:
        return self.data_dir / "voices"

    @property
    def generations_dir(self) -> Path:
        return self.data_dir / "generations"

    @property
    def exports_dir(self) -> Path:
        return self.data_dir / "exports"

    @property
    def is_loopback(self) -> bool:
        return self.host in LOOPBACK_HOSTS


def load_config() -> Config:
    env = os.environ
    return Config(
        data_dir=Path(env.get("VOICE_STUDIO_DATA_DIR", PROJECT_ROOT / "data")),
        models_dir=Path(env.get("VOICE_STUDIO_MODELS_DIR", PROJECT_ROOT / "models")),
        frontend_dist=Path(env.get("VOICE_STUDIO_FRONTEND_DIST", PROJECT_ROOT / "frontend" / "dist")),
        host=env.get("VOICE_STUDIO_HOST", "127.0.0.1"),
        port=int(env.get("VOICE_STUDIO_PORT", "8750")),
    )


def ensure_dirs(cfg: Config) -> None:
    for path in (cfg.data_dir, cfg.voices_dir, cfg.generations_dir, cfg.exports_dir, cfg.models_dir):
        path.mkdir(parents=True, exist_ok=True)
