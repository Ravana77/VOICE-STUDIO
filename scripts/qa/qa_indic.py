"""Tamil and Hindi with the real IndicF5 model, through the running app.

Clones a native Indian-language prompt (IndicF5's own Punjabi example) and an English
sample into Tamil and Hindi, then checks each clip with Whisper (multilingual, small):
character error rate against the text, and speaker similarity to its reference.
Whisper-small is weak on Tamil, so the error rates are a rough guide, not a verdict.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (add_voice, app_url, char_error_rate, cosine, fetch_wav, generate, speaker_embeddings,  # noqa: E402
                    transcribe, wait_ready, write_report)

TAMIL = "இன்று காலை வானிலை மிகவும் அமைதியாக இருந்தது. நாங்கள் ஆற்றங்கரையில் நடந்து சென்று இசையைப் பற்றி பேசினோம்."
HINDI = "आज सुबह मौसम बहुत शांत था। हम नदी के किनारे टहलने गए और संगीत के बारे में बातें कीं।"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompt-dir", required=True)
    ap.add_argument("--english", required=True)
    ap.add_argument("--english-text", required=True)
    ap.add_argument("--out", default="qa-out")
    ap.add_argument("--steps", type=int, default=32)
    args = ap.parse_args()
    out = Path(args.out)
    prompt = Path(args.prompt_dir) / "punjabi_prompt.wav"
    prompt_text = (Path(args.prompt_dir) / "punjabi_prompt.txt").read_text(encoding="utf-8")
    report: dict = {"clips": {}, "checks": {}}

    with httpx.Client(base_url=app_url(), timeout=120) as client:
        wait_ready(client)
        eng = {e["id"]: e for e in client.get("/api/engines").json()}["indicf5"]
        report["engine_ready"] = eng["ready"]
        if not eng["ready"]:
            write_report(out, "qa-indic", report)
            return 1
        native = add_voice(client, prompt, "IndicF5 Punjabi prompt", "hi", prompt_text)
        english = add_voice(client, Path(args.english), "English sample", "en", args.english_text)
        jobs = [("ta_from_indic_prompt", native, TAMIL, "ta"), ("hi_from_indic_prompt", native, HINDI, "hi"),
                ("ta_from_english_sample", english, TAMIL, "ta")]
        for label, voice, text, lang in jobs:
            g = generate(client, voice["id"], text, lang, "indicf5", {"nfe_step": args.steps, "seed": 11})
            report["clips"][label] = {k: g.get(k) for k in ("status", "error", "duration_s", "elapsed_s", "wall_s", "device")}
            if g["status"] == "done":
                fetch_wav(client, g["id"], out / f"{label}.wav")

    refs = {"ta_from_indic_prompt": prompt, "hi_from_indic_prompt": prompt, "ta_from_english_sample": Path(args.english)}
    for label, clip in report["clips"].items():
        path = out / f"{label}.wav"
        if not path.exists():
            continue
        lang, text = ("tamil", TAMIL) if label.startswith("ta") else ("hindi", HINDI)
        heard = transcribe(path, "openai/whisper-small", lang)
        clip["transcript"] = heard
        clip["cer"] = char_error_rate(text, heard)
        e_clip, e_ref, e_other = speaker_embeddings([path, refs[label], Path(args.english) if refs[label] == prompt else prompt])
        clip["similarity_to_own_reference"] = cosine(e_clip, e_ref)
        clip["similarity_to_other_reference"] = cosine(e_clip, e_other)
    checks = report["checks"]
    checks["all_clips_made"] = all(c["status"] == "done" for c in report["clips"].values())
    checks["plausible_length"] = all(2 < (c.get("duration_s") or 0) < 25 for c in report["clips"].values())
    checks["hindi_intelligible"] = report["clips"].get("hi_from_indic_prompt", {}).get("cer", 1) < 0.35
    checks["closer_to_own_reference"] = all(c.get("similarity_to_own_reference", 0) > c.get("similarity_to_other_reference", 1)
                                           for c in report["clips"].values())
    report["ok"] = all(checks.values())
    write_report(out, "qa-indic", report)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
