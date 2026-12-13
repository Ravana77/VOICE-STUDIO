from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from .. import __version__, db, system
from ..config import Config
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


@router.get("/worker")
def worker_status(request: Request) -> dict:
    snap = request.app.state.jobs.snapshot()
    return {"alive": snap.alive, "loaded_engine": snap.loaded_engine, "device": snap.device,
            "restarts": snap.restarts, "current_job": snap.current_job, "queue_length": len(snap.queued)}


@router.get("/stats")
def stats(conn=Depends(get_conn)) -> dict:
    def count(table: str) -> int:
        return conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]

    return {
        "voices": count("voices"),
        "collections": count("collections"),
        "generations": count("generations"),
    }
