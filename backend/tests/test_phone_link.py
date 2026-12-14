import json
import secrets
import socket
import time

import httpx
import pytest

from voice_studio.phone_link import (LinkServer, b64url, make_link_app, open_sealed, seal, unb64url)


def pair(client) -> dict:
    r = client.post("/api/link/devices", json={"name": "Test phone"})
    assert r.status_code == 200, r.text
    from urllib.parse import parse_qs, urlsplit

    q = {k: v[0] for k, v in parse_qs(urlsplit(r.json()["pairing_uri"]).query).items()}
    return q


@pytest.fixture
def linked(client):
    app = client.app
    store = app.state.link_store
    store.update(lambda s: setattr(s, "enabled", True))
    q = pair(client)
    link_app = make_link_app(app, store, 8750)
    return {"q": q, "link_app": link_app, "key": unb64url(q["k"])}


async def send(link_app, device, key, method, path, body=b"", ts=None, rid=None, extra=None):
    header = {"v": 1, "ts": ts if ts is not None else time.time(), "id": rid or secrets.token_hex(8),
              "method": method, "path": path, **(extra or {})}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=link_app), base_url="http://phone-link") as c:
        r = await c.post("/link/v1", content=seal(key, header, body), headers={"x-vs-device": device})
    if r.status_code != 200:
        return r.status_code, None, None
    h, b = open_sealed(key, r.content)
    return h["status"], h, b


@pytest.mark.anyio
async def test_requests_work_through_the_encrypted_link(linked, tmp_path):
    from audio_fixtures import make_tone

    q, app, key = linked["q"], linked["link_app"], linked["key"]
    status, h, body = await send(app, q["d"], key, "GET", "/api/health")
    assert status == 200 and json.loads(body)["status"] == "ok"

    status, _, body = await send(app, q["d"], key, "POST", "/api/collections",
                                 json.dumps({"name": "From phone"}).encode(), extra={"content_type": "application/json"})
    assert status == 201 and json.loads(body)["name"] == "From phone"

    sample = make_tone(tmp_path / "s.wav").read_bytes()
    status, _, body = await send(app, q["d"], key, "POST", "/api/voices", sample, extra={"multipart": {
        "fields": {"name": "Phone voice", "consent": "true", "language": "en", "ref_text": "hello"},
        "file_field": "file", "filename": "rec.wav", "mime": "audio/wav"}})
    assert status == 201, body
    voice = json.loads(body)
    status, h, body = await send(app, q["d"], key, "GET", f"/api/voices/{voice['id']}/audio")
    assert status == 200 and body[:4] == b"RIFF" and h["content_type"].startswith("audio/")


@pytest.mark.anyio
async def test_link_refuses_bad_keys_replays_skew_and_settings(linked):
    q, app, key = linked["q"], linked["link_app"], linked["key"]
    assert (await send(app, q["d"], secrets.token_bytes(32), "GET", "/api/health"))[0] == 401
    assert (await send(app, "0" * 16, key, "GET", "/api/health"))[0] == 401
    rid = "same-id"
    assert (await send(app, q["d"], key, "GET", "/api/health", rid=rid))[0] == 200
    assert (await send(app, q["d"], key, "GET", "/api/health", rid=rid))[0] == 401  # replay
    status, _, body = await send(app, q["d"], key, "GET", "/api/health", ts=time.time() - 3600)
    assert status == 425 and "clock" in json.loads(body)["detail"]
    for path in ("/api/link", "/api/link/devices", "/api/docs", "/index.html", "/api/../data/x"):
        assert (await send(app, q["d"], key, "GET", path))[0] == 403
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://phone-link") as c:
        assert (await c.post("/link/v1", content=b"garbage", headers={"x-vs-device": q["d"]})).status_code == 401
        assert (await c.get("/api/health")).status_code == 404  # nothing else is served


@pytest.mark.anyio
async def test_unpaired_or_disabled_phone_is_refused(client, linked):
    q, app, key = linked["q"], linked["link_app"], linked["key"]
    client.app.state.link_store.update(lambda s: setattr(s, "enabled", False))
    assert (await send(app, q["d"], key, "GET", "/api/health"))[0] == 401
    client.app.state.link_store.update(lambda s: setattr(s, "enabled", True))
    assert client.delete(f"/api/link/devices/{q['d']}").status_code == 200
    assert (await send(app, q["d"], key, "GET", "/api/health"))[0] == 401


def test_pairing_code_and_status(client):
    q = pair(client)
    assert q["v"] == "1" and len(unb64url(q["k"])) == 32 and q["p"] == "8751"
    st = client.get("/api/link").json()
    assert st["devices"][0]["name"] == "Test phone"
    assert "key" not in json.dumps(st)  # keys are never listed again
    for i in range(7):
        pair(client)
    assert client.post("/api/link/devices", json={"name": "One too many"}).status_code == 409


def test_link_settings_refused_from_other_websites(client):
    r = client.post("/api/link/devices", json={"name": "x"}, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_listener_starts_and_stops(client):
    server = LinkServer(client.app, client.app.state.link_store, 8750, host="127.0.0.1")
    port = free_port()
    server.start(port)
    try:
        assert server.running
        r = httpx.get(f"http://127.0.0.1:{port}/link/hello", timeout=5)
        assert r.json()["app"] == "voice-studio"
        assert httpx.get(f"http://127.0.0.1:{port}/api/health", timeout=5).status_code == 404
    finally:
        server.stop()
    assert not server.running


def test_envelope_vector_matches_shared_file():
    """The JavaScript side decrypts this same vector (shared/test-vectors/link-v1.json)."""
    from pathlib import Path

    vec = json.loads((Path(__file__).resolve().parents[2] / "shared/test-vectors/link-v1.json").read_text())
    header, body = open_sealed(unb64url(vec["key"]), unb64url(vec["sealed"]))
    assert header == vec["header"] and body == vec["body"].encode()
    if "sealed_by_js" in vec:
        header, body = open_sealed(unb64url(vec["key"]), unb64url(vec["sealed_by_js"]))
        assert header == vec["header"] and body == vec["body"].encode()


def test_b64url_round_trip():
    data = secrets.token_bytes(32)
    assert unb64url(b64url(data)) == data
