"""Desktop performance on the Windows test machine: memory, processor use and timings.

Run while Voice Studio is running (started with start.ps1). Measures the whole process tree
(the web server and its speech worker): idle memory and processor use, memory and processor
use while an English and a Sinhala clip are made, how long it takes to list the library,
fetch a clip's audio (what playback loads), import a voice, and export a voice file.
Writes qa-out/perf.json. Only the synthetic samples the workflow made are used.
"""

from __future__ import annotations

import argparse
import json
import os
import threading
import time
from pathlib import Path

import httpx
import psutil

from common import add_voice, app_url, wait_ready


def tree(pid: int) -> list[psutil.Process]:
    root = psutil.Process(pid)
    return [root, *root.children(recursive=True)]


def rss_mb(pid: int) -> float:
    total = 0
    for p in tree(pid):
        try:
            total += p.memory_info().rss
        except psutil.Error:
            pass
    return round(total / 2**20)


class Sampler(threading.Thread):
    """Samples the tree's memory and processor use every half second."""

    def __init__(self, pid: int):
        super().__init__(daemon=True)
        self.pid, self.stop_flag, self.peak, self.cpu = pid, threading.Event(), 0.0, []

    def run(self) -> None:
        procs: dict[int, psutil.Process] = {}
        while not self.stop_flag.is_set():
            used = 0.0
            for p in tree(self.pid):
                procs.setdefault(p.pid, p)
                try:
                    used += procs[p.pid].cpu_percent(None)
                except psutil.Error:
                    pass
            self.cpu.append(used / psutil.cpu_count())
            self.peak = max(self.peak, rss_mb(self.pid))
            time.sleep(0.5)

    def result(self) -> dict:
        self.stop_flag.set()
        self.join(5)
        cpu = self.cpu[2:] or [0]
        return {"peak_memory_mb": self.peak, "avg_cpu_percent_of_machine": round(sum(cpu) / len(cpu), 1),
                "max_cpu_percent_of_machine": round(max(cpu), 1)}


def make_clip(client: httpx.Client, pid: int, body: dict) -> dict:
    s = Sampler(pid)
    s.start()
    t = time.time()
    r = client.post("/api/generations", json=body)
    r.raise_for_status()
    gid = r.json()["id"]
    while True:
        g = client.get(f"/api/generations/{gid}").json()
        if g["status"] not in ("queued", "running"):
            break
        time.sleep(1)
    out = {"status": g["status"], "error": g.get("error"), "audio_s": g.get("duration_s"), "wall_s": round(time.time() - t, 1),
           "engine_elapsed_s": g.get("elapsed_s"), **s.result()}
    if g.get("duration_s"):
        out["real_time_factor"] = round(out["wall_s"] / g["duration_s"], 2)
    t = time.time()
    a = client.get(f"/api/generations/{gid}/audio")
    out["audio_fetch_ms"] = round((time.time() - t) * 1000)
    out["audio_bytes"] = len(a.content)
    return out


def timed(fn) -> tuple[float, object]:
    t = time.time()
    v = fn()
    return round((time.time() - t) * 1000), v


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", required=True, help="synthetic voice sample (wav)")
    ap.add_argument("--voice-text", required=True)
    ap.add_argument("--startup-s", type=float, default=None, help="measured by the workflow")
    ap.add_argument("--out", default="qa-out")
    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(exist_ok=True)
    marker = Path(os.environ["VOICE_STUDIO_DATA_DIR"]) / "server.json"
    url = app_url()
    pid = json.loads(marker.read_text())["pid"]
    report: dict = {"machine": {"cpus": psutil.cpu_count(), "memory_gb": round(psutil.virtual_memory().total / 2**30, 1)},
                    "startup_s": args.startup_s}
    with httpx.Client(base_url=url, timeout=60) as client:
        wait_ready(client)
        client.post("/api/engines/unload")
        time.sleep(3)
        s = Sampler(pid)
        s.start()
        time.sleep(10)
        idle = s.result()
        report["idle"] = {"memory_mb": rss_mb(pid), "avg_cpu_percent_of_machine": idle["avg_cpu_percent_of_machine"]}

        report["list_voices_ms"], voices = timed(lambda: client.get("/api/voices").json())
        report["list_clips_ms"], clips = timed(lambda: client.get("/api/generations?limit=200").json())
        report["library_size"] = {"voices": len(voices), "clips": len(clips)}
        report["import_voice_ms"], v = timed(lambda: add_voice(client, Path(args.voice), "Perf voice", "en", args.voice_text))
        report["export_voice_file_ms"], pkg = timed(lambda: client.get(f"/api/voices/{v['id']}/package"))
        report["export_voice_file_bytes"] = len(pkg.content)

        report["sinhala_clip"] = make_clip(client, pid, {"voice_id": v["id"], "text": "ආයුබෝවන්, මෙය පරීක්ෂණ වාක්‍යයකි.",
                                                         "language": "si", "engine_id": "dilu-si", "settings": {}})
        report["english_clip_cold"] = make_clip(client, pid, {"voice_id": v["id"], "text": "This sentence measures how long one clip takes.",
                                                              "language": "en", "engine_id": "f5-en", "settings": {}})
        report["english_clip_warm"] = make_clip(client, pid, {"voice_id": v["id"], "text": "A second sentence, with the model already loaded.",
                                                              "language": "en", "engine_id": "f5-en", "settings": {}})
        report["memory_after_clips_mb"] = rss_mb(pid)
        client.post("/api/engines/unload")
        time.sleep(5)
        report["memory_after_unload_mb"] = rss_mb(pid)

    (out / "perf.json").write_text(json.dumps(report, indent=2, ensure_ascii=False))
    print(json.dumps(report, indent=2, ensure_ascii=False))
    ok = all(report[k]["status"] == "done" for k in ("sinhala_clip", "english_clip_cold", "english_clip_warm"))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
