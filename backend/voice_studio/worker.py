"""The inference worker: a separate process that owns the speech models.

If a model crashes or exhausts memory, only this process is affected; the app
reports the problem and starts a fresh worker for the next job.
"""

from __future__ import annotations

import os
import queue
import time
import traceback
from pathlib import Path


def run(requests, events, models_dir: str) -> None:  # pragma: no cover - runs in a child process
    from .console import make_console_safe

    make_console_safe()
    os.environ["VOICE_STUDIO_MODELS_DIR"] = models_dir
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
    os.environ["HF_HUB_OFFLINE"] = "1"  # generation only reads files already in models/

    from .audio import write_wav
    from .engines import SynthesisRequest, get_engine
    from .engines.devices import free_gpu_memory, is_out_of_memory
    from .synth import LongSynthesis

    loaded = None  # engine currently holding memory
    unload_after = 600.0
    last_used = time.monotonic()

    def unload():
        nonlocal loaded
        if loaded is not None:
            loaded.unload()
            loaded = None
            free_gpu_memory()
            events.put({"type": "status", "loaded": None, "device": None})

    events.put({"type": "ready", "pid": os.getpid()})
    while True:
        timeout = None if loaded is None else max(1.0, unload_after - (time.monotonic() - last_used))
        try:
            job = requests.get(timeout=timeout)
        except queue.Empty:
            unload()
            continue
        if job is None:
            unload()
            return

        job_id = job["job_id"]
        unload_after = float(job.get("unload_after_s", 600))
        started = time.monotonic()
        note = None
        try:
            engine = get_engine(job["engine_id"])
            if loaded is not None and loaded is not engine:
                unload()
            device = engine.preferred_device(job.get("device_preference", "auto"))

            def progress(fraction: float) -> None:
                events.put({"type": "progress", "job_id": job_id, "progress": max(0.0, min(1.0, float(fraction)))})

            request = SynthesisRequest(
                text=job["text"],
                language=job["language"],
                reference_wav=Path(job["reference_wav"]) if job.get("reference_wav") else None,
                reference_text=job.get("reference_text", ""),
                settings=job.get("settings", {}),
            )
            long_job = LongSynthesis(request)
            events.put({"type": "phase", "job_id": job_id, "phase": "loading"})
            try:
                engine.load(device)
                loaded = engine
                events.put({"type": "status", "loaded": job["engine_id"], "device": device})
                events.put({"type": "phase", "job_id": job_id, "phase": "generating"})
                audio, sample_rate = long_job.run(engine, progress)
            except Exception as exc:
                if device == "cuda" and is_out_of_memory(exc) and job.get("device_preference", "auto") == "auto":
                    # Not enough graphics memory: free it and try once more on the processor.
                    engine.unload()
                    loaded = None
                    free_gpu_memory()
                    device = "cpu"
                    note = "Not enough graphics memory, so this clip was made on the processor (slower)."
                    events.put({"type": "phase", "job_id": job_id, "phase": "retrying_on_cpu"})
                    engine.load("cpu")
                    loaded = engine
                    events.put({"type": "status", "loaded": job["engine_id"], "device": "cpu"})
                    audio, sample_rate = long_job.run(engine, progress)  # carries on from the part that failed
                else:
                    raise
            duration = write_wav(Path(job["out_path"]), audio, sample_rate)
            events.put({
                "type": "done", "job_id": job_id, "duration_s": round(duration, 2),
                "device": device, "note": note, "elapsed_s": round(time.monotonic() - started, 2),
            })
        except Exception as exc:
            message = str(exc) or type(exc).__name__
            if is_out_of_memory(exc):
                message = "Not enough graphics memory for this text. Try shorter text, or choose 'Processor only' in Settings."
            events.put({"type": "error", "job_id": job_id, "error": message, "trace": traceback.format_exc(limit=5)})
            if job.get("unload_after_s", 600) == 0:
                unload()
        finally:
            last_used = time.monotonic()
            if unload_after == 0:
                unload()
