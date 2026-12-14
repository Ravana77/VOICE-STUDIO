from __future__ import annotations

import sqlite3
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from .. import __version__, library, voice_package
from ..audio import MAX_UPLOAD_BYTES, AudioError
from ..config import Config
from ..settings import LANGUAGES
from ..util import new_id, utc_now
from .deps import get_config, get_conn

router = APIRouter(prefix="/api/voices", tags=["voices"])



class Recording(BaseModel):
    duration_s: float
    sample_rate: int
    created_at: str


class VoiceOut(BaseModel):
    id: str
    name: str
    description: str
    language: str
    accent: str
    gender_label: str
    ref_text: str
    consent_confirmed_at: str
    created_at: str
    updated_at: str
    collection_ids: list[str]
    recording: Recording | None
    generation_count: int
    # Only on the reply to an upload: the sample was longer than the models use and was cut.
    trimmed_from_s: float | None = None


class VoicePatch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str | None = Field(None, min_length=1, max_length=80)
    description: str | None = Field(None, max_length=500)
    language: str | None = None
    accent: str | None = Field(None, max_length=60)
    gender_label: str | None = Field(None, max_length=40)
    ref_text: str | None = Field(None, max_length=1000)
    collection_ids: list[str] | None = None


def _check_language(language: str) -> None:
    if language not in LANGUAGES:
        raise HTTPException(status_code=422, detail=f"Unsupported language: {language}")


def _set_collections(conn: sqlite3.Connection, voice_id: str, collection_ids: list[str]) -> None:
    unique = list(dict.fromkeys(collection_ids))
    if unique:
        marks = ",".join("?" * len(unique))
        found = {r[0] for r in conn.execute(f"SELECT id FROM collections WHERE id IN ({marks})", unique)}
        missing = set(unique) - found
        if missing:
            raise HTTPException(status_code=422, detail="One or more collections don't exist")
    conn.execute("DELETE FROM voice_collections WHERE voice_id = ?", (voice_id,))
    conn.executemany("INSERT INTO voice_collections(voice_id, collection_id) VALUES(?, ?)", [(voice_id, c) for c in unique])


def _load(conn: sqlite3.Connection, voice_id: str) -> VoiceOut:
    if not library.valid_id(voice_id):
        raise HTTPException(status_code=404, detail="Voice not found")
    row = conn.execute("SELECT * FROM voices WHERE id = ?", (voice_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Voice not found")
    return _to_out(conn, row)


def _to_out(conn: sqlite3.Connection, row: sqlite3.Row) -> VoiceOut:
    cols = [r[0] for r in conn.execute("SELECT collection_id FROM voice_collections WHERE voice_id = ?", (row["id"],))]
    rec = conn.execute("SELECT duration_s, sample_rate, created_at FROM voice_recordings WHERE voice_id = ?", (row["id"],)).fetchone()
    gens = conn.execute("SELECT COUNT(*) FROM generations WHERE voice_id = ?", (row["id"],)).fetchone()[0]
    return VoiceOut(**dict(row), collection_ids=cols, recording=Recording(**dict(rec)) if rec else None, generation_count=gens)


async def _save_upload(upload: UploadFile, folder: Path) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=folder, suffix=".upload")
    path = Path(name)
    size = 0
    with open(fd, "wb") as out:
        while chunk := await upload.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_UPLOAD_BYTES:
                out.close()
                path.unlink(missing_ok=True)
                raise HTTPException(status_code=413, detail="The file is larger than 50 MB.")
            out.write(chunk)
    if size == 0:
        path.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail="The file is empty.")
    return path


@router.get("", response_model=list[VoiceOut])
def list_voices(
    collection_id: str | None = None,
    language: str | None = None,
    q: str | None = Query(None, max_length=80),
    conn=Depends(get_conn),
) -> list[VoiceOut]:
    sql = "SELECT v.* FROM voices v"
    where, args = [], []
    if collection_id:
        sql += " JOIN voice_collections vc ON vc.voice_id = v.id"
        where.append("vc.collection_id = ?")
        args.append(collection_id)
    if language:
        where.append("v.language = ?")
        args.append(language)
    if q:
        where.append("(v.name LIKE ? OR v.description LIKE ? OR v.accent LIKE ?)")
        args += [f"%{q}%"] * 3
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY v.updated_at DESC"
    return [_to_out(conn, r) for r in conn.execute(sql, args).fetchall()]


@router.post("", response_model=VoiceOut, status_code=201)
async def create_voice(
    file: UploadFile = File(...),
    name: str = Form(..., min_length=1, max_length=80),
    consent: bool = Form(...),
    description: str = Form("", max_length=500),
    language: str = Form("en"),
    accent: str = Form("", max_length=60),
    gender_label: str = Form("", max_length=40),
    ref_text: str = Form("", max_length=1000),
    collection_ids: str = Form(""),
    request_id: str = Form("", pattern=r"^([A-Za-z0-9_-]{8,64})?$"),
    cfg: Config = Depends(get_config),
    conn=Depends(get_conn),
) -> VoiceOut:
    # The phone app sends a request id; a repeat (after an answer was lost) returns the first voice.
    if request_id:
        row = conn.execute("SELECT id FROM voices WHERE request_id = ?", (request_id,)).fetchone()
        if row:
            return _load(conn, row["id"])
    if not consent:
        raise HTTPException(status_code=422, detail="Please confirm you're allowed to use this voice.")
    if not name.strip():
        raise HTTPException(status_code=422, detail="Please give the voice a name.")
    _check_language(language)
    voice_id = new_id()
    folder = library.voice_dir(cfg, voice_id)
    upload = await _save_upload(file, folder)
    try:
        rec = library.store_sample(cfg, voice_id, upload)
    except AudioError as exc:
        upload.unlink(missing_ok=True)
        library.delete_voice_files(cfg, voice_id)
        raise HTTPException(status_code=422, detail=str(exc))
    now = utc_now()
    try:
        with conn:
            conn.execute(
                "INSERT INTO voices(id, name, description, language, accent, gender_label, ref_text, "
                "consent_confirmed_at, created_at, updated_at, request_id) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (voice_id, name.strip(), description.strip(), language, accent.strip(), gender_label.strip(),
                 ref_text.strip(), now, now, now, request_id or None),
            )
            library.save_recording(conn, voice_id, rec)
            ids = [c for c in collection_ids.split(",") if c.strip()]
            _set_collections(conn, voice_id, ids)
    except sqlite3.IntegrityError:
        library.delete_voice_files(cfg, voice_id)
        row = conn.execute("SELECT id FROM voices WHERE request_id = ?", (request_id,)).fetchone() if request_id else None
        if row:
            return _load(conn, row["id"])
        raise
    except Exception:
        library.delete_voice_files(cfg, voice_id)
        raise
    return _load(conn, voice_id).model_copy(update={"trimmed_from_s": rec["trimmed_from_s"]})


@router.post("/import", response_model=VoiceOut, status_code=201)
async def import_voice(
    file: UploadFile = File(...),
    consent: bool = Form(...),
    cfg: Config = Depends(get_config),
    conn=Depends(get_conn),
) -> VoiceOut:
    """Add a voice from a .vsvoice package made by Voice Studio on another device."""
    if not consent:
        raise HTTPException(status_code=422, detail="Please confirm you're allowed to use this voice.")
    data = await file.read(voice_package.MAX_PACKAGE_BYTES + 1)
    try:
        manifest, sample_name, sample = voice_package.read(data)
    except voice_package.PackageError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    language = manifest["language"] if manifest["language"] in LANGUAGES else "en"
    voice_id = new_id()
    folder = library.voice_dir(cfg, voice_id)
    folder.mkdir(parents=True, exist_ok=True)
    upload = folder / ("import" + Path(sample_name).suffix)
    upload.write_bytes(sample)
    try:
        rec = library.store_sample(cfg, voice_id, upload)
    except AudioError as exc:
        library.delete_voice_files(cfg, voice_id)
        raise HTTPException(status_code=422, detail=str(exc))
    now = utc_now()
    try:
        with conn:
            conn.execute(
                "INSERT INTO voices(id, name, description, language, accent, gender_label, ref_text, "
                "consent_confirmed_at, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (voice_id, manifest["name"], manifest["description"], language, manifest["accent"],
                 manifest["gender_label"], manifest["ref_text"], now, now, now),
            )
            library.save_recording(conn, voice_id, rec)
    except Exception:
        library.delete_voice_files(cfg, voice_id)
        raise
    return _load(conn, voice_id).model_copy(update={"trimmed_from_s": rec["trimmed_from_s"]})


@router.get("/{voice_id}/package")
def export_voice(voice_id: str, cfg: Config = Depends(get_config), conn=Depends(get_conn)) -> Response:
    """The voice as a .vsvoice file, to move it to the phone app or another computer."""
    voice = _load(conn, voice_id)
    path = library.reference_path(cfg, conn, voice_id)
    if path is None or not path.exists():
        raise HTTPException(status_code=404, detail="This voice has no recording")
    data = voice_package.build(voice.model_dump(), path, f"Voice Studio desktop {__version__}")
    safe = "".join(ch if ch.isalnum() or ch in "-_ " else "-" for ch in voice.name).strip()[:60] or "voice"
    return Response(data, media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{safe}.vsvoice"', "Cache-Control": "no-store"})


@router.get("/{voice_id}", response_model=VoiceOut)
def get_voice(voice_id: str, conn=Depends(get_conn)) -> VoiceOut:
    return _load(conn, voice_id)


@router.patch("/{voice_id}", response_model=VoiceOut)
def update_voice(voice_id: str, body: VoicePatch, conn=Depends(get_conn)) -> VoiceOut:
    _load(conn, voice_id)
    changes = body.model_dump(exclude_none=True)
    collection_ids = changes.pop("collection_ids", None)
    if "language" in changes:
        _check_language(changes["language"])
    with conn:
        if changes:
            changes["updated_at"] = utc_now()
            assignments = ", ".join(f"{k} = ?" for k in changes)
            conn.execute(f"UPDATE voices SET {assignments} WHERE id = ?", (*changes.values(), voice_id))
        if collection_ids is not None:
            _set_collections(conn, voice_id, collection_ids)
    return _load(conn, voice_id)


@router.put("/{voice_id}/sample", response_model=VoiceOut)
async def replace_sample(
    voice_id: str,
    file: UploadFile = File(...),
    ref_text: str = Form("", max_length=1000),
    cfg: Config = Depends(get_config),
    conn=Depends(get_conn),
) -> VoiceOut:
    _load(conn, voice_id)
    upload = await _save_upload(file, library.voice_dir(cfg, voice_id))
    try:
        rec = library.store_sample(cfg, voice_id, upload)
    except AudioError as exc:
        upload.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail=str(exc))
    with conn:
        library.save_recording(conn, voice_id, rec)
        conn.execute("UPDATE voices SET ref_text = ?, updated_at = ? WHERE id = ?", (ref_text.strip(), utc_now(), voice_id))
    return _load(conn, voice_id).model_copy(update={"trimmed_from_s": rec["trimmed_from_s"]})


@router.delete("/{voice_id}", status_code=204)
def delete_voice(
    voice_id: str,
    delete_generations: bool = False,
    cfg: Config = Depends(get_config),
    conn=Depends(get_conn),
) -> Response:
    """Deletes the profile and its recordings from disk. Generated clips are kept
    unless delete_generations is true."""
    _load(conn, voice_id)
    gen_files: list[Path] = []
    with conn:
        if delete_generations:
            for row in conn.execute("SELECT id, wav_path FROM generations WHERE voice_id = ?", (voice_id,)):
                if row["wav_path"]:
                    gen_files.append(cfg.data_dir / row["wav_path"])
                gen_files.append(cfg.exports_dir / f"{row['id']}.mp3")
            conn.execute("DELETE FROM generations WHERE voice_id = ?", (voice_id,))
        conn.execute("DELETE FROM voices WHERE id = ?", (voice_id,))
    library.delete_voice_files(cfg, voice_id)
    for path in gen_files:
        path.unlink(missing_ok=True)
    return Response(status_code=204)


@router.get("/{voice_id}/audio")
def voice_audio(
    voice_id: str,
    kind: str = Query("reference", pattern="^(reference|original)$"),
    cfg: Config = Depends(get_config),
    conn=Depends(get_conn),
):
    _load(conn, voice_id)
    row = conn.execute("SELECT original_path, reference_path FROM voice_recordings WHERE voice_id = ?", (voice_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="This voice has no recording")
    path = cfg.data_dir / row[f"{kind}_path"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="The recording file is missing")
    return FileResponse(path, headers={"Cache-Control": "no-store"})
