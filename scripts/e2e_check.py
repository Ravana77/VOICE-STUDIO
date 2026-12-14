"""End-to-end check of a running Voice Studio, used on the Windows test machine.

python scripts/e2e_check.py --url http://127.0.0.1:8750 --sample ref.wav --sample-text "..." --out e2e-out

1. Adds a voice from the sample (with consent), as a person would.
2. Generates English speech with the real F5-TTS model.
3. Downloads WAV and MP3 and checks them.
4. Optionally transcribes the clip with Whisper to check the words are intelligible.
Writes report.json to --out and exits non-zero on failure.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import wave
from pathlib import Path

import httpx

TEXT = "Good morning. Voice Studio is running on Windows, and this sentence was generated from a saved voice."


def words(text: str) -> list[str]:
    return re.findall(r"[a-z]+", text.lower())


def wait_ready(client: httpx.Client, timeout: float = 300) -> None:
    end = time.time() + timeout
    while time.time() < end:
        try:
            if client.get("/api/health").json().get("status") == "ok":
                return
        except httpx.HTTPError:
            pass
        time.sleep(1)
    raise SystemExit("Voice Studio didn't start")


def transcribe(path: Path) -> str:
    import numpy as np
    from transformers import pipeline

    with wave.open(str(path)) as w:
        sr = w.getframerate()
        audio = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768
    asr = pipeline("automatic-speech-recognition", model="openai/whisper-base.en", device="cpu")
    return asr({"raw": audio, "sampling_rate": sr})["text"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=None, help="default: the port recorded by the running app, else 8750")
    ap.add_argument("--sample", required=True)
    ap.add_argument("--sample-text", required=True)
    ap.add_argument("--out", default="e2e-out")
    ap.add_argument("--steps", type=int, default=32)
    ap.add_argument("--transcribe", action="store_true")
    ap.add_argument("--sinhala", action="store_true", help="also check the Sinhala standard voice")
    args = ap.parse_args()
    if args.url is None:
        import os

        marker = Path(os.environ.get("VOICE_STUDIO_DATA_DIR", Path(__file__).resolve().parents[1] / "data")) / "server.json"
        for _ in range(60):  # the app writes it as it starts
            if marker.exists():
                break
            time.sleep(1)
        port = json.loads(marker.read_text())["port"] if marker.exists() else 8750
        args.url = f"http://127.0.0.1:{port}"
        print(f"Checking Voice Studio at {args.url}")
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    report: dict = {"ok": False}

    with httpx.Client(base_url=args.url, timeout=60) as client:
        wait_ready(client)
        engines = {e["id"]: e for e in client.get("/api/engines").json()}
        report["engines"] = {k: {"ready": v["ready"], "reason": v["unavailable_reason"]} for k, v in engines.items()}
        if not engines["f5-en"]["ready"]:
            print(json.dumps(report, indent=2))
            raise SystemExit("F5-TTS isn't ready: " + engines["f5-en"]["unavailable_reason"])

        with open(args.sample, "rb") as f:
            r = client.post("/api/voices", files={"file": ("sample.wav", f, "audio/wav")},
                            data={"name": "Windows test voice", "consent": "true", "language": "en", "ref_text": args.sample_text})
        r.raise_for_status()
        voice = r.json()
        report["voice_recording_s"] = voice["recording"]["duration_s"]

        started = time.time()
        r = client.post("/api/generations", json={"voice_id": voice["id"], "text": TEXT, "language": "en",
                                                  "engine_id": "f5-en", "settings": {"nfe_step": args.steps, "seed": 1234}})
        r.raise_for_status()
        gen_id = r.json()["id"]
        phases = []
        while True:
            g = client.get(f"/api/generations/{gen_id}").json()
            if not phases or phases[-1] != g["phase"]:
                phases.append(g["phase"])
            if g["status"] not in ("queued", "running"):
                break
            if time.time() - started > 1800:
                raise SystemExit("Generation took over 30 minutes")
            time.sleep(2)
        report.update({"status": g["status"], "error": g["error"], "duration_s": g["duration_s"],
                       "elapsed_s": g["elapsed_s"], "device": g["device"], "phases": phases})
        if g["status"] != "done":
            print(json.dumps(report, indent=2))
            raise SystemExit(f"Generation failed: {g['error']}")

        wav_path, mp3_path = out / "clip.wav", out / "clip.mp3"
        wav_path.write_bytes(client.get(f"/api/generations/{gen_id}/audio", params={"format": "wav"}).content)
        r = client.get(f"/api/generations/{gen_id}/audio", params={"format": "mp3", "download": "true"})
        r.raise_for_status()
        mp3_path.write_bytes(r.content)
        report["mp3_bytes"] = len(r.content)
        report["mp3_filename_header"] = r.headers.get("content-disposition", "")
        with wave.open(str(wav_path)) as w:
            report["wav"] = {"sample_rate": w.getframerate(), "channels": w.getnchannels(), "seconds": round(w.getnframes() / w.getframerate(), 2)}

        # Speed of a second, warm clip (model already loaded).
        t = time.time()
        r = client.post("/api/generations", json={"voice_id": voice["id"], "text": "This is the second clip.", "language": "en",
                                                  "engine_id": "f5-en", "settings": {"nfe_step": args.steps}})
        second = r.json()["id"]
        while client.get(f"/api/generations/{second}").json()["status"] in ("queued", "running"):
            time.sleep(1)
        report["warm_clip_elapsed_s"] = round(time.time() - t, 1)

        if args.sinhala:
            r = client.post("/api/generations", json={"voice_id": voice["id"], "text": "ආයුබෝවන්. මෙය සිංහල හඬ පරීක්ෂණයකි.",
                                                      "language": "si", "engine_id": "dilu-si", "settings": {}})
            r.raise_for_status()
            sid = r.json()["id"]
            while (sg := client.get(f"/api/generations/{sid}").json())["status"] in ("queued", "running"):
                time.sleep(1)
            report["sinhala"] = {k: sg[k] for k in ("status", "error", "duration_s", "elapsed_s", "device")}
            if sg["status"] == "done":
                (out / "sinhala.wav").write_bytes(client.get(f"/api/generations/{sid}/audio").content)

    expected = len(words(TEXT))
    seconds = report["wav"]["seconds"]
    report["checks"] = {
        "plausible_length": 3.0 < seconds < 20.0,
        "mono_24k": report["wav"] == {**report["wav"], "sample_rate": 24000, "channels": 1},
        "mp3_made": report["mp3_bytes"] > 10_000,
    }
    if args.sinhala:
        report["checks"]["sinhala"] = report["sinhala"]["status"] == "done" and 1.0 < (report["sinhala"]["duration_s"] or 0) < 15
    if args.transcribe:
        heard = transcribe(wav_path)
        got = set(words(heard))
        report["transcript"] = heard.strip()
        report["word_match"] = round(len([w for w in words(TEXT) if w in got]) / expected, 2)
        report["checks"]["intelligible"] = report["word_match"] >= 0.6
    report["ok"] = all(report["checks"].values())
    (out / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
