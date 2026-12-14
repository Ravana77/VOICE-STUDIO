from fastapi.testclient import TestClient

from test_generations import gen, wait
from voice_studio import db, maintenance
from voice_studio.app import create_app


def test_startup_tidy(cfg, client, voice):
    clip = wait(client, gen(client, voice).json()["id"])
    assert client.get(f"/api/generations/{clip['id']}/audio", params={"format": "mp3"}).status_code == 200

    # Leftovers a crash could leave behind, plus a file that isn't ours.
    (cfg.generations_dir / ("b" * 32 + ".wav")).write_bytes(b"x")
    (cfg.generations_dir / "half-written.part").write_bytes(b"x")
    cut_off_upload = cfg.voices_dir / voice["id"] / "tmpab12.upload"
    cut_off_upload.write_bytes(b"x")
    (cfg.exports_dir / ("c" * 32 + ".mp3")).write_bytes(b"x")
    stray_voice = cfg.voices_dir / ("d" * 32)
    stray_voice.mkdir()
    (stray_voice / "reference.wav").write_bytes(b"x")
    not_ours = cfg.generations_dir / "my-notes.wav"
    not_ours.write_bytes(b"keep me")

    TestClient(create_app(cfg))  # restart

    assert not (cfg.generations_dir / ("b" * 32 + ".wav")).exists()
    assert not (cfg.generations_dir / "half-written.part").exists()
    assert not cut_off_upload.exists()
    assert not (cfg.exports_dir / ("c" * 32 + ".mp3")).exists()
    assert not stray_voice.exists()
    assert not_ours.exists()
    # Real data is untouched.
    assert (cfg.generations_dir / f"{clip['id']}.wav").exists()
    assert (cfg.exports_dir / f"{clip['id']}.mp3").exists()
    assert (cfg.voices_dir / voice["id"] / "reference.wav").exists()


def test_clip_with_missing_audio_is_marked(cfg, client, voice):
    clip = wait(client, gen(client, voice).json()["id"])
    (cfg.generations_dir / f"{clip['id']}.wav").unlink()
    conn = db.connect(cfg.db_path)
    try:
        assert maintenance.tidy(cfg, conn)["missing_audio"] == 1
    finally:
        conn.close()
    after = client.get(f"/api/generations/{clip['id']}").json()
    assert after["status"] == "failed" and "missing" in after["error"]


def test_low_disk_refuses_new_clips(client, voice, monkeypatch):
    monkeypatch.setattr(maintenance, "disk_free_bytes", lambda _p: 10 * 1024 * 1024)
    r = gen(client, voice)
    assert r.status_code == 507 and "disk is almost full" in r.json()["detail"]


def test_long_text_generation(client, voice):
    text = "\n\n".join(["This is a sentence in a long script. " * 12] * 4)
    assert len(text) > 1500
    job = wait(client, gen(client, voice, text=text[:5000]).json()["id"])
    assert job["status"] == "done" and job["duration_s"] > 30  # longer than one mock part (30 s cap)
