from __future__ import annotations

import json
import re
import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from .. import library, maintenance
from ..audio import AudioError, export_mp3
from ..config import Config
from ..engines import get_engine
from ..jobs import JobManager
from ..settings import LANGUAGES, read_settings
from ..util import new_id, utc_now
from .deps import get_config, get_conn

router = APIRouter(prefix="/api/generations", tags=["generations"])

MAX_TEXT = 5000


class GenerationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    voice_id: str
    text: str = Field(min_length=1, max_length=MAX_TEXT)
    language: str = "en"
    engine_id: str | None = None
    settings: dict = Field(default_factory=dict)
    # Set by the phone app: sending the same request id again returns the first clip instead of
    # making a second one (an answer lost on Wi-Fi is retried safely).
    request_id: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{8,64}$")


class GenerationPatch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=120)


class GenerationOut(BaseModel):
    id: str
    voice_id: str | None
    voice_name: str | None
    engine_id: str
    text: str
    language: str
    settings: dict
    status: str
    phase: str | None
    progress: float
    duration_s: float | None
    elapsed_s: float | None
    device: str | None
    note: str | None
    error: str | None
    title: str
    created_at: str
    finished_at: str | None
    queue_position: int | None


def jobs(request: Request) -> JobManager:
    return request.app.state.jobs


def _out(row: sqlite3.Row, manager: JobManager) -> GenerationOut:
    data = dict(row)
    live = manager.live(data["id"]) if data["status"] in ("queued", "running") else None
    snapshot = manager.snapshot() if live else None
    position = None
    if snapshot and data["id"] in snapshot.queued and snapshot.current_job != data["id"]:
        position = [j for j in snapshot.queued if j != snapshot.current_job].index(data["id"]) + 1
    return GenerationOut(
        id=data["id"], voice_id=data["voice_id"], voice_name=data.get("voice_name"), engine_id=data["engine_id"],
        text=data["text"], language=data["language"], settings=json.loads(data["settings_json"] or "{}"),
        status=data["status"], phase=live.phase if live else None,
        progress=live.progress if live else data["progress"], duration_s=data["duration_s"],
        elapsed_s=data["elapsed_s"], device=data["device"], note=data["note"], error=data["error"],
        title=data["title"], created_at=data["created_at"], finished_at=data["finished_at"], queue_position=position,
    )


_SELECT = "SELECT g.*, v.name AS voice_name FROM generations g LEFT JOIN voices v ON v.id = g.voice_id"


def _get_row(conn: sqlite3.Connection, generation_id: str) -> sqlite3.Row:
    if not library.valid_id(generation_id):
        raise HTTPException(status_code=404, detail="Clip not found")
    row = conn.execute(_SELECT + " WHERE g.id = ?", (generation_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Clip not found")
    return row


def _title(text: str) -> str:
    words = " ".join(text.split())
    return words if len(words) <= 60 else words[:57].rsplit(" ", 1)[0] + "…"


def _existing(conn: sqlite3.Connection, request_id: str | None) -> str | None:
    if not request_id:
        return None
    row = conn.execute("SELECT id FROM generations WHERE request_id = ?", (request_id,)).fetchone()
    return row["id"] if row else None


def _create(conn: sqlite3.Connection, manager: JobManager, body: GenerationIn) -> GenerationOut:
    earlier = _existing(conn, body.request_id)
    if earlier:
        return _out(_get_row(conn, earlier), manager)
    if maintenance.disk_free_bytes(manager.cfg.generations_dir) < maintenance.LOW_DISK_BYTES:
        raise HTTPException(status_code=507, detail="The disk is almost full. Free some space, or delete old clips in History, then try again.")
    if not library.valid_id(body.voice_id):
        raise HTTPException(status_code=404, detail="Voice not found")
    voice = conn.execute("SELECT * FROM voices WHERE id = ?", (body.voice_id,)).fetchone()
    if voice is None:
        raise HTTPException(status_code=404, detail="Voice not found")
    if conn.execute("SELECT 1 FROM voice_recordings WHERE voice_id = ?", (body.voice_id,)).fetchone() is None:
        raise HTTPException(status_code=422, detail="This voice has no recording.")
    if body.language not in LANGUAGES:
        raise HTTPException(status_code=422, detail=f"Unsupported language: {body.language}")
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Please enter some text.")
    engine_id = body.engine_id or read_settings(conn).default_engine
    try:
        engine = get_engine(engine_id)
    except KeyError:
        raise HTTPException(status_code=422, detail=f"Unknown engine: {engine_id}")
    info = engine.info()
    ready, reason = engine.availability()
    if not ready:
        raise HTTPException(status_code=409, detail=reason)
    if body.language not in info.languages:
        names = ", ".join(LANGUAGES.get(code, code) for code in info.languages)
        raise HTTPException(status_code=422, detail=f"{info.name} supports {names} only.")
    if info.needs_reference_text and not voice["ref_text"].strip():
        raise HTTPException(status_code=422, detail="This voice needs the words spoken in its sample. Add them in the Voice Library, then try again.")
    try:
        settings = engine.validate_settings(body.settings)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    generation_id = new_id()
    try:
        with conn:
            conn.execute(
                "INSERT INTO generations(id, voice_id, engine_id, text, language, settings_json, status, title, created_at, request_id) "
                "VALUES(?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)",
                (generation_id, body.voice_id, engine_id, text, body.language, json.dumps(settings), _title(text), utc_now(),
                 body.request_id),
            )
    except sqlite3.IntegrityError:
        earlier = _existing(conn, body.request_id)  # the same request arrived twice at once
        if earlier:
            return _out(_get_row(conn, earlier), manager)
        raise
    manager.submit(generation_id)
    return _out(_get_row(conn, generation_id), manager)


@router.post("", response_model=GenerationOut, status_code=202)
def create_generation(body: GenerationIn, conn=Depends(get_conn), manager: JobManager = Depends(jobs)) -> GenerationOut:
    return _create(conn, manager, body)


@router.get("", response_model=list[GenerationOut])
def list_generations(
    voice_id: str | None = None,
    status: str | None = None,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    conn=Depends(get_conn),
    manager: JobManager = Depends(jobs),
) -> list[GenerationOut]:
    where, args = [], []
    if voice_id:
        where.append("g.voice_id = ?")
        args.append(voice_id)
    if status:
        where.append("g.status = ?")
        args.append(status)
    sql = _SELECT + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY g.created_at DESC, g.rowid DESC LIMIT ? OFFSET ?"
    return [_out(r, manager) for r in conn.execute(sql, (*args, limit, offset)).fetchall()]


@router.get("/{generation_id}", response_model=GenerationOut)
def get_generation(generation_id: str, conn=Depends(get_conn), manager: JobManager = Depends(jobs)) -> GenerationOut:
    return _out(_get_row(conn, generation_id), manager)


@router.patch("/{generation_id}", response_model=GenerationOut)
def rename_generation(generation_id: str, body: GenerationPatch, conn=Depends(get_conn), manager: JobManager = Depends(jobs)) -> GenerationOut:
    _get_row(conn, generation_id)
    with conn:
        conn.execute("UPDATE generations SET title = ? WHERE id = ?", (body.title, generation_id))
    return _out(_get_row(conn, generation_id), manager)


@router.post("/{generation_id}/cancel", response_model=GenerationOut)
def cancel_generation(generation_id: str, conn=Depends(get_conn), manager: JobManager = Depends(jobs)) -> GenerationOut:
    row = _get_row(conn, generation_id)
    if row["status"] not in ("queued", "running"):
        raise HTTPException(status_code=409, detail="This clip isn't being generated.")
    manager.cancel(generation_id)
    return _out(_get_row(conn, generation_id), manager)


@router.post("/{generation_id}/regenerate", response_model=GenerationOut, status_code=202)
def regenerate(generation_id: str, conn=Depends(get_conn), manager: JobManager = Depends(jobs)) -> GenerationOut:
    row = _get_row(conn, generation_id)
    if row["voice_id"] is None:
        raise HTTPException(status_code=409, detail="The voice used for this clip was deleted.")
    settings = json.loads(row["settings_json"] or "{}")
    if settings.get("seed", -1) != -1:
        settings["seed"] = -1  # a regenerate should give a new take
    body = GenerationIn(voice_id=row["voice_id"], text=row["text"], language=row["language"], engine_id=row["engine_id"], settings=settings)
    return _create(conn, manager, body)


def _delete_files(cfg: Config, generation_id: str) -> None:
    (cfg.generations_dir / f"{generation_id}.wav").unlink(missing_ok=True)
    (cfg.exports_dir / f"{generation_id}.mp3").unlink(missing_ok=True)


@router.delete("/{generation_id}", status_code=204)
def delete_generation(generation_id: str, cfg: Config = Depends(get_config), conn=Depends(get_conn), manager: JobManager = Depends(jobs)) -> Response:
    row = _get_row(conn, generation_id)
    if row["status"] in ("queued", "running"):
        manager.cancel(generation_id)
    with conn:
        conn.execute("DELETE FROM generations WHERE id = ?", (generation_id,))
    _delete_files(cfg, generation_id)
    return Response(status_code=204)


@router.delete("", status_code=200)
def delete_all_generations(cfg: Config = Depends(get_config), conn=Depends(get_conn), manager: JobManager = Depends(jobs)) -> dict:
    rows = conn.execute("SELECT id, status FROM generations").fetchall()
    for row in rows:
        if row["status"] in ("queued", "running"):
            manager.cancel(row["id"])
    with conn:
        conn.execute("DELETE FROM generations")
    for row in rows:
        _delete_files(cfg, row["id"])
    return {"deleted": len(rows)}


def _safe_name(title: str) -> str:
    name = re.sub(r"[^A-Za-z0-9 _-]+", "", title).strip().replace(" ", "-")[:60]
    return name or "clip"


@router.get("/{generation_id}/audio")
def generation_audio(
    generation_id: str,
    format: str = Query("wav", pattern="^(wav|mp3)$"),
    download: bool = False,
    cfg: Config = Depends(get_config),
    conn=Depends(get_conn),
):
    row = _get_row(conn, generation_id)
    if row["status"] != "done" or not row["wav_path"]:
        raise HTTPException(status_code=409, detail="This clip isn't ready.")
    wav = cfg.data_dir / row["wav_path"]
    if not wav.exists():
        raise HTTPException(status_code=404, detail="The audio file is missing.")
    path, media = wav, "audio/wav"
    if format == "mp3":
        try:
            path = export_mp3(wav, cfg.exports_dir / f"{generation_id}.mp3", read_settings(conn).mp3_bitrate_kbps)
        except AudioError as exc:
            raise HTTPException(status_code=500, detail=str(exc))
        media = "audio/mpeg"
    filename = f"voice-studio-{_safe_name(row['title'])}.{format}"
    return FileResponse(path, media_type=media, filename=filename if download else None,
                        headers={"Cache-Control": "no-store"})
