from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from ..engines import get_engine
from ..settings import LANGUAGES, AppSettings, AppSettingsUpdate, read_settings, write_settings
from .deps import get_conn

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("", response_model=AppSettings)
def get_settings(conn=Depends(get_conn)) -> AppSettings:
    return read_settings(conn)


@router.patch("", response_model=AppSettings)
def update_settings(update: AppSettingsUpdate, conn=Depends(get_conn)) -> AppSettings:
    if update.default_engine is not None:
        try:
            get_engine(update.default_engine)
        except KeyError:
            raise HTTPException(status_code=422, detail=f"Unknown engine: {update.default_engine}")
    return write_settings(conn, update)


@router.get("/languages")
def languages() -> dict[str, str]:
    return LANGUAGES
