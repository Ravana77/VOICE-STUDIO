from pathlib import Path

import pytest

from audio_fixtures import CODECS, make_tone


def _create(client, path: Path, **fields):
    data = {"name": "My voice", "consent": "true", "language": "en", "ref_text": "Hello there.", **fields}
    with open(path, "rb") as fh:
        return client.post("/api/voices", data=data, files={"file": (path.name, fh, "application/octet-stream")})


@pytest.mark.parametrize("fmt", sorted(CODECS))
def test_upload_each_supported_format(client, tmp_path, fmt):
    r = _create(client, make_tone(tmp_path / f"s.{fmt}", fmt=fmt))
    assert r.status_code == 201, r.text
    voice = r.json()
    assert voice["recording"]["sample_rate"] == 24000
    assert 7.0 <= voice["recording"]["duration_s"] <= 8.5


def test_long_sample_is_trimmed_to_12_seconds(client, tmp_path):
    r = _create(client, make_tone(tmp_path / "long.wav", seconds=40))
    assert r.status_code == 201
    assert r.json()["recording"]["duration_s"] <= 12.05
    assert r.json()["trimmed_from_s"] > 30


def test_short_sample_is_not_marked_trimmed(client, tmp_path):
    r = _create(client, make_tone(tmp_path / "s.wav"))
    assert r.json()["trimmed_from_s"] is None


def test_rejects_without_consent(client, tmp_path):
    r = _create(client, make_tone(tmp_path / "s.wav"), consent="false")
    assert r.status_code == 422
    assert "allowed" in r.json()["detail"]


def test_rejects_too_short_silent_and_non_audio(client, tmp_path, cfg):
    assert _create(client, make_tone(tmp_path / "short.wav", seconds=1.5)).status_code == 422
    assert _create(client, make_tone(tmp_path / "quiet.wav", seconds=8, silent=True)).status_code == 422
    text = tmp_path / "notes.wav"
    text.write_text("this is not audio")
    r = _create(client, text)
    assert r.status_code == 422
    assert "readable audio" in r.json()["detail"]
    # Failed uploads leave nothing behind.
    assert list(cfg.voices_dir.iterdir()) == []
    assert client.get("/api/voices").json() == []


def test_rejects_unknown_language_and_empty_file(client, tmp_path):
    assert _create(client, make_tone(tmp_path / "s.wav"), language="xx").status_code == 422
    empty = tmp_path / "empty.wav"
    empty.write_bytes(b"")
    assert _create(client, empty).status_code == 422


def test_edit_collections_and_filter(client, tmp_path):
    col = client.post("/api/collections", json={"name": "Narration"}).json()
    voice = _create(client, make_tone(tmp_path / "s.wav"), collection_ids=col["id"]).json()
    assert voice["collection_ids"] == [col["id"]]

    r = client.patch(f"/api/voices/{voice['id']}", json={"name": "Narrator", "language": "ta", "accent": "Jaffna"})
    assert r.status_code == 200
    assert r.json()["name"] == "Narrator" and r.json()["language"] == "ta"

    assert len(client.get("/api/voices", params={"collection_id": col["id"]}).json()) == 1
    assert len(client.get("/api/voices", params={"language": "en"}).json()) == 0
    assert len(client.get("/api/voices", params={"q": "jaff"}).json()) == 1
    assert client.get("/api/collections").json()[0]["voice_count"] == 1

    r = client.patch(f"/api/voices/{voice['id']}", json={"collection_ids": []})
    assert r.json()["collection_ids"] == []
    assert client.patch(f"/api/voices/{voice['id']}", json={"collection_ids": ["nope"]}).status_code == 422


def test_audio_preview_and_replace_sample(client, tmp_path):
    voice = _create(client, make_tone(tmp_path / "s.mp3", fmt="mp3")).json()
    ref = client.get(f"/api/voices/{voice['id']}/audio")
    assert ref.status_code == 200 and ref.content[:4] == b"RIFF"
    original = client.get(f"/api/voices/{voice['id']}/audio", params={"kind": "original"})
    assert original.status_code == 200 and len(original.content) > 1000

    with open(make_tone(tmp_path / "new.wav", seconds=10), "rb") as fh:
        r = client.put(f"/api/voices/{voice['id']}/sample", data={"ref_text": "New words."}, files={"file": ("new.wav", fh)})
    assert r.status_code == 200
    assert r.json()["ref_text"] == "New words."
    assert 9.0 <= r.json()["recording"]["duration_s"] <= 10.5


def test_delete_removes_files_and_survives_restart(cfg, tmp_path):
    from fastapi.testclient import TestClient
    from voice_studio.app import create_app

    client = TestClient(create_app(cfg))
    keep = _create(client, make_tone(tmp_path / "a.wav"), name="Keep").json()
    gone = _create(client, make_tone(tmp_path / "b.wav"), name="Gone").json()
    assert (cfg.voices_dir / gone["id"] / "reference.wav").exists()

    assert client.delete(f"/api/voices/{gone['id']}").status_code == 204
    assert not (cfg.voices_dir / gone["id"]).exists()
    assert client.get(f"/api/voices/{gone['id']}").status_code == 404

    restarted = TestClient(create_app(cfg))
    names = [v["name"] for v in restarted.get("/api/voices").json()]
    assert names == ["Keep"]
    assert restarted.get(f"/api/voices/{keep['id']}/audio").status_code == 200


def test_path_traversal_ids_rejected(client):
    assert client.get("/api/voices/..%2F..%2Fetc").status_code == 404
    assert client.delete("/api/voices/" + "a" * 31).status_code == 404
