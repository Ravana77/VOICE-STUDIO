from __future__ import annotations

import threading

from pydantic import BaseModel, Field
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
        "needs_account": bool(getattr(engine, "needs_account", False)),
        "account_help": getattr(engine, "account_help", ""),
    }


@router.get("")
def list_engines(request: Request) -> list[dict]:
    snapshot = request.app.state.jobs.snapshot()
    downloads = request.app.state.downloads
    return [
        {**_describe(e, downloads), "loaded": snapshot.loaded_engine == e.info().id, "device": snapshot.device if snapshot.loaded_engine == e.info().id else None}
        for e in available_engines()
    ]


class DownloadIn(BaseModel):
    # Used for this one download and never saved or logged.
    hf_token: str | None = Field(default=None, max_length=200)


@router.post("/{engine_id}/download", status_code=202)
def download_engine(engine_id: str, request: Request, body: DownloadIn | None = None) -> dict:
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

    token = (body.hf_token or "").strip() if body else ""

    def run() -> None:
        try:
            if token and getattr(engine, "needs_account", False):
                engine.download(token=token)
            else:
                engine.download()
            downloads[engine_id] = {"state": "done"}
        except Exception as exc:  # the token is never part of these messages
            downloads[engine_id] = {"state": "error", "error": _download_error(exc)}

    downloads[engine_id] = {"state": "downloading"}
    threading.Thread(target=run, daemon=True, name=f"download-{engine_id}").start()
    return downloads[engine_id]


def _download_error(exc: Exception) -> str:
    name = type(exc).__name__
    if name == "AccountNeeded":
        return str(exc)
    if "Connect" in name or "Timeout" in name or "Offline" in name:
        return "Couldn't reach Hugging Face. Check the internet connection and try again."
    if name == "OSError" and "No space" in str(exc):
        return "The disk is full. Free some space and try again."
    return f"Download failed ({name}). Try again; finished files are kept, so it carries on where it stopped."


@router.post("/unload")
def unload(request: Request) -> dict:
    request.app.state.jobs.unload()
    return {"ok": True}
