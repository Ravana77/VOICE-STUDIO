import pytest
import time

from voice_studio.engines import get_engine, indicf5


def test_clean_state_dict_strips_wrappers_and_vocoder():
    raw = {
        "ema_model._orig_mod.transformer.blocks.0.attn.weight": 1,
        "ema_model.transformer.text_embed.weight": 2,
        "transformer.proj_out.bias": 3,
        "vocoder.backbone.embed.weight": 4,
        "ema_model.vocoder.head.out.weight": 5,
        "initted": 6,
        "step": 7,
        "ema_model.mel_spec.mel_stft.mel_scale.fb": 8,
    }
    assert indicf5.clean_state_dict(raw) == {
        "transformer.blocks.0.attn.weight": 1,
        "transformer.text_embed.weight": 2,
        "transformer.proj_out.bias": 3,
    }


def test_engine_listed_with_account_note(client):
    engines = {e["id"]: e for e in client.get("/api/engines").json()}
    e = engines["indicf5"]
    assert e["languages"] == ["ta", "hi"] and e["needs_account"] and "Hugging Face" in e["account_help"]
    assert not e["ready"] and e["can_download"]


def test_download_passes_token_once_and_never_returns_it(client, monkeypatch):
    seen = {}
    engine = get_engine("indicf5")
    monkeypatch.setattr(engine, "download", lambda token=None: seen.setdefault("token", token))
    r = client.post("/api/engines/indicf5/download", json={"hf_token": " hf_secret123 "})
    assert r.status_code == 202 and "hf_secret" not in r.text
    for _ in range(50):
        state = next(e for e in client.get("/api/engines").json() if e["id"] == "indicf5")["download"]
        if state["state"] != "downloading":
            break
        time.sleep(0.05)
    assert seen["token"] == "hf_secret123" and state == {"state": "done"}
    assert "hf_secret" not in client.get("/api/engines").text


def test_gated_download_explains_account(client, monkeypatch):
    engine = get_engine("indicf5")

    def refuse(token=None):
        raise indicf5.AccountNeeded(indicf5.ACCOUNT_HELP)

    monkeypatch.setattr(engine, "download", refuse)
    client.post("/api/engines/indicf5/download")
    for _ in range(50):
        state = next(e for e in client.get("/api/engines").json() if e["id"] == "indicf5")["download"]
        if state["state"] != "downloading":
            break
        time.sleep(0.05)
    assert state["state"] == "error" and "accept its conditions" in state["error"]


def test_tamil_needs_a_ready_engine(client, voice):
    pytest.importorskip("f5_tts", reason="needs the speech engine packages")
    r = client.post("/api/generations", json={"voice_id": voice["id"], "text": "வணக்கம்", "language": "ta", "engine_id": "indicf5"})
    assert r.status_code == 409 and "IndicF5" in r.json()["detail"]
    r = client.post("/api/generations", json={"voice_id": voice["id"], "text": "Hello", "language": "en", "engine_id": "indicf5"})
    assert r.status_code in (409, 422)


def test_network_settings_match_the_original_f5_base():
    """IndicF5 needs F5-TTS's first network settings; the 1.x defaults garble its speech."""
    import importlib.util
    from pathlib import Path

    import pytest

    spec = importlib.util.find_spec("f5_tts")
    if spec is None:
        pytest.skip("F5-TTS isn't installed")
    import yaml

    cfg = yaml.safe_load((Path(list(spec.submodule_search_locations)[0]) / "configs" / "F5TTS_Base.yaml").read_text(encoding="utf-8"))
    arch = cfg["model"]["arch"]
    for key, value in indicf5.ARCH.items():
        assert arch[key] == value, key
    assert indicf5.ARCH["text_mask_padding"] is False and indicf5.ARCH["pe_attn_head"] == 1
