from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from voice_studio.app import create_app
from voice_studio.config import Config


@pytest.fixture
def cfg(tmp_path: Path) -> Config:
    return Config(
        data_dir=tmp_path / "data",
        models_dir=tmp_path / "models",
        frontend_dist=tmp_path / "dist",
    )


@pytest.fixture
def client(cfg: Config) -> TestClient:
    return TestClient(create_app(cfg))
