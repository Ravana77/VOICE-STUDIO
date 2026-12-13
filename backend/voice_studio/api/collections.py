from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from ..util import new_id, utc_now
from .deps import get_conn

router = APIRouter(prefix="/api/collections", tags=["collections"])


class CollectionIn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=60)
    description: str = Field("", max_length=300)


class CollectionPatch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str | None = Field(None, min_length=1, max_length=60)
    description: str | None = Field(None, max_length=300)


class CollectionOut(BaseModel):
    id: str
    name: str
    description: str
    created_at: str
    voice_count: int


_SELECT = """
    SELECT c.id, c.name, c.description, c.created_at, COUNT(vc.voice_id) AS voice_count
    FROM collections c LEFT JOIN voice_collections vc ON vc.collection_id = c.id
"""


def _get(conn: sqlite3.Connection, collection_id: str) -> CollectionOut:
    row = conn.execute(_SELECT + " WHERE c.id = ? GROUP BY c.id", (collection_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Collection not found")
    return CollectionOut(**dict(row))


@router.get("", response_model=list[CollectionOut])
def list_collections(conn=Depends(get_conn)) -> list[CollectionOut]:
    rows = conn.execute(_SELECT + " GROUP BY c.id ORDER BY c.name COLLATE NOCASE").fetchall()
    return [CollectionOut(**dict(r)) for r in rows]


@router.post("", response_model=CollectionOut, status_code=201)
def create_collection(body: CollectionIn, conn=Depends(get_conn)) -> CollectionOut:
    collection_id = new_id()
    try:
        with conn:
            conn.execute(
                "INSERT INTO collections(id, name, description, created_at) VALUES(?, ?, ?, ?)",
                (collection_id, body.name, body.description, utc_now()),
            )
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=409, detail=f"A collection named '{body.name}' already exists")
    return _get(conn, collection_id)


@router.patch("/{collection_id}", response_model=CollectionOut)
def update_collection(collection_id: str, body: CollectionPatch, conn=Depends(get_conn)) -> CollectionOut:
    _get(conn, collection_id)
    changes = body.model_dump(exclude_none=True)
    if changes:
        assignments = ", ".join(f"{key} = ?" for key in changes)
        try:
            with conn:
                conn.execute(
                    f"UPDATE collections SET {assignments} WHERE id = ?",
                    (*changes.values(), collection_id),
                )
        except sqlite3.IntegrityError:
            raise HTTPException(status_code=409, detail=f"A collection named '{changes.get('name')}' already exists")
    return _get(conn, collection_id)


@router.delete("/{collection_id}", status_code=204)
def delete_collection(collection_id: str, conn=Depends(get_conn)) -> Response:
    """Deletes the collection only. Voices in it are kept."""
    _get(conn, collection_id)
    with conn:
        conn.execute("DELETE FROM collections WHERE id = ?", (collection_id,))
    return Response(status_code=204)
