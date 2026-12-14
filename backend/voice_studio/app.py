"""FastAPI application factory."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from . import __version__, db
from .api import collections, engines, generations, link, settings, system, voices
from .phone_link import LinkServer, LinkStore
from .jobs import JobManager, mark_interrupted
from .maintenance import tidy
from .security import SameOriginMiddleware, SecurityHeadersMiddleware
from .config import Config, ensure_dirs, load_config

NOT_BUILT_PAGE = """<!doctype html><html><head><meta charset="utf-8"><title>Voice Studio</title></head>
<body style="font-family:system-ui;background:#0e0f13;color:#e7e8ee;padding:48px">
<h1>Voice Studio API is running</h1>
<p>The interface hasn't been built yet. Run <code>npm run build</code> in the <code>frontend</code> folder,
then refresh this page.</p></body></html>"""


def create_app(cfg: Config | None = None) -> FastAPI:
    cfg = cfg or load_config()
    ensure_dirs(cfg)
    conn = db.connect(cfg.db_path)
    try:
        db.migrate(conn)
        mark_interrupted(conn)
        tidy(cfg, conn)
    finally:
        conn.close()

    manager = JobManager(cfg)
    link_store = LinkStore(cfg.data_dir / "phone_link.json")

    @asynccontextmanager
    async def lifespan(_app):
        state = link_store.load()
        if state.enabled:
            _app.state.link_server.start(state.port)
        yield
        _app.state.link_server.stop()
        manager.shutdown()

    app = FastAPI(title="Voice Studio", version=__version__, docs_url="/api/docs",
                  openapi_url="/api/openapi.json", lifespan=lifespan)
    app.state.config = cfg
    app.state.jobs = manager
    app.state.downloads = {}
    app.state.link_store = link_store
    app.state.link_server = LinkServer(app, link_store, cfg.port)

    # Reject requests whose Host header isn't this machine (blocks DNS-rebinding
    # attacks from web pages). Only applies while bound to loopback.
    if cfg.is_loopback:
        app.add_middleware(
            TrustedHostMiddleware,
            allowed_hosts=["127.0.0.1", "localhost", "[::1]", "testserver"],
        )

    app.add_middleware(SameOriginMiddleware, port=cfg.port)
    app.add_middleware(SecurityHeadersMiddleware)

    app.include_router(system.router)
    app.include_router(settings.router)
    app.include_router(collections.router)
    app.include_router(voices.router)
    app.include_router(engines.router)
    app.include_router(generations.router)
    app.include_router(link.router)

    dist = cfg.frontend_dist
    index = dist / "index.html"
    if (dist / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/") or path == "api":
            raise HTTPException(status_code=404, detail="Not found")
        if not index.exists():
            return HTMLResponse(NOT_BUILT_PAGE)
        candidate = (dist / path).resolve()
        if path and candidate.is_file() and candidate.is_relative_to(dist.resolve()):
            return FileResponse(candidate)
        return FileResponse(index)

    return app
