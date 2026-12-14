"""Refuse changes that come from other websites (cross-site request forgery).

Any web page open in the same browser can send simple POST requests, including
multipart uploads, to http://127.0.0.1:8750 without seeing the answer. Browsers
mark such requests with Origin and Sec-Fetch-Site headers, so requests that change
something are only accepted from Voice Studio's own pages (or the dev server).
"""

from __future__ import annotations

from urllib.parse import urlsplit

from starlette.responses import JSONResponse

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
LOCAL_HOSTS = {"127.0.0.1", "localhost", "[::1]", "::1"}


class SameOriginMiddleware:
    def __init__(self, app, port: int, dev_ports: tuple[int, ...] = (5173,)) -> None:
        self.app = app
        self.ports = {port, *dev_ports}

    def _allowed_origin(self, origin: str) -> bool:
        parts = urlsplit(origin)
        return parts.scheme == "http" and parts.hostname in LOCAL_HOSTS and parts.port in self.ports

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["method"] not in SAFE_METHODS:
            headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope["headers"]}
            origin = headers.get("origin")
            site = headers.get("sec-fetch-site")
            if (origin and origin != "null" and not self._allowed_origin(origin)) or origin == "null" or site == "cross-site":
                response = JSONResponse({"detail": "Requests from other websites are not allowed."}, status_code=403)
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)
