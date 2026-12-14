"""Phone link settings (only reachable from this computer, never through the link itself)."""

from __future__ import annotations

import platform
import secrets
import time

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from ..phone_link import DEFAULT_PORT, MAX_DEVICES, PAIRING_TTL_S, Device, b64url, local_addresses, pairing_uri

router = APIRouter(prefix="/api/link", tags=["phone link"])


class LinkUpdate(BaseModel):
    enabled: bool
    port: int | None = Field(None, ge=1024, le=65535)


class PairIn(BaseModel):
    name: str = Field("Phone", min_length=1, max_length=40)


def _status(request: Request) -> dict:
    store, server = request.app.state.link_store, request.app.state.link_server
    state = store.load()
    return {
        "enabled": state.enabled,
        "running": server.running,
        "port": state.port,
        "error": server.error,
        "addresses": local_addresses(),
        "computer_name": platform.node() or "This computer",
        "devices": [{"id": d.id, "name": d.name, "created_at": d.created_at, "last_seen": d.last_seen,
                     "pending_until": d.pending_until} for d in state.devices],
    }


@router.get("")
def link_status(request: Request) -> dict:
    return _status(request)


@router.post("")
def set_link(body: LinkUpdate, request: Request) -> dict:
    store, server = request.app.state.link_store, request.app.state.link_server

    def change(state):
        state.enabled = body.enabled
        if body.port:
            state.port = body.port
        return state.port

    port = store.update(change)
    if body.enabled:
        server.start(port)
    else:
        server.stop()
    return _status(request)


@router.post("/devices")
def pair(body: PairIn, request: Request) -> dict:
    """Make a key for a new phone. The key is shown once, inside the pairing code."""
    store = request.app.state.link_store
    now = time.time()
    device = Device(id=secrets.token_hex(8), name=body.name.strip(), key=b64url(secrets.token_bytes(32)), created_at=now,
                    pending_until=now + PAIRING_TTL_S)

    def add(state):
        if len(state.devices) >= MAX_DEVICES:
            raise HTTPException(status_code=409, detail=f"Up to {MAX_DEVICES} phones can be linked. Remove one first.")
        state.devices.append(device)
        return state.port

    port = store.update(add)
    status = _status(request)
    addresses = status["addresses"]
    if not addresses:
        status["warning"] = "This computer doesn't seem to be on a home network, so the phone may not find it."
    status["pairing_uri"] = pairing_uri(addresses or ["0.0.0.0"], port, device, status["computer_name"])
    status["device_id"] = device.id
    status["expires_at"] = device.pending_until
    return status


@router.delete("/devices/{device_id}")
def unpair(device_id: str, request: Request) -> dict:
    store = request.app.state.link_store

    def remove(state):
        before = len(state.devices)
        state.devices = [d for d in state.devices if d.id != device_id]
        if len(state.devices) == before:
            raise HTTPException(status_code=404, detail="That phone isn't linked")

    store.update(remove)
    return _status(request)


__all__ = ["router", "DEFAULT_PORT"]
