"""Voice profiles: database rows plus their files under data/voices/<id>/."""

from __future__ import annotations

import re
import shutil
import sqlite3
from pathlib import Path

from .audio import MAX_ORIGINAL_SECONDS, AudioError, make_reference, probe
from .config import Config
from .util import new_id, utc_now

_ID = re.compile(r"^[0-9a-f]{32}$")


def valid_id(value: str) -> bool:
    return bool(_ID.match(value))


def voice_dir(cfg: Config, voice_id: str) -> Path:
    if not valid_id(voice_id):
        raise ValueError("Invalid id")
    return cfg.voices_dir / voice_id


def store_sample(cfg: Config, voice_id: str, upload: Path) -> dict:
    """Validate an uploaded sample, keep the original and make the reference clip.
    Returns the recording fields. On failure nothing is left behind."""
    info = probe(upload)
    if info.duration_s > MAX_ORIGINAL_SECONDS:
        raise AudioError("This recording is longer than 10 minutes. Please use a shorter clip.")
    folder = voice_dir(cfg, voice_id)
    folder.mkdir(parents=True, exist_ok=True)
    original = folder / f"original.{info.extension}"
    reference_tmp = folder / "reference.new.wav"
    try:
        ref_info = make_reference(upload, reference_tmp)
    except Exception:
        reference_tmp.unlink(missing_ok=True)
        raise
    for old in folder.glob("original.*"):
        old.unlink()
    shutil.move(str(upload), original)
    reference = folder / "reference.wav"
    reference_tmp.replace(reference)
    return {
        "original_path": str(original.relative_to(cfg.data_dir)),
        "reference_path": str(reference.relative_to(cfg.data_dir)),
        "duration_s": round(ref_info.duration_s, 2),
        "sample_rate": ref_info.sample_rate,
        "original_format": info.extension,
        "original_duration_s": round(info.duration_s, 2),
        "trimmed_from_s": ref_info.trimmed_from_s,
    }


def save_recording(conn: sqlite3.Connection, voice_id: str, rec: dict) -> None:
    conn.execute("DELETE FROM voice_recordings WHERE voice_id = ?", (voice_id,))
    conn.execute(
        "INSERT INTO voice_recordings(id, voice_id, original_path, reference_path, duration_s, sample_rate, created_at) "
        "VALUES(?, ?, ?, ?, ?, ?, ?)",
        (new_id(), voice_id, rec["original_path"], rec["reference_path"], rec["duration_s"], rec["sample_rate"], utc_now()),
    )


def reference_path(cfg: Config, conn: sqlite3.Connection, voice_id: str) -> Path | None:
    row = conn.execute("SELECT reference_path FROM voice_recordings WHERE voice_id = ?", (voice_id,)).fetchone()
    return cfg.data_dir / row["reference_path"] if row else None


def delete_voice_files(cfg: Config, voice_id: str) -> None:
    folder = voice_dir(cfg, voice_id)
    if folder.exists():
        shutil.rmtree(folder)
