"""Generation queue: one job at a time, run in the worker process.

The queue lives in memory. Job rows in SQLite carry the lasting state, so
History survives restarts; jobs that were mid-way when the app closed are
marked as interrupted on the next start.
"""

from __future__ import annotations

import logging
import multiprocessing as mp
import queue
import threading
from dataclasses import dataclass, field

from . import db
from .config import Config
from .util import utc_now

log = logging.getLogger("voice_studio.jobs")

ACTIVE = ("queued", "running")


def mark_interrupted(conn) -> int:
    with conn:
        cur = conn.execute(
            "UPDATE generations SET status = 'failed', error = ?, finished_at = ? WHERE status IN ('queued', 'running')",
            ("Voice Studio was closed before this finished. Press Regenerate to try again.", utc_now()),
        )
    return cur.rowcount


@dataclass
class LiveState:
    phase: str = "queued"
    progress: float = 0.0


@dataclass
class WorkerStatus:
    alive: bool = False
    loaded_engine: str | None = None
    device: str | None = None
    restarts: int = 0
    current_job: str | None = None
    queued: list[str] = field(default_factory=list)


class JobManager:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self._ctx = mp.get_context("spawn")
        self._pending: "queue.Queue[str | None]" = queue.Queue()
        self._order: list[str] = []
        self._cancelled: set[str] = set()
        self._live: dict[str, LiveState] = {}
        self._lock = threading.Lock()
        self._proc = None
        self._requests = None
        self._events = None
        self.status = WorkerStatus()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, name="voice-studio-jobs", daemon=True)
        self._thread.start()

    # ----- public API -----
    def submit(self, job_id: str) -> None:
        with self._lock:
            self._order.append(job_id)
            self._live[job_id] = LiveState()
        self._pending.put(job_id)

    def live(self, job_id: str) -> LiveState | None:
        with self._lock:
            return self._live.get(job_id)

    def cancel(self, job_id: str) -> bool:
        with self._lock:
            if job_id not in self._live:
                return False
            self._cancelled.add(job_id)
            running = self.status.current_job == job_id
        if running:
            self._kill_worker()
        return True

    def snapshot(self) -> WorkerStatus:
        with self._lock:
            alive = self._proc is not None and self._proc.is_alive()
            return WorkerStatus(alive, self.status.loaded_engine, self.status.device, self.status.restarts,
                                self.status.current_job, list(self._order))

    def unload(self) -> None:
        """Free model memory now by stopping the worker; it restarts on the next job."""
        if self.status.current_job is None:
            self._kill_worker()
            self.status.loaded_engine = self.status.device = None

    def shutdown(self) -> None:
        self._stop.set()
        self._pending.put(None)
        self._kill_worker(graceful=True)

    # ----- internals -----
    def _ensure_worker(self) -> None:
        if self._proc is not None and self._proc.is_alive():
            return
        from . import worker

        if self._proc is not None:
            self.status.restarts += 1
        self._requests = self._ctx.Queue()
        self._events = self._ctx.Queue()
        self._proc = self._ctx.Process(
            target=worker.run, args=(self._requests, self._events, str(self.cfg.models_dir)),
            name="voice-studio-worker", daemon=True,
        )
        self._proc.start()
        self.status.loaded_engine = self.status.device = None

    def _kill_worker(self, graceful: bool = False) -> None:
        proc = self._proc
        if proc is None or not proc.is_alive():
            return
        if graceful and self._requests is not None:
            try:
                self._requests.put(None)
                proc.join(3)
            except Exception:
                pass
        if proc.is_alive():
            proc.terminate()
            proc.join(5)
        if proc.is_alive():
            proc.kill()
            proc.join(2)

    def _update(self, job_id: str, **fields) -> None:
        conn = db.connect(self.cfg.db_path)
        try:
            with conn:
                sets = ", ".join(f"{k} = ?" for k in fields)
                conn.execute(f"UPDATE generations SET {sets} WHERE id = ?", (*fields.values(), job_id))
        finally:
            conn.close()

    def _finish(self, job_id: str) -> None:
        with self._lock:
            self._live.pop(job_id, None)
            self._cancelled.discard(job_id)
            if job_id in self._order:
                self._order.remove(job_id)
            if self.status.current_job == job_id:
                self.status.current_job = None

    def _load_job(self, job_id: str) -> dict | None:
        from .settings import read_settings

        conn = db.connect(self.cfg.db_path)
        try:
            row = conn.execute("SELECT * FROM generations WHERE id = ?", (job_id,)).fetchone()
            if row is None:
                return None
            settings = read_settings(conn)
            rec = conn.execute("SELECT reference_path FROM voice_recordings WHERE voice_id = ?", (row["voice_id"],)).fetchone()
            voice = conn.execute("SELECT ref_text FROM voices WHERE id = ?", (row["voice_id"],)).fetchone()
        finally:
            conn.close()
        import json

        return {
            "job_id": job_id,
            "engine_id": row["engine_id"],
            "text": row["text"],
            "language": row["language"],
            "settings": json.loads(row["settings_json"] or "{}"),
            "reference_wav": str(self.cfg.data_dir / rec["reference_path"]) if rec else None,
            "reference_text": voice["ref_text"] if voice else "",
            "out_path": str(self.cfg.generations_dir / f"{job_id}.wav"),
            "device_preference": settings.device_preference,
            "unload_after_s": settings.unload_model_after_minutes * 60,
        }

    def _loop(self) -> None:
        while not self._stop.is_set():
            job_id = self._pending.get()
            if job_id is None:
                return
            with self._lock:
                cancelled = job_id in self._cancelled
            if cancelled:
                self._update(job_id, status="cancelled", finished_at=utc_now())
                self._finish(job_id)
                continue
            try:
                self._run(job_id)
            except Exception as exc:  # never let the loop die
                log.exception("job %s failed", job_id)
                self._update(job_id, status="failed", error=f"Unexpected error: {exc}", finished_at=utc_now())
                self._finish(job_id)

    def _run(self, job_id: str) -> None:
        job = self._load_job(job_id)
        if job is None:
            self._finish(job_id)
            return
        with self._lock:
            self.status.current_job = job_id
            self._live[job_id] = LiveState(phase="starting")
        self._ensure_worker()
        self._update(job_id, status="running", progress=0.0)
        self._requests.put(job)
        while True:
            try:
                event = self._events.get(timeout=0.5)
            except queue.Empty:
                if self._proc is None or not self._proc.is_alive():
                    with self._lock:
                        was_cancelled = job_id in self._cancelled
                    if was_cancelled:
                        self._update(job_id, status="cancelled", finished_at=utc_now())
                    else:
                        self._update(job_id, status="failed", finished_at=utc_now(),
                                     error="The speech engine stopped unexpectedly. This can happen when the computer runs out of memory. Try shorter text or 'Processor only' in Settings.")
                    self._finish(job_id)
                    return
                continue
            kind = event.get("type")
            if kind == "status":
                self.status.loaded_engine = event.get("loaded")
                self.status.device = event.get("device")
                continue
            if event.get("job_id") != job_id:
                continue
            if kind == "phase":
                with self._lock:
                    if job_id in self._live:
                        self._live[job_id].phase = event["phase"]
            elif kind == "progress":
                with self._lock:
                    if job_id in self._live:
                        self._live[job_id].progress = event["progress"]
            elif kind == "done":
                self._update(job_id, status="done", progress=1.0, wav_path=f"generations/{job_id}.wav",
                             duration_s=event["duration_s"], device=event["device"], note=event.get("note"),
                             elapsed_s=event.get("elapsed_s"), finished_at=utc_now())
                self._finish(job_id)
                return
            elif kind == "error":
                log.warning("generation %s failed: %s", job_id, event.get("trace"))
                self._update(job_id, status="failed", error=event["error"], finished_at=utc_now())
                self._finish(job_id)
                return
