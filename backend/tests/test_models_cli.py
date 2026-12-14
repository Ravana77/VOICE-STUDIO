import pytest
import sys
import types
from pathlib import Path

from voice_studio import models
from voice_studio.engines import f5


def _fake_cache(base: Path) -> None:
    """Empty files in the Hugging Face cache layout, enough to count as downloaded."""
    cache = f5.hf_cache(base)
    rev = "0" * 40
    for repo, files in ((f5.CKPT_REPO, [f5.CKPT_FILE]), (f5.VOCODER_REPO, list(f5.VOCODER_FILES))):
        root = cache / f"models--{repo.replace('/', '--')}"
        (root / "refs").mkdir(parents=True, exist_ok=True)
        (root / "refs" / "main").write_text(rev)
        for name in files:
            path = root / "snapshots" / rev / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"x")


def test_list_and_unknown(capsys, tmp_path, monkeypatch):
    monkeypatch.setenv("VOICE_STUDIO_MODELS_DIR", str(tmp_path))
    assert models.main(["list"]) == 0
    assert "mock" in capsys.readouterr().out
    assert models.main(["download", "nope"]) == 2
    assert models.main(["bogus"]) == 2


def test_f5_loads_vocoder_from_local_folder(tmp_path, monkeypatch):
    pytest.importorskip("f5_tts", reason="needs the speech engine packages")
    _fake_cache(tmp_path)
    assert f5.downloaded(tmp_path)
    seen = {}

    class FakeF5TTS:
        def __init__(self, **kwargs):
            seen.update(kwargs)

    fake_api = types.ModuleType("f5_tts.api")
    fake_api.F5TTS = FakeF5TTS
    monkeypatch.setitem(sys.modules, "f5_tts", types.ModuleType("f5_tts"))
    monkeypatch.setitem(sys.modules, "f5_tts.api", fake_api)

    engine = f5.F5Engine(tmp_path)
    engine.load("cpu")
    assert engine.loaded and engine.device == "cpu"
    # A local vocoder path means F5-TTS never asks Hugging Face for it.
    vocoder = Path(seen["vocoder_local_path"])
    assert (vocoder / "config.yaml").exists() and (vocoder / "pytorch_model.bin").exists()
    assert seen["ckpt_file"].endswith("model_1250000.safetensors")
    assert str(tmp_path) in seen["ckpt_file"]
