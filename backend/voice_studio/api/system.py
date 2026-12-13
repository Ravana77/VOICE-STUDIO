from __future__ import annotations

from fastapi import APIRouter, Depends

from .. import __version__, db, system
from ..config import Config
from ..engines import available_engines
from .deps import get_config, get_conn

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health() -> dict:
    return {"status": "ok", "version": __version__}


@router.get("/system")
def system_info(cfg: Config = Depends(get_config), conn=Depends(get_conn)) -> dict:
    return {
        "version": __version__,
        "schema_version": db.schema_version(conn),
        "platform": system.platform_status(),
        "gpu": system.gpu_status(),
        "tools": system.tool_status(),
        "storage": system.storage_status(cfg),
        "network": {"host": cfg.host, "port": cfg.port, "local_only": cfg.is_loopback},
    }


@router.get("/engines")
def engines() -> list[dict]:
    return [{**engine.info().to_dict(), "loaded": engine.loaded} for engine in available_engines()]


@router.get("/stats")
def stats(conn=Depends(get_conn)) -> dict:
    def count(table: str) -> int:
        return conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]

    return {
        "voices": count("voices"),
        "collections": count("collections"),
        "generations": count("generations"),
    }
