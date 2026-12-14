"""Starts Voice Studio with a fresh library and the phone link on, for the mobile app's integration test.

Binds only to 127.0.0.1. Prints one JSON line with the pairing details, then serves until killed.
Usage: python scripts/link_test_server.py <data-dir>
"""

from __future__ import annotations

import json
import secrets
import socket
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

import uvicorn  # noqa: E402

from voice_studio.app import create_app  # noqa: E402
from voice_studio.config import Config  # noqa: E402
from voice_studio.phone_link import Device, LinkStore, b64url  # noqa: E402


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main() -> None:
    data = Path(sys.argv[1])
    port, link_port = free_port(), free_port()
    cfg = Config(data_dir=data / "data", models_dir=data / "models", frontend_dist=data / "dist", port=port)
    device = Device(id=secrets.token_hex(8), name="Test phone", key=b64url(secrets.token_bytes(32)), created_at=time.time())
    cfg.data_dir.mkdir(parents=True, exist_ok=True)
    store = LinkStore(cfg.data_dir / "phone_link.json")

    def setup(state):
        state.enabled = True
        state.port = link_port
        state.devices.append(device)

    store.update(setup)
    app = create_app(cfg)
    app.state.link_server.host = "127.0.0.1"
    print(json.dumps({"api_port": port, "link_port": link_port, "device_id": device.id, "key": device.key}), flush=True)
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
