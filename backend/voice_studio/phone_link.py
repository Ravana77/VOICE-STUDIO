"""Phone link: lets a paired Voice Studio phone app use this computer over the home network.

Off by default. When the user turns it on, a second, separate listener opens on the local
network (default port 8751). It serves exactly one address, POST /link/v1, and everything
sent through it is encrypted and authenticated with a key that only the paired phone has
(libsodium secretbox: XSalsa20-Poly1305, 256-bit key, shown once as a QR code).

Inside the encryption the phone sends an ordinary Voice Studio API request (method, path,
body). After checking it, the request is passed to the same API the desktop interface uses,
in-process, as if it came from this computer, and the answer goes back encrypted. So the
phone has exactly the desktop's features and rules, and nothing is reachable on the network
without the key. The main app and its data stay bound to 127.0.0.1 as before.

Envelope (both directions): nonce (24 bytes) || secretbox(frame)
frame: 4-byte big-endian length of a UTF-8 JSON header, the header, then raw body bytes.
Request header: {"v":1,"ts":unix seconds,"id":random string,"method","path",
                 "content_type"?, "multipart"?: {"fields":{...},"file_field","filename","mime"}}
Response header: {"v":1,"status","content_type","disposition"?,"id": request id}
"""

from __future__ import annotations

import base64
import ipaddress
import json
import os
import secrets
import socket
import struct
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

import nacl.exceptions
import nacl.secret
import nacl.utils

PROTOCOL = 1
DEFAULT_PORT = 8751
MAX_SKEW_S = 300
MAX_REQUEST_BYTES = 60 * 1024 * 1024
ALLOWED_METHODS = {"GET", "POST", "PATCH", "PUT", "DELETE"}
BLOCKED_PREFIXES = ("/api/docs", "/api/openapi.json", "/api/link")  # phones can't manage pairing
MAX_DEVICES = 8
PAIRING_TTL_S = 600  # a pairing code that no phone has used within 10 minutes stops working


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def unb64url(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


# ---------------------------------------------------------------- envelope

def pack_frame(header: dict, body: bytes = b"") -> bytes:
    raw = json.dumps(header, separators=(",", ":"), ensure_ascii=False).encode()
    return struct.pack(">I", len(raw)) + raw + body


def unpack_frame(frame: bytes) -> tuple[dict, bytes]:
    if len(frame) < 4:
        raise ValueError("short frame")
    n = struct.unpack(">I", frame[:4])[0]
    if n > len(frame) - 4 or n > 64 * 1024:
        raise ValueError("bad header length")
    return json.loads(frame[4:4 + n].decode()), frame[4 + n:]


def seal(key: bytes, header: dict, body: bytes = b"") -> bytes:
    box = nacl.secret.SecretBox(key)
    nonce = nacl.utils.random(nacl.secret.SecretBox.NONCE_SIZE)
    return bytes(box.encrypt(pack_frame(header, body), nonce))  # nonce || ciphertext


def open_sealed(key: bytes, data: bytes) -> tuple[dict, bytes]:
    box = nacl.secret.SecretBox(key)
    return unpack_frame(box.decrypt(data))


# ---------------------------------------------------------------- pairing store

@dataclass
class Device:
    id: str
    name: str
    key: str  # base64url
    created_at: float
    last_seen: float | None = None
    # Set while the pairing code hasn't been used yet; the code stops working after this time.
    pending_until: float | None = None

    def expired(self, now: float) -> bool:
        return self.pending_until is not None and now > self.pending_until


@dataclass
class LinkState:
    enabled: bool = False
    port: int = DEFAULT_PORT
    devices: list[Device] = field(default_factory=list)


class LinkStore:
    """data/phone_link.json. Holds the pairing keys, so it stays on this computer."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.lock = threading.Lock()

    def load(self) -> LinkState:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            known = set(Device.__dataclass_fields__)
            devices = [Device(**{k: v for k, v in d.items() if k in known}) for d in raw.get("devices", [])]
            now = time.time()
            return LinkState(enabled=bool(raw.get("enabled")), port=int(raw.get("port", DEFAULT_PORT)),
                             devices=[d for d in devices if not d.expired(now)])
        except (OSError, ValueError, TypeError):
            return LinkState()

    def save(self, state: LinkState) -> None:
        tmp = self.path.with_suffix(".tmp")
        data = {"enabled": state.enabled, "port": state.port, "devices": [d.__dict__ for d in state.devices]}
        tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
        if os.name != "nt":
            os.chmod(tmp, 0o600)
        tmp.replace(self.path)

    def update(self, fn):
        with self.lock:
            state = self.load()
            result = fn(state)
            self.save(state)
            return result


def local_addresses() -> list[str]:
    """Private IPv4 addresses of this computer, best guess first."""
    found: list[str] = []
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))  # picks the outgoing interface; nothing is sent
            found.append(s.getsockname()[0])
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            found.append(info[4][0])
    except OSError:
        pass
    out = []
    for a in found:
        try:
            ip = ipaddress.ip_address(a)
        except ValueError:
            continue
        if ip.is_private and not ip.is_loopback and not ip.is_link_local and a not in out:
            out.append(a)
    return out


def local_peer(host: str | None) -> bool:
    """True for addresses on a home or office network (private, link-local or loopback)."""
    if not host:
        return False
    try:
        ip = ipaddress.ip_address(host.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return not ip.is_global and not ip.is_multicast and not ip.is_unspecified  # private, CGNAT (VPNs), link-local, loopback


def pairing_uri(addresses: list[str], port: int, device: Device, computer: str) -> str:
    from urllib.parse import quote

    return (f"voicestudio://link?v={PROTOCOL}&h={quote(','.join(addresses[:3]))}&p={port}"
            f"&d={device.id}&k={device.key}&n={quote(computer[:40])}")


# ---------------------------------------------------------------- the network listener

class ReplayGuard:
    def __init__(self) -> None:
        self.seen: dict[str, float] = {}
        self.lock = threading.Lock()

    def check(self, key: str, now: float) -> bool:
        with self.lock:
            for k, t in list(self.seen.items()):
                if now - t > 2 * MAX_SKEW_S:
                    del self.seen[k]
            if key in self.seen:
                return False
            self.seen[key] = now
            return True


def build_multipart(fields: dict, file_field: str, filename: str, mime: str, content: bytes) -> tuple[bytes, str]:
    boundary = "vslink" + secrets.token_hex(12)
    parts = []
    for name, value in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    safe_name = "".join(ch for ch in filename if ch.isalnum() or ch in "._-")[:80] or "sample"
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{safe_name}"\r\n'
                 f"Content-Type: {mime}\r\n\r\n".encode() + content + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def make_link_app(main_app, store: LinkStore, internal_port: int):
    """The ASGI app served on the network: one encrypted endpoint that forwards to main_app."""
    import httpx
    from starlette.applications import Starlette
    from starlette.requests import Request
    from starlette.responses import Response
    from starlette.routing import Route

    guard = ReplayGuard()
    transport = httpx.ASGITransport(app=main_app)
    base = f"http://127.0.0.1:{internal_port}"

    def refuse(status: int = 401) -> Response:
        return Response(b"", status_code=status)

    async def link(request: Request) -> Response:
        if not local_peer(request.client.host if request.client else None):
            return refuse(403)  # only phones on this computer's own network
        device_id = request.headers.get("x-vs-device", "")
        state = store.load()
        device = next((d for d in state.devices if secrets.compare_digest(d.id, device_id)), None) if device_id else None
        if not state.enabled or device is None:
            return refuse()
        length = int(request.headers.get("content-length") or 0)
        if length > MAX_REQUEST_BYTES + 1024:
            return refuse(413)
        data = await request.body()
        if len(data) > MAX_REQUEST_BYTES + 1024:
            return refuse(413)
        key = unb64url(device.key)
        try:
            header, body = open_sealed(key, data)
        except (nacl.exceptions.CryptoError, ValueError):
            return refuse()
        now = time.time()
        method = str(header.get("method", "")).upper()
        path = str(header.get("path", ""))
        req_id = str(header.get("id", ""))
        if header.get("v") != PROTOCOL or not req_id or not guard.check(device.id + ":" + req_id, now):
            return refuse()

        def answer(status: int, content: bytes, content_type: str = "application/json", disposition: str | None = None):
            h = {"v": PROTOCOL, "id": req_id, "status": status, "content_type": content_type}
            if disposition:
                h["disposition"] = disposition
            return Response(seal(key, h, content), media_type="application/octet-stream",
                            headers={"Cache-Control": "no-store"})

        try:
            sent_at = float(header.get("ts", 0))
        except (TypeError, ValueError):
            return refuse()
        if device.pending_until is not None:
            def confirm(s: LinkState) -> None:  # first use of the pairing code: the phone is now linked
                for d in s.devices:
                    if d.id == device.id:
                        d.pending_until = None
            store.update(confirm)
        if abs(now - sent_at) > MAX_SKEW_S:
            return answer(425, json.dumps({"detail": "The phone's clock and this computer's clock are more than "
                                                     "5 minutes apart. Set both to set the time automatically."}).encode())
        if (method not in ALLOWED_METHODS or not path.startswith("/api/") or ".." in path
                or any(path.startswith(p) for p in BLOCKED_PREFIXES)):
            return answer(403, b'{"detail":"Not available from a phone."}')

        headers = {"host": "127.0.0.1", "user-agent": "VoiceStudioPhone"}
        content = body
        if header.get("multipart"):
            mp = header["multipart"]
            content, ctype = build_multipart({str(k): str(v) for k, v in (mp.get("fields") or {}).items()},
                                             str(mp.get("file_field", "file")), str(mp.get("filename", "sample")),
                                             str(mp.get("mime", "application/octet-stream")), body)
            headers["content-type"] = ctype
        elif header.get("content_type"):
            headers["content-type"] = str(header["content_type"])

        async with httpx.AsyncClient(transport=transport, base_url=base, timeout=120) as client:
            resp = await client.request(method, path, content=content if method != "GET" else None, headers=headers)

        def mark_seen(s: LinkState) -> None:
            for d in s.devices:
                if d.id == device.id:
                    d.last_seen = now

        if not device.last_seen or now - device.last_seen > 60:
            store.update(mark_seen)
        return answer(resp.status_code, resp.content, resp.headers.get("content-type", "application/octet-stream"),
                      resp.headers.get("content-disposition"))

    async def hello(_request: Request) -> Response:
        # Lets the phone tell "computer reachable, app running" from "nothing there". Reveals nothing else.
        return Response(json.dumps({"app": "voice-studio", "link": PROTOCOL}), media_type="application/json")

    return Starlette(routes=[Route("/link/v1", link, methods=["POST"]), Route("/link/hello", hello, methods=["GET"])])


class LinkServer:
    """Runs the network listener in a background thread while the phone link is on."""

    def __init__(self, main_app, store: LinkStore, internal_port: int, host: str = "0.0.0.0") -> None:
        self.main_app = main_app
        self.store = store
        self.internal_port = internal_port
        self.host = host
        self.server = None
        self.thread: threading.Thread | None = None
        self.error: str | None = None
        self.port: int | None = None

    @property
    def running(self) -> bool:
        return bool(self.thread and self.thread.is_alive() and self.server and self.server.started)

    def start(self, port: int) -> None:
        import uvicorn

        self.stop()
        self.error = None
        app = make_link_app(self.main_app, self.store, self.internal_port)
        config = uvicorn.Config(app, host=self.host, port=port, log_level="warning", lifespan="off",
                                limit_concurrency=16, timeout_keep_alive=10)
        self.server = uvicorn.Server(config)
        self.server.install_signal_handlers = lambda: None  # type: ignore[method-assign]

        def run():
            try:
                self.server.run()
            except (OSError, SystemExit) as exc:
                self.error = f"Couldn't open port {port} for the phone link ({exc.__class__.__name__})."

        self.thread = threading.Thread(target=run, name="phone-link", daemon=True)
        self.thread.start()
        for _ in range(50):
            if self.server.started or not self.thread.is_alive():
                break
            time.sleep(0.1)
        if not self.server.started and not self.error:
            self.error = f"Couldn't open port {port} for the phone link."
        self.port = port if self.server.started else None

    def stop(self) -> None:
        if self.server is not None:
            self.server.should_exit = True
        if self.thread is not None:
            self.thread.join(timeout=5)
        self.server = None
        self.thread = None
        self.port = None
