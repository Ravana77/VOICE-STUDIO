"""Start Voice Studio: python -m voice_studio [--no-browser]"""

from __future__ import annotations

import atexit
import dataclasses
import json
import os
import socket
import sys
import threading
import webbrowser

import uvicorn

from .app import create_app
from .config import ensure_dirs, load_config
from .console import make_console_safe

PORT_TRIES = 20


def can_bind(host: str, port: int) -> bool:
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    with socket.socket(family, socket.SOCK_STREAM) as s:
        if os.name != "nt":
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind((host, port))
            return True
        except OSError:
            return False


def pick_port(host: str, preferred: int, fixed: bool) -> int | None:
    """Windows reserves blocks of ports for Hyper-V, WSL and Docker; skip to a free one."""
    if fixed:
        return preferred if can_bind(host, preferred) else None
    for port in range(preferred, preferred + PORT_TRIES):
        if can_bind(host, port):
            return port
    return None


def hold_instance_lock(data_dir):
    """Lock data/app.lock for as long as this process runs. Returns the open file, or None
    when another Voice Studio already holds it (two copies would share one database)."""
    data_dir.mkdir(parents=True, exist_ok=True)
    handle = open(data_dir / "app.lock", "a+b")
    try:
        if os.name == "nt":
            import msvcrt

            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return None
    return handle


def running_url(data_dir) -> str:
    try:
        port = json.loads((data_dir / "server.json").read_text(encoding="utf-8"))["port"]
    except (OSError, ValueError, KeyError):
        port = 8750
    return f"http://127.0.0.1:{port}"


def main() -> None:
    make_console_safe()
    cfg = load_config()
    lock = hold_instance_lock(cfg.data_dir)
    if lock is None:
        url = running_url(cfg.data_dir)
        print(f"Voice Studio is already running at {url}")
        if "--no-browser" not in sys.argv:
            webbrowser.open(url)
        return
    fixed = "VOICE_STUDIO_PORT" in os.environ
    port = pick_port(cfg.host, cfg.port, fixed)
    if port is None:
        print(f"Voice Studio couldn't use port {cfg.port}"
              f"{'' if fixed else f' or the {PORT_TRIES - 1} after it'}. Another program may be using it,"
              " or Windows may have reserved it. Set VOICE_STUDIO_PORT to another number and try again.")
        sys.exit(1)
    if port != cfg.port:
        print(f"Port {cfg.port} isn't available, so Voice Studio is using port {port}.")
        cfg = dataclasses.replace(cfg, port=port)
    if not cfg.is_loopback:
        print(f"WARNING: Voice Studio is listening on {cfg.host}; other devices on your network can reach it.")

    ensure_dirs(cfg)
    marker = cfg.data_dir / "server.json"
    marker.write_text(json.dumps({"port": port, "pid": os.getpid()}), encoding="utf-8")
    atexit.register(lambda: marker.unlink(missing_ok=True))

    url = f"http://127.0.0.1:{port}"
    print(f"Voice Studio is starting at {url}")
    app = create_app(cfg)
    if "--no-browser" not in sys.argv:
        threading.Timer(1.5, webbrowser.open, args=(url,)).start()
    uvicorn.run(app, host=cfg.host, port=port, log_level="info")


if __name__ == "__main__":
    main()
