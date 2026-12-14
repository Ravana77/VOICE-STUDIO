"""After Voice Studio is stopped and started again: everything saved before is still there."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import app_url, wait_ready, write_report  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="qa-out")
    args = ap.parse_args()
    out = Path(args.out)
    state = json.loads((out / "state.json").read_text(encoding="utf-8"))
    report: dict = {"checks": {}}
    with httpx.Client(base_url=app_url(), timeout=60) as client:
        wait_ready(client)
        voices = {v["id"]: v for v in client.get("/api/voices").json()}
        gens = {g["id"]: g for g in client.get("/api/generations").json()}
        report["voices_kept"] = sum(v in voices for v in state["voices"])
        report["generations_kept"] = sum(g in gens for g in state["generations"])
        audio_ok = 0
        for gid in state["generations"]:
            g = gens.get(gid)
            if g and g["status"] == "done":
                r = client.get(f"/api/generations/{gid}/audio", params={"format": "wav"})
                audio_ok += r.status_code == 200 and r.content[:4] == b"RIFF"
        report["clips_playable"] = audio_ok
        samples_ok = sum(client.get(f"/api/voices/{v}/audio").status_code == 200 for v in state["voices"])
        report["voice_samples_playable"] = samples_ok
        settings = client.get("/api/settings").json()
        checks = report["checks"]
        checks["voices_kept"] = report["voices_kept"] == len(state["voices"])
        checks["generations_kept"] = report["generations_kept"] == len(state["generations"])
        checks["clips_playable"] = audio_ok == sum(1 for g in state["generations"] if gens.get(g, {}).get("status") == "done") and audio_ok > 0
        checks["voice_samples_playable"] = samples_ok == len(state["voices"])
        checks["settings_kept"] = settings == state["settings"]
        # Deleting a voice removes it for good, and keeps its clips.
        vid = state["voices"][-1]
        r = client.delete(f"/api/voices/{vid}")
        checks["voice_delete"] = r.status_code == 204 and client.get(f"/api/voices/{vid}").status_code == 404
    report["ok"] = all(report["checks"].values())
    write_report(out, "qa-restart", report)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
