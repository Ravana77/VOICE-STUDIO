"""User settings, stored as JSON values in the settings table."""

from __future__ import annotations

import json
import sqlite3
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

LANGUAGES = {
    "en": "English",
    "ta": "Tamil",
    "hi": "Hindi",
    "si": "Sinhala (experimental)",
}


class AppSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    default_output_format: Literal["wav", "mp3"] = "wav"
    default_language: Literal["en", "ta", "hi", "si"] = "en"
    default_engine: str = "mock"
    default_speed: float = Field(1.0, ge=0.5, le=2.0)
    device_preference: Literal["auto", "cuda", "cpu"] = "auto"
    unload_model_after_minutes: int = Field(10, ge=0, le=240)
    mp3_bitrate_kbps: Literal[96, 128, 192, 256, 320] = 192


class AppSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    default_output_format: Literal["wav", "mp3"] | None = None
    default_language: Literal["en", "ta", "hi", "si"] | None = None
    default_engine: str | None = None
    default_speed: float | None = Field(None, ge=0.5, le=2.0)
    device_preference: Literal["auto", "cuda", "cpu"] | None = None
    unload_model_after_minutes: int | None = Field(None, ge=0, le=240)
    mp3_bitrate_kbps: Literal[96, 128, 192, 256, 320] | None = None


def read_settings(conn: sqlite3.Connection) -> AppSettings:
    stored = {row["key"]: json.loads(row["value"]) for row in conn.execute("SELECT key, value FROM settings")}
    known = {k: v for k, v in stored.items() if k in AppSettings.model_fields}
    return AppSettings(**known)


def write_settings(conn: sqlite3.Connection, update: AppSettingsUpdate) -> AppSettings:
    changes = update.model_dump(exclude_none=True)
    merged = read_settings(conn).model_copy(update=changes)
    AppSettings.model_validate(merged.model_dump())  # re-validate the whole object
    with conn:
        for key, value in changes.items():
            conn.execute(
                "INSERT INTO settings(key, value) VALUES(?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, json.dumps(value)),
            )
    return read_settings(conn)
