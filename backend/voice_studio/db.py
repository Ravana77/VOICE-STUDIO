"""SQLite storage: connection helper and schema migrations.

Migrations are plain SQL scripts applied in order; PRAGMA user_version records
how many have run, so upgrading the app never loses existing voices.
"""

from __future__ import annotations

import sqlite3
from pathlib import Path

MIGRATIONS: list[str] = [
    # 1: initial schema
    """
    CREATE TABLE voices (
        id                    TEXT PRIMARY KEY,
        name                  TEXT NOT NULL,
        description           TEXT NOT NULL DEFAULT '',
        language              TEXT NOT NULL DEFAULT 'en',
        accent                TEXT NOT NULL DEFAULT '',
        gender_label          TEXT NOT NULL DEFAULT '',
        ref_text              TEXT NOT NULL DEFAULT '',
        consent_confirmed_at  TEXT NOT NULL,
        created_at            TEXT NOT NULL,
        updated_at            TEXT NOT NULL
    );

    CREATE TABLE voice_recordings (
        id              TEXT PRIMARY KEY,
        voice_id        TEXT NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
        original_path   TEXT NOT NULL,
        reference_path  TEXT NOT NULL,
        duration_s      REAL NOT NULL,
        sample_rate     INTEGER NOT NULL,
        created_at      TEXT NOT NULL
    );

    CREATE TABLE collections (
        id           TEXT PRIMARY KEY,
        name         TEXT NOT NULL UNIQUE COLLATE NOCASE,
        description  TEXT NOT NULL DEFAULT '',
        created_at   TEXT NOT NULL
    );

    CREATE TABLE voice_collections (
        voice_id       TEXT NOT NULL REFERENCES voices(id) ON DELETE CASCADE,
        collection_id  TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        PRIMARY KEY (voice_id, collection_id)
    );

    CREATE TABLE generations (
        id             TEXT PRIMARY KEY,
        voice_id       TEXT REFERENCES voices(id) ON DELETE SET NULL,
        engine_id      TEXT NOT NULL,
        text           TEXT NOT NULL,
        language       TEXT NOT NULL,
        settings_json  TEXT NOT NULL DEFAULT '{}',
        wav_path       TEXT,
        duration_s     REAL,
        status         TEXT NOT NULL,
        error          TEXT,
        title          TEXT NOT NULL DEFAULT '',
        created_at     TEXT NOT NULL
    );
    CREATE INDEX idx_generations_created ON generations(created_at DESC);

    CREATE TABLE settings (
        key    TEXT PRIMARY KEY,
        value  TEXT NOT NULL
    );
    """,
    # 2: generation progress and outcome details
    """
    ALTER TABLE generations ADD COLUMN progress REAL NOT NULL DEFAULT 0;
    ALTER TABLE generations ADD COLUMN device TEXT;
    ALTER TABLE generations ADD COLUMN note TEXT;
    ALTER TABLE generations ADD COLUMN finished_at TEXT;
    ALTER TABLE generations ADD COLUMN elapsed_s REAL;
    """,
    # 3: request ids, so a phone that resends after a lost answer never makes a clip or voice twice
    """
    ALTER TABLE generations ADD COLUMN request_id TEXT;
    ALTER TABLE voices ADD COLUMN request_id TEXT;
    CREATE UNIQUE INDEX idx_generations_request ON generations(request_id) WHERE request_id IS NOT NULL;
    CREATE UNIQUE INDEX idx_voices_request ON voices(request_id) WHERE request_id IS NOT NULL;
    """,
]


def connect(db_path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def schema_version(conn: sqlite3.Connection) -> int:
    return conn.execute("PRAGMA user_version").fetchone()[0]


def migrate(conn: sqlite3.Connection) -> int:
    """Apply pending migrations. Returns the resulting schema version."""
    version = schema_version(conn)
    for index, script in enumerate(MIGRATIONS[version:], start=version + 1):
        with conn:
            conn.executescript(script)
            conn.execute(f"PRAGMA user_version = {index}")
    return schema_version(conn)
