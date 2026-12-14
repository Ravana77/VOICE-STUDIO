"""Startup tidy-up of leftovers from a crash or a power cut.

Only touches Voice Studio's own data folder, and only files that follow the
app's own naming (32-character ids and .part temporary files). Nothing else
on the computer is looked at.
"""

from __future__ import annotations

import logging
import shutil
import sqlite3
from pathlib import Path

from .config import Config
from .library import valid_id
from .util import utc_now

log = logging.getLogger("voice_studio")

LOW_DISK_BYTES = 300 * 1024 * 1024


def _ids(conn: sqlite3.Connection, table: str) -> set[str]:
    return {row[0] for row in conn.execute(f"SELECT id FROM {table}")}


def tidy(cfg: Config, conn: sqlite3.Connection) -> dict[str, int]:
    counts = {"temp_files": 0, "orphan_clips": 0, "orphan_exports": 0, "orphan_voice_folders": 0, "missing_audio": 0}

    for folder in (cfg.generations_dir, cfg.exports_dir, cfg.voices_dir):
        for pattern in ("*.part", "*.upload"):  # half-written files and uploads cut off by a crash
            for tmp in folder.rglob(pattern):
                tmp.unlink(missing_ok=True)
                counts["temp_files"] += 1

    generations = _ids(conn, "generations")
    done = {row[0] for row in conn.execute("SELECT id FROM generations WHERE status = 'done'")}
    for wav in cfg.generations_dir.glob("*.wav"):
        if valid_id(wav.stem) and wav.stem not in generations:
            wav.unlink(missing_ok=True)
            counts["orphan_clips"] += 1
    for mp3 in cfg.exports_dir.glob("*.mp3"):
        if valid_id(mp3.stem) and mp3.stem not in done:
            mp3.unlink(missing_ok=True)
            counts["orphan_exports"] += 1

    voices = _ids(conn, "voices")
    for folder in cfg.voices_dir.iterdir():
        if folder.is_dir() and valid_id(folder.name) and folder.name not in voices:
            shutil.rmtree(folder, ignore_errors=True)
            counts["orphan_voice_folders"] += 1

    missing = [gid for gid in done if not (cfg.generations_dir / f"{gid}.wav").exists()]
    if missing:
        with conn:
            conn.executemany(
                "UPDATE generations SET status = 'failed', error = ?, finished_at = COALESCE(finished_at, ?) WHERE id = ?",
                [("The audio file for this clip is missing. Press Regenerate to make it again.", utc_now(), gid) for gid in missing],
            )
        counts["missing_audio"] = len(missing)

    if any(counts.values()):
        log.info("Tidied data folder: %s", counts)
    return counts


def disk_free_bytes(path: Path) -> int:
    return shutil.disk_usage(path).free
