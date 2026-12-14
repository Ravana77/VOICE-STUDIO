"""Measure Voice Studio's own speech engines on an ARM64 processor, to judge on-device use.

python scripts/ondevice/bench_engines.py --models <folder> [--threads 4 2] [--out results.json]

Runs the desktop app's real engine classes (F5-TTS English and the Sinhala "Dilu" Piper voice),
on the processor only, with a limited number of threads to resemble a phone. Reports model size on
disk, load time, peak memory (resident set), and the real-time factor (seconds of computing per
second of speech: below 1 is faster than real time) for a short and a longer sentence, with the
default 32 quality steps and the minimum 16. The reference voice is a synthetic tone: the amount of
computing depends only on the lengths, not on the voice, so the timing is the same as for a real
voice (the audio itself is not meant to be listened to).
"""

from __future__ import annotations

import argparse
import gc
import json
import os
import platform
import resource
import sys
import time
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

SHORT_EN = "The weather was calm this morning, so we walked along the river."
LONG_EN = ("The weather was calm this morning, so we walked along the river and talked about music. "
           "Later we stopped at a small cafe, ordered two cups of tea, and watched the boats go by.")
SHORT_SI = "අද උදේ කාලගුණය ඉතා සන්සුන් විය."
LONG_SI = "අද උදේ කාලගුණය ඉතා සන්සුන් විය. අපි ගඟ අසලින් ඇවිද ගොස් සංගීතය ගැන කතා කළෙමු. පසුව අපි කුඩා කඩයකට ගොස් තේ පානය කළෙමු."


def peak_rss_mb() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024


def rss_mb() -> float:
    with open("/proc/self/status") as f:
        for line in f:
            if line.startswith("VmRSS:"):
                return int(line.split()[1]) / 1024
    return 0.0


def tone_wav(path: Path, seconds: float = 6.0, rate: int = 24000) -> Path:
    t = np.arange(int(seconds * rate)) / rate
    env = 0.5 + 0.5 * np.sin(2 * np.pi * 3 * t)
    audio = (0.25 * env * np.sin(2 * np.pi * 180 * t) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(audio.tobytes())
    return path


def limit_onnx_threads(threads: int) -> None:
    """Piper creates its own ONNX Runtime session; make every new session use this many threads."""
    try:
        import onnxruntime as ort
    except ImportError:
        return
    original = getattr(ort.InferenceSession, "_vs_original_init", ort.InferenceSession.__init__)
    ort.InferenceSession._vs_original_init = original

    def init(self, path_or_bytes, sess_options=None, *args, **kwargs):
        opts = sess_options or ort.SessionOptions()
        opts.intra_op_num_threads = threads
        opts.inter_op_num_threads = 1
        original(self, path_or_bytes, opts, *args, **kwargs)

    ort.InferenceSession.__init__ = init


def folder_mb(path: Path) -> float:
    return sum(p.stat().st_size for p in path.rglob("*") if p.is_file() and not p.is_symlink()) / 1e6 if path.exists() else 0.0


def bench_engine(engine_id: str, models: Path, threads: int, ref: Path, sentences: dict[str, str],
                 language: str, steps: list[int | None]) -> dict:
    import torch

    from voice_studio.engines import get_engine
    from voice_studio.engines.base import SynthesisRequest

    torch.set_num_threads(threads)
    os.environ["OMP_NUM_THREADS"] = str(threads)
    limit_onnx_threads(threads)
    engine = get_engine(engine_id)
    engine._base = models  # use the given model folder (same layout as the desktop app's models/)
    ok, why = engine.availability()
    out: dict = {"engine": engine_id, "threads": threads, "ready": ok, "why": why}
    if not ok:
        return out
    before = rss_mb()
    t0 = time.perf_counter()
    engine.load("cpu")
    out["load_s"] = round(time.perf_counter() - t0, 2)
    out["rss_after_load_mb"] = round(rss_mb(), 0)
    out["rss_model_delta_mb"] = round(rss_mb() - before, 0)
    runs = []
    for label, text in sentences.items():
        for nfe in steps:
            settings = {} if nfe is None else {"nfe_step": nfe}
            req = SynthesisRequest(text=text, language=language, reference_wav=ref,
                                   reference_text="Hello, this is a short sample of my voice for the test.",
                                   settings=settings)
            t0 = time.perf_counter()
            res = engine.synthesize(req)
            dt = time.perf_counter() - t0
            audio_s = len(res.audio) / res.sample_rate
            runs.append({"sentence": label, "chars": len(text), "nfe_step": nfe, "compute_s": round(dt, 2),
                         "audio_s": round(audio_s, 2), "rtf": round(dt / audio_s, 2) if audio_s else None})
            print(f"  {engine_id} threads={threads} {label} nfe={nfe}: {dt:.1f} s for {audio_s:.1f} s of audio "
                  f"(RTF {dt / audio_s:.2f}), RSS {rss_mb():.0f} MB", flush=True)
    out["runs"] = runs
    out["peak_rss_mb"] = round(peak_rss_mb(), 0)
    engine.unload()
    gc.collect()
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", required=True)
    ap.add_argument("--threads", type=int, nargs="+", default=[4])
    ap.add_argument("--engines", nargs="+", default=["dilu-si", "f5-en"])
    ap.add_argument("--out")
    args = ap.parse_args()
    models = Path(args.models)
    os.environ["VOICE_STUDIO_MODELS_DIR"] = str(models)
    ref = tone_wav(Path("bench_ref.wav"))
    result: dict = {"machine": platform.machine(), "processor": platform.processor(), "cpus": os.cpu_count(),
                    "python": platform.python_version(), "model_folder_mb": round(folder_mb(models), 0), "engines": []}
    try:
        import torch
        result["torch"] = torch.__version__
    except ImportError:
        pass
    for engine_id in args.engines:
        for threads in args.threads:
            print(f"{engine_id}, {threads} threads", flush=True)
            if engine_id == "f5-en":
                r = bench_engine(engine_id, models, threads, ref, {"short": SHORT_EN, "long": LONG_EN}, "en", [32, 16])
            else:
                r = bench_engine(engine_id, models, threads, ref, {"short": SHORT_SI, "long": LONG_SI}, "si", [None])
            result["engines"].append(r)
    text = json.dumps(result, indent=2, ensure_ascii=False)
    print(text)
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
