from fastapi.testclient import TestClient

from voice_studio.app import create_app


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_system_reports_local_only_and_storage(client):
    body = client.get("/api/system").json()
    assert body["network"]["local_only"] is True
    assert body["schema_version"] == 3
    assert body["storage"]["disk_free_bytes"] > 0
    assert "available" in body["gpu"]


def test_engines_lists_test_engine_clearly_labelled(client):
    engines = client.get("/api/engines").json()
    mock = next(e for e in engines if e["id"] == "mock")
    assert mock["is_test_engine"] is True and mock["ready"] is True
    f5 = next(e for e in engines if e["id"] == "f5-en")
    assert f5["languages"] == ["en"] and f5["commercial_use"] is False and f5["can_download"] is True
    assert [s["key"] for s in mock["settings"]] == ["speed"]


def test_settings_defaults_update_and_persist(cfg):
    client = TestClient(create_app(cfg))
    assert client.get("/api/settings").json()["default_output_format"] == "wav"
    r = client.patch("/api/settings", json={"default_output_format": "mp3", "default_speed": 1.2})
    assert r.status_code == 200
    assert r.json()["default_output_format"] == "mp3"
    # A new app instance on the same data folder sees the saved values (restart).
    restarted = TestClient(create_app(cfg))
    body = restarted.get("/api/settings").json()
    assert body["default_output_format"] == "mp3"
    assert body["default_speed"] == 1.2


def test_settings_rejects_bad_values(client):
    assert client.patch("/api/settings", json={"default_speed": 9}).status_code == 422
    assert client.patch("/api/settings", json={"default_output_format": "ogg"}).status_code == 422
    assert client.patch("/api/settings", json={"surprise": 1}).status_code == 422
    assert client.patch("/api/settings", json={"default_engine": "nope"}).status_code == 422


def test_collections_crud(client):
    r = client.post("/api/collections", json={"name": "  Narration ", "description": "Long reads"})
    assert r.status_code == 201
    created = r.json()
    assert created["name"] == "Narration"
    assert created["voice_count"] == 0

    assert client.post("/api/collections", json={"name": "narration"}).status_code == 409
    assert client.post("/api/collections", json={"name": ""}).status_code == 422

    r = client.patch(f"/api/collections/{created['id']}", json={"name": "Narrators"})
    assert r.json()["name"] == "Narrators"

    assert [c["name"] for c in client.get("/api/collections").json()] == ["Narrators"]
    assert client.delete(f"/api/collections/{created['id']}").status_code == 204
    assert client.get("/api/collections").json() == []
    assert client.delete(f"/api/collections/{created['id']}").status_code == 404


def test_untrusted_host_header_rejected(client):
    r = client.get("/api/health", headers={"host": "evil.example.com"})
    assert r.status_code == 400


def test_unknown_api_path_is_404_not_spa(client):
    assert client.get("/api/does-not-exist").status_code == 404


def test_root_without_build_shows_instructions(client):
    r = client.get("/")
    assert r.status_code == 200
    assert "npm run build" in r.text


def test_spa_serves_index_and_blocks_path_escape(cfg, tmp_path):
    dist = cfg.frontend_dist
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>app</html>")
    (dist / "assets" / "app.js").write_text("console.log(1)")
    (tmp_path / "secret.txt").write_text("secret")
    client = TestClient(create_app(cfg))
    assert client.get("/voices").text == "<html>app</html>"
    assert client.get("/assets/app.js").text == "console.log(1)"
    assert "secret" not in client.get("/../secret.txt").text
    assert "secret" not in client.get("/%2e%2e/secret.txt").text
