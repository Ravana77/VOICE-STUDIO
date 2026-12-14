"""Start Voice Studio: python -m voice_studio [--no-browser]"""

from __future__ import annotations

import sys
import threading
import webbrowser

import uvicorn

from .app import create_app
from .config import load_config
from .console import make_console_safe


def main() -> None:
    make_console_safe()
    cfg = load_config()
    if not cfg.is_loopback:
        print(f"WARNING: Voice Studio is listening on {cfg.host}; other devices on your network can reach it.")
    url = f"http://127.0.0.1:{cfg.port}"
    print(f"Voice Studio is starting at {url}")
    app = create_app(cfg)
    if "--no-browser" not in sys.argv:
        threading.Timer(1.5, webbrowser.open, args=(url,)).start()
    uvicorn.run(app, host=cfg.host, port=cfg.port, log_level="info")


if __name__ == "__main__":
    main()
