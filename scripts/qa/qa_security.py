"""Security checks against a running Voice Studio.

- Only this computer can reach it: a connection to the machine's network address is refused.
- Requests naming another host (DNS rebinding) are refused.
- Changes requested by other websites (cross-site requests) are refused; the app's own page works.
- Files outside the app's folders can't be read through its addresses, and the database isn't served.
"""

from __future__ import annotations

import argparse
import socket
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import app_url, wait_ready, write_report  # noqa: E402


def lan_addresses() -> list[str]:
    addrs = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addrs.add(info[4][0])
    except OSError:
        pass
    try:  # the address used to reach the internet
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))  # documentation address; nothing is sent
            addrs.add(s.getsockname()[0])
    except OSError:
        pass
    return sorted(a for a in addrs if not a.startswith("127."))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="qa-out")
    args = ap.parse_args()
    url = app_url()
    port = int(url.rsplit(":", 1)[1])
    report: dict = {"url": url, "checks": {}}
    checks = report["checks"]

    lan = lan_addresses()
    reach = {}
    for addr in lan:
        try:
            with socket.create_connection((addr, port), timeout=3):
                reach[addr] = "CONNECTED"
        except OSError as exc:
            reach[addr] = f"refused ({exc.__class__.__name__})"
    report["from_network_address"] = reach
    checks["not_reachable_from_network"] = bool(lan) and all(v != "CONNECTED" for v in reach.values())

    with httpx.Client(base_url=url, timeout=30) as c:
        wait_ready(c)
        r = c.get("/api/health", headers={"Host": "evil.example"})
        report["foreign_host_header"] = r.status_code
        checks["dns_rebinding_refused"] = r.status_code == 400

        own = c.post("/api/collections", json={"name": "Security test"}, headers={"Origin": url, "Sec-Fetch-Site": "same-origin"})
        report["own_page_post"] = own.status_code
        checks["own_page_can_change"] = own.status_code in (200, 201)
        if own.status_code in (200, 201):
            c.delete(f"/api/collections/{own.json()['id']}")

        cross = {}
        for label, headers in {
            "other_site_origin": {"Origin": "https://evil.example"},
            "null_origin": {"Origin": "null"},
            "cross_site_fetch": {"Sec-Fetch-Site": "cross-site"},
            "other_local_port": {"Origin": "http://127.0.0.1:9999"},
        }.items():
            r = c.post("/api/collections", json={"name": "Should not exist"}, headers=headers)
            cross[label] = r.status_code
        r = c.delete("/api/voices/" + "0" * 32, headers={"Origin": "https://evil.example"})
        cross["other_site_delete"] = r.status_code
        report["cross_site_changes"] = cross
        checks["cross_site_changes_refused"] = all(code == 403 for code in cross.values())
        checks["nothing_created_cross_site"] = all(x["name"] != "Should not exist" for x in c.get("/api/collections").json())

        paths = {}
        for p in ("/data/voice_studio.db", "/voice_studio.db", "/../data/voice_studio.db", "/%2e%2e/data/voice_studio.db",
                  "/assets/..%2f..%2f..%2fdata%2fvoice_studio.db", "/api/voices/..%2f..%2fdata/audio",
                  "/api/generations/..%5c..%5cvoice_studio.db/audio", "/start.ps1", "/backend/voice_studio/app.py"):
            r = c.get(p)
            body = r.content[:16]
            paths[p] = {"status": r.status_code, "sqlite": body.startswith(b"SQLite format 3"), "kind": r.headers.get("content-type", "")}
        report["path_probes"] = paths
        checks["no_files_leaked"] = all(not v["sqlite"] and not ("python" in v["kind"] or "powershell" in v["kind"])
                                        and (v["status"] >= 400 or v["kind"].startswith("text/html")) for v in paths.values())

        r = c.get("/api/health")
        report["health_headers"] = {k: r.headers.get(k) for k in ("x-content-type-options", "x-frame-options", "referrer-policy", "access-control-allow-origin")}
        checks["no_cors_wildcard"] = r.headers.get("access-control-allow-origin") in (None, "")
        r = c.options("/api/voices", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "DELETE"})
        report["preflight_from_other_site"] = {"status": r.status_code, "allow_origin": r.headers.get("access-control-allow-origin")}
        checks["preflight_not_allowed"] = r.headers.get("access-control-allow-origin") in (None, "")

    report["ok"] = all(checks.values())
    write_report(Path(args.out), "qa-security", report)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
