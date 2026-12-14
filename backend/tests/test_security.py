import pytest


@pytest.mark.parametrize("headers", [
    {"Origin": "https://evil.example"},
    {"Origin": "http://127.0.0.1:9999"},
    {"Origin": "null"},
    {"Sec-Fetch-Site": "cross-site"},
])
def test_changes_from_other_sites_are_refused(client, headers):
    assert client.post("/api/collections", json={"name": "x"}, headers=headers).status_code == 403
    assert client.post("/api/engines/unload", headers=headers).status_code == 403
    assert client.get("/api/collections").status_code == 200


@pytest.mark.parametrize("headers", [
    {},
    {"Origin": "http://127.0.0.1:8750", "Sec-Fetch-Site": "same-origin"},
    {"Origin": "http://localhost:8750"},
    {"Origin": "http://localhost:5173", "Sec-Fetch-Site": "same-site"},
])
def test_own_pages_and_tools_are_allowed(client, headers, cfg):
    assert cfg.port == 8750
    assert client.post("/api/collections", json={"name": "ok"}, headers=headers).status_code == 201


def test_reads_from_other_sites_still_need_the_right_host(client):
    assert client.get("/api/health", headers={"Host": "evil.example"}).status_code == 400


def test_security_headers_on_pages_and_api(client):
    for path in ("/", "/api/health"):
        r = client.get(path)
        assert r.headers["x-frame-options"] == "DENY"
        assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
        assert r.headers["x-content-type-options"] == "nosniff"
        assert "access-control-allow-origin" not in r.headers
