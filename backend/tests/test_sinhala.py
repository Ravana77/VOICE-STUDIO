import sys
import types

import numpy as np

from voice_studio.engines import SynthesisRequest, get_engine, sinhala


def test_listed_as_experimental_and_not_cloning(client):
    e = next(e for e in client.get("/api/engines").json() if e["id"] == "dilu-si")
    assert e["languages"] == ["si"] and e["experimental"] and not e["clones_voice"]
    assert not e["needs_reference_text"]


def test_synthesize_with_stand_in_voice(monkeypatch):
    seen = {}

    class Chunk:
        def __init__(self, n):
            self.audio_float_array = np.full(n, 0.1, dtype=np.float32)
            self.sample_rate = 22050

    class Voice:
        def synthesize(self, text, syn_config=None):
            seen["text"], seen["length_scale"] = text, syn_config.length_scale
            return [Chunk(1000), Chunk(500)]

    class Config:
        def __init__(self, length_scale):
            self.length_scale = length_scale

    fake = types.ModuleType("piper_tts")
    fake.PiperVoice = types.SimpleNamespace(load=lambda *a, **k: Voice())
    fake.SynthesisConfig = Config
    monkeypatch.setitem(sys.modules, "piper_tts", fake)
    monkeypatch.setattr(sinhala, "_cached", lambda repo, f, cache: f"/models/{f}")

    engine = sinhala.SinhalaEngine()
    engine.load("cuda")
    assert engine.preferred_device("cuda") == "cpu"
    result = engine.synthesize(SynthesisRequest("ආයුබෝවන්", "si", None, "", {"speed": 1.25}))
    assert seen == {"text": "ආයුබෝවන්", "length_scale": 0.8}
    assert result.sample_rate == 22050 and len(result.audio) == 1500


def test_sinhala_without_model_is_refused_clearly(client, voice):
    get_engine("dilu-si")
    r = client.post("/api/generations", json={"voice_id": voice["id"], "text": "ආයුබෝවන්", "language": "si", "engine_id": "dilu-si"})
    assert r.status_code == 409 and "Sinhala" in r.json()["detail"]
