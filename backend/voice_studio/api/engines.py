from __future__ import annotations

import threading

from fastapi import APIRouter, HTTPException, Request

from ..engines import available_engines, get_engine

router = APIRouter(prefix="/api/engines", tags=["engines"])


def _describe(engine, downloads: dict) -> dict:
    ready, reason = engine.availability()
    info = engine.info()
    return {
        **info.to_dict(),
        "ready": ready,
        "unavailable_reason": reason,
        "can_download": hasattr(engine, "download"),
        "download_size_mb": getattr(engine, "download_size_mb", None),
        "download": downloads.get(info.id),
    }


@router.get("")
def list_engines(request: Request) -> list[dict]:
    snapshot = request.app.state.jobs.snapshot()
    downloads = request.app.state.downloads
    return [
        {**_describe(e, downloads), "loaded": snapshot.loaded_engine == e.info().id, "device": snapshot.device if snapshot.loaded_engine == e.info().id else None}
        for e in available_engines()
    ]


@router.post("/{engine_id}/download", status_code=202)
def download_engine(engine_id: str, request: Request) -> dict:
    """Download model files. This is the only place Voice Studio uses the internet."""
    try:
        engine = get_engine(engine_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Unknown engine")
    if not hasattr(engine, "download"):
        raise HTTPException(status_code=400, detail="This engine has nothing to download.")
    downloads = request.app.state.downloads
    if downloads.get(engine_id, {}).get("state") == "downloading":
        return downloads[engine_id]

    def run() -> None:
        try:
            engine.download()
            downloads[engine_id] = {"state": "done"}
        except Exception as exc:
            downloads[engine_id] = {"state": "error", "error": f"Download failed: {exc}"}

    downloads[engine_id] = {"state": "downloading"}
    threading.Thread(target=run, daemon=True, name=f"download-{engine_id}").start()
    return downloads[engine_id]


@router.post("/unload")
def unload(request: Request) -> dict:
    request.app.state.jobs.unload()
    return {"ok": True}
