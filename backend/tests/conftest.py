from __future__ import annotations

import os
from pathlib import Path

os.environ["VOICE_STUDIO_TEST_ENGINES"] = "1"
# Tests use their own folders, never a real install's data or models.
for _name in ("VOICE_STUDIO_DATA_DIR", "VOICE_STUDIO_MODELS_DIR", "VOICE_STUDIO_PORT", "VOICE_STUDIO_HOST"):
    os.environ.pop(_name, None)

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


@pytest.fixture
def voice(client, tmp_path):
    from audio_fixtures import make_tone

    path = make_tone(tmp_path / "sample.wav")
    with open(path, "rb") as fh:
        r = client.post("/api/voices", data={"name": "Tester", "consent": "true", "ref_text": "Hello there."},
                        files={"file": ("sample.wav", fh)})
    assert r.status_code == 201, r.text
    return r.json()
