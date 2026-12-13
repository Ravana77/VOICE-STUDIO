import time

from fastapi.testclient import TestClient

from voice_studio.app import create_app


def wait(client, gen_id, done=("done", "failed", "cancelled"), timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        body = client.get(f"/api/generations/{gen_id}").json()
        if body["status"] in done:
            return body
        time.sleep(0.1)
    raise AssertionError(f"timed out; last state {body}")


def gen(client, voice, engine="mock", **extra):
    body = {"voice_id": voice["id"], "text": "Hello from Voice Studio, this is a test.", "language": "en", "engine_id": engine, **extra}
    return client.post("/api/generations", json=body)


def test_generate_play_download_rename_delete(client, voice, cfg):
    r = gen(client, voice, settings={"speed": 1.5})
    assert r.status_code == 202, r.text
    job = r.json()
    assert job["status"] in ("queued", "running")
    done = wait(client, job["id"])
    assert done["status"] == "done", done
    assert done["duration_s"] > 0 and done["device"] == "cpu" and done["settings"] == {"speed": 1.5}

    wav = client.get(f"/api/generations/{job['id']}/audio")
    assert wav.status_code == 200 and wav.content[:4] == b"RIFF"
    mp3 = client.get(f"/api/generations/{job['id']}/audio", params={"format": "mp3", "download": True})
    assert mp3.status_code == 200 and mp3.headers["content-type"] == "audio/mpeg"
    assert "attachment" in mp3.headers["content-disposition"] and ".mp3" in mp3.headers["content-disposition"]
    assert (cfg.exports_dir / f"{job['id']}.mp3").exists()

    r = client.patch(f"/api/generations/{job['id']}", json={"title": "Intro take"})
    assert r.json()["title"] == "Intro take"
    history = client.get("/api/generations").json()
    assert [h["title"] for h in history] == ["Intro take"] and history[0]["voice_name"] == "Tester"

    assert client.delete(f"/api/generations/{job['id']}").status_code == 204
    assert not (cfg.generations_dir / f"{job['id']}.wav").exists()
    assert not (cfg.exports_dir / f"{job['id']}.mp3").exists()
    assert client.get("/api/generations").json() == []


def test_validation_errors(client, voice):
    assert gen(client, voice, text="   ").status_code == 422
    assert gen(client, voice, text="x" * 5001).status_code == 422
    assert gen(client, voice, language="xx").status_code == 422
    assert gen(client, voice, engine="nope").status_code == 422
    assert gen(client, voice, settings={"pitch": 2}).status_code == 422
    assert gen(client, voice, settings={"speed": 9}).status_code == 422
    assert client.post("/api/generations", json={"voice_id": "0" * 32, "text": "hi"}).status_code == 404


def test_f5_reports_missing_model_clearly(client, voice):
    r = gen(client, voice, engine="f5-en")
    assert r.status_code == 409
    assert "isn't downloaded" in r.json()["detail"] or "isn't installed" in r.json()["detail"]


def test_queue_runs_in_order_and_cancel(client, voice):
    first = gen(client, voice, engine="test-slow").json()
    second = gen(client, voice, engine="mock").json()
    third = gen(client, voice, engine="mock").json()
    assert client.get(f"/api/generations/{third['id']}").json()["queue_position"] in (1, 2)
    # cancel a queued job, then the running one
    assert client.post(f"/api/generations/{third['id']}/cancel").status_code == 200
    end = time.time() + 30
    while time.time() < end:
        running = client.get(f"/api/generations/{first['id']}").json()
        if running["progress"] > 0:
            break
        time.sleep(0.05)
    assert running["status"] == "running" and 0 < running["progress"] < 1 and running["phase"] == "generating"
    client.post(f"/api/generations/{first['id']}/cancel")
    assert wait(client, first["id"])["status"] == "cancelled"
    assert wait(client, third["id"])["status"] == "cancelled"
    # the worker restarts and the remaining job still completes
    assert wait(client, second["id"])["status"] == "done"
    assert client.get("/api/worker").json()["restarts"] >= 1


def test_engine_error_is_reported(client, voice):
    job = gen(client, voice, engine="test-fail").json()
    done = wait(client, job["id"])
    assert done["status"] == "failed" and "on purpose" in done["error"]


def test_worker_crash_is_reported_and_recovered(client, voice):
    crashed = wait(client, gen(client, voice, engine="test-crash").json()["id"])
    assert crashed["status"] == "failed" and "stopped unexpectedly" in crashed["error"]
    assert wait(client, gen(client, voice).json()["id"])["status"] == "done"


def test_out_of_memory_falls_back_to_cpu(client, voice):
    done = wait(client, gen(client, voice, engine="test-oom").json()["id"])
    assert done["status"] == "done" and done["device"] == "cpu"
    assert "graphics memory" in done["note"]


def test_out_of_memory_with_gpu_forced_gives_clear_error(client, voice):
    client.patch("/api/settings", json={"device_preference": "cuda"})
    done = wait(client, gen(client, voice, engine="test-oom").json()["id"])
    assert done["status"] == "failed" and "graphics memory" in done["error"]


def test_regenerate_and_delete_all(client, voice, cfg):
    first = wait(client, gen(client, voice).json()["id"])
    again = client.post(f"/api/generations/{first['id']}/regenerate")
    assert again.status_code == 202
    assert wait(client, again.json()["id"])["status"] == "done"
    assert client.delete("/api/generations").json() == {"deleted": 2}
    assert list(cfg.generations_dir.iterdir()) == []


def test_restart_marks_unfinished_jobs_interrupted(cfg, voice, client):
    from voice_studio import db

    conn = db.connect(cfg.db_path)
    with conn:
        conn.execute(
            "INSERT INTO generations(id, voice_id, engine_id, text, language, status, created_at) "
            "VALUES(?, ?, 'mock', 'hi', 'en', 'running', 't')",
            ("a" * 32, voice["id"]),
        )
    conn.close()
    restarted = TestClient(create_app(cfg))
    row = restarted.get(f"/api/generations/{'a' * 32}").json()
    assert row["status"] == "failed" and "closed before" in row["error"]


def test_deleting_voice_with_clips(client, voice, cfg):
    job = wait(client, gen(client, voice).json()["id"])
    assert client.get(f"/api/voices/{voice['id']}").json()["generation_count"] == 1
    assert client.delete(f"/api/voices/{voice['id']}", params={"delete_generations": True}).status_code == 204
    assert client.get(f"/api/generations/{job['id']}").status_code == 404
    assert not (cfg.generations_dir / f"{job['id']}.wav").exists()
