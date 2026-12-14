"""API-level QA against a running Voice Studio (Windows test machine).

- Real English clones of two different voices, and how much each clone sounds like its own
  speaker versus the other one (WavLM speaker-verification similarity).
- Voices added from WAV, MP3, FLAC, OGG, M4A and WebM; bad, silent, too-short and long samples.
- Request checks: empty and too-long text, missing consent, unknown voice.
- Sinhala standard voice on a longer passage.
Writes qa-api.json and state.json (used by qa_restart.py after a restart).
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (add_voice, app_url, char_error_rate, cosine, fetch_wav, generate, speaker_embeddings,  # noqa: E402
                    transcribe, wait_ready, write_report)

CLONE_TEXT = "The library opens at nine on weekdays. Please bring your card and return the books on time."
SINHALA = "ආයුබෝවන්. අද උදේ අපි ගඟ අයිනේ ඇවිදගෙන ගියා. කාලගුණය ඉතා සුන්දරයි, ඒ නිසා අපි සංගීතය ගැන කතා කළා."


def ffmpeg(src: Path, dst: Path, *extra: str) -> Path:
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(src), *extra, str(dst)], check=True)
    return dst


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice-a", required=True, help="first speaker's sample (WAV)")
    ap.add_argument("--voice-a-text", required=True)
    ap.add_argument("--voice-a2", required=True, help="a second clip of the first speaker, for the same-speaker baseline")
    ap.add_argument("--voice-b", required=True, help="a different speaker's sample (WAV)")
    ap.add_argument("--voice-b-text", required=True)
    ap.add_argument("--clone-a", help="a clip already cloned from voice A (e.g. by e2e_check.py)")
    ap.add_argument("--out", default="qa-out")
    ap.add_argument("--steps", type=int, default=32)
    ap.add_argument("--skip-analysis", action="store_true", help="skip similarity and transcription (no model downloads)")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    work = out / "work"
    work.mkdir(exist_ok=True)
    report: dict = {"checks": {}}
    checks = report["checks"]
    a, a2, b = Path(args.voice_a), Path(args.voice_a2), Path(args.voice_b)

    with httpx.Client(base_url=app_url(), timeout=120) as client:
        wait_ready(client)

        # 1. Upload formats and bad samples.
        formats = {}
        for ext, extra in {"mp3": ["-b:a", "128k"], "flac": [], "ogg": ["-c:a", "libvorbis"], "m4a": ["-c:a", "aac"],
                           "webm": ["-c:a", "libopus"]}.items():
            try:
                v = add_voice(client, ffmpeg(a, work / f"a.{ext}", *extra), f"Format {ext}", "en", args.voice_a_text)
                formats[ext] = v["recording"]["duration_s"]
                client.delete(f"/api/voices/{v['id']}")
            except Exception as exc:  # noqa: BLE001
                formats[ext] = f"failed: {exc}"
        report["upload_formats_s"] = formats
        checks["all_formats_accepted"] = all(isinstance(x, float) and x > 3 for x in formats.values())

        bad = {}
        (work / "notaudio.wav").write_text("this is not audio " * 100)
        ffmpeg(a, work / "short.wav", "-t", "1.5")
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono",
                        "-t", "8", str(work / "silent.wav")], check=True)
        for name in ("notaudio.wav", "short.wav", "silent.wav"):
            with open(work / name, "rb") as f:
                r = client.post("/api/voices", files={"file": (name, f, "audio/wav")},
                                data={"name": "Bad", "consent": "true", "language": "en", "ref_text": "x"})
            bad[name] = {"status": r.status_code, "detail": r.json().get("detail") if r.headers.get("content-type", "").startswith("application/json") else r.text[:100]}
        report["bad_samples"] = bad
        checks["bad_samples_refused_clearly"] = all(v["status"] == 422 and isinstance(v["detail"], str) for v in bad.values())

        # A 30 s sample is shortened at a pause and the reply says so.
        ffmpeg(a, work / "long.wav", "-af", "apad=pad_dur=0.6,aloop=loop=4:size=2e9")
        try:
            v = add_voice(client, work / "long.wav", "Long sample", "en", args.voice_a_text)
            report["long_sample"] = {"kept_s": v["recording"]["duration_s"], "trimmed_from_s": v.get("trimmed_from_s")}
            checks["long_sample_cut_and_reported"] = v["recording"]["duration_s"] <= 12.05 and (v.get("trimmed_from_s") or 0) > 15
            client.delete(f"/api/voices/{v['id']}")
        except Exception as exc:  # noqa: BLE001
            report["long_sample"] = f"failed: {exc}"
            checks["long_sample_cut_and_reported"] = False

        with open(a, "rb") as f:
            r = client.post("/api/voices", files={"file": ("a.wav", f, "audio/wav")}, data={"name": "No consent", "consent": "false"})
        checks["consent_required"] = r.status_code == 422

        # 2. The two voices used for cloning.
        va = add_voice(client, a, "QA voice A", "en", args.voice_a_text)
        vb = add_voice(client, b, "QA voice B", "en", args.voice_b_text)

        refused = {}
        for label, body in {
            "empty_text": {"voice_id": va["id"], "text": "   ", "language": "en", "engine_id": "f5-en"},
            "too_long_text": {"voice_id": va["id"], "text": "a" * 5001, "language": "en", "engine_id": "f5-en"},
            "unknown_voice": {"voice_id": "0" * 32, "text": "Hello", "language": "en", "engine_id": "f5-en"},
            "wrong_language": {"voice_id": va["id"], "text": "Hello", "language": "ta", "engine_id": "f5-en"},
        }.items():
            r = client.post("/api/generations", json={**body, "settings": {}})
            refused[label] = r.status_code
        report["refused_requests"] = refused
        checks["bad_requests_refused"] = all(400 <= c < 500 for c in refused.values())

        # 3. Clone voice B (voice A's clone comes from e2e_check.py, or is made here).
        clones = {}
        for label, voice in (("b", vb),) + ((("a", va),) if not args.clone_a else ()):
            g = generate(client, voice["id"], CLONE_TEXT, "en", "f5-en", {"nfe_step": args.steps, "seed": 7})
            clones[label] = {k: g.get(k) for k in ("status", "error", "duration_s", "elapsed_s", "wall_s", "device")}
            if g["status"] == "done":
                fetch_wav(client, g["id"], out / f"clone_{label}.wav")
        report["clones"] = clones
        clone_a = Path(args.clone_a) if args.clone_a else out / "clone_a.wav"
        clone_b = out / "clone_b.wav"

        # 4. Sinhala standard voice on a longer passage.
        try:
            g = generate(client, va["id"], SINHALA, "si", "dilu-si")
        except RuntimeError as exc:
            g = {"status": "refused", "error": str(exc)}
        report["sinhala"] = {k: g.get(k) for k in ("status", "error", "duration_s", "elapsed_s", "device")}
        if g["status"] == "done":
            fetch_wav(client, g["id"], out / "sinhala_long.wav")

        state = {"voices": [va["id"], vb["id"]], "generations": [x["id"] for x in client.get("/api/generations").json()],
                 "settings": client.get("/api/settings").json()}
        (out / "state.json").write_text(json.dumps(state), encoding="utf-8")

    # 5. Similarity and intelligibility (after the app work, so the models don't compete).
    if args.skip_analysis:
        report["analysis"] = "skipped"
    elif clone_a.exists() and clone_b.exists():
        ea, ea2, eb, eca, ecb = speaker_embeddings([a, a2, b, clone_a, clone_b])
        sim = {
            "same_speaker_baseline_a_vs_a2": cosine(ea, ea2),
            "different_speakers_a_vs_b": cosine(ea, eb),
            "clone_a_vs_a": cosine(eca, ea),
            "clone_a_vs_b": cosine(eca, eb),
            "clone_b_vs_b": cosine(ecb, eb),
            "clone_b_vs_a": cosine(ecb, ea),
        }
        report["speaker_similarity"] = sim
        checks["clone_a_closer_to_a"] = sim["clone_a_vs_a"] > sim["clone_a_vs_b"]
        checks["clone_b_closer_to_b"] = sim["clone_b_vs_b"] > sim["clone_b_vs_a"]
        heard = transcribe(clone_b, "openai/whisper-small", "en")
        report["clone_b_transcript"] = heard
        report["clone_b_cer"] = char_error_rate(CLONE_TEXT.lower(), heard.lower())
        checks["clone_b_intelligible"] = report["clone_b_cer"] < 0.2
    else:
        checks["clones_made"] = False
    if (out / "sinhala_long.wav").exists() and not args.skip_analysis:
        heard = transcribe(out / "sinhala_long.wav", "openai/whisper-small", "sinhala")
        report["sinhala"]["whisper_small_transcript"] = heard
        report["sinhala"]["cer_indicative_only"] = char_error_rate(SINHALA, heard)
    checks["sinhala_made"] = report["sinhala"]["status"] == "done"

    report["ok"] = all(checks.values())
    write_report(out, "qa-api", report)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
