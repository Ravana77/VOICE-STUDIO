from __future__ import annotations

import sqlite3
from typing import Iterator

from fastapi import Request

from .. import db
from ..config import Config


def get_config(request: Request) -> Config:
    return request.app.state.config


def get_conn(request: Request) -> Iterator[sqlite3.Connection]:
    conn = db.connect(request.app.state.config.db_path)
    try:
        yield conn
    finally:
        conn.close()
