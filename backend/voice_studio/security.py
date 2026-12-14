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


# Sent with every response. frame-ancestors / X-Frame-Options stop another website from
# showing Voice Studio inside a hidden frame and tricking clicks (clickjacking).
SECURITY_HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
    (b"cross-origin-opener-policy", b"same-origin"),
    (b"cross-origin-resource-policy", b"same-origin"),
    (b"content-security-policy",
     b"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
     b"media-src 'self' blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; "
     b"base-uri 'none'; form-action 'self'; frame-ancestors 'none'"),
]


class SecurityHeadersMiddleware:
    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        is_docs = scope.get("path", "").startswith("/api/docs") or scope.get("path", "") == "/api/openapi.json"

        async def with_headers(message):
            if message["type"] == "http.response.start":
                names = {k.lower() for k, _ in message.get("headers", [])}
                extra = [(k, v) for k, v in SECURITY_HEADERS
                         if k not in names and not (is_docs and k == b"content-security-policy")]
                message["headers"] = list(message.get("headers", [])) + extra
            await send(message)

        await self.app(scope, receive, with_headers)
