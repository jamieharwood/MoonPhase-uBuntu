"""Loopback server for the bundled Orbitly frontend.

The page is served from this machine so ES modules, canvas, localStorage and
fetch work. Public read-only /api requests are forwarded to getorbitly.app.
Visit analytics, device pairing and anything that is not that public API
are answered here and never forwarded. Coordinates are not added to any request.
"""

from __future__ import annotations

import logging
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from . import __version__
from .shellbridge import TRACKING_NEEDLES

log = logging.getLogger(__name__)

UPSTREAM = "https://getorbitly.app"
USER_AGENT = f"Orbitly-Ubuntu/{__version__}"

# Read-only feeds the website asks for. Mutations and admin routes are not forwarded.
PROXY_PREFIXES = (
    "/api/micro-cards",
    "/api/space-weather",
    "/api/aurora/oval",
    "/api/solar-activity",
    "/api/launches",
    "/api/meteor-showers",
    "/api/asteroids",
    "/api/comets",
    "/api/satellites/elements",
    "/api/sky-events",
    "/api/tides",
    "/api/data",
    "/api/history",
    "/api/events",
)

BLOCKED_PREFIXES = (
    "/api/hello",
    "/api/analytics",
    "/api/collect",
    "/api/beacon",
    "/api/track",
    "/api/visit",
    "/api/devices",
    "/api/admin",
)

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".webmanifest": "application/manifest+json",
    ".txt": "text/plain; charset=utf-8",
    ".map": "application/json",
}

FORWARDED_HEADERS = ("Content-Type", "Cache-Control", "Retry-After", "ETag", "Last-Modified")


def web_root() -> Path:
    """The bundled pages. Next to the package in a checkout and inside the snap."""
    override = os.environ.get("ORBITLY_WEB_ROOT")
    if override:
        return Path(override)
    return Path(__file__).resolve().parents[1] / "web" / "static"


def route(method: str, path: str) -> str:
    """``static``, ``proxy``, ``block`` or ``deny`` for one request path."""
    method = method.upper()
    path = path.split("?", 1)[0]
    if any(path == prefix or path.startswith(prefix + "/") for prefix in BLOCKED_PREFIXES):
        return "block"
    lowered = path.lower()
    if any(needle in lowered for needle in TRACKING_NEEDLES if needle.startswith("/api/")):
        return "block"
    if method not in ("GET", "HEAD"):
        return "deny" if path.startswith("/api/") else "deny"
    if any(path == prefix or path.startswith(prefix + "/") for prefix in PROXY_PREFIXES):
        return "proxy"
    if path.startswith("/api/"):
        return "block"
    return "static"


def data_directories() -> tuple[str, str]:
    """WebKit persistent storage. The snap's own directory when confined, else XDG."""
    snap = os.environ.get("SNAP_USER_DATA")
    if snap:
        base = Path(snap)
    else:
        data_home = os.environ.get("XDG_DATA_HOME") or str(Path.home() / ".local" / "share")
        base = Path(data_home) / "orbitly"
    data = base / "webkit"
    cache = base / "webkit-cache"
    data.mkdir(parents=True, exist_ok=True)
    cache.mkdir(parents=True, exist_ok=True)
    return str(data), str(cache)


class _StayOnUpstream:
    """Refuse a redirect that leaves the configured public API host."""

    def __init__(self, origin: str):
        parts = urlsplit(origin)
        self.origin = urlunsplit((parts.scheme, parts.netloc, "", "", ""))
        self.host = (parts.hostname or "").lower()

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ARG002
        host = (urlsplit(newurl).hostname or "").lower()
        if host != self.host:
            raise HTTPError(newurl, code, "redirect left the public API", headers, fp)
        return Request(newurl, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})


class OrbitlyServer:
    """Serves ``root`` on 127.0.0.1 and an ephemeral port."""

    def __init__(self, root: Path | None = None, upstream: str = UPSTREAM):
        self.root = Path(root) if root is not None else web_root()
        self.upstream = upstream.rstrip("/")
        self._httpd: ThreadingHTTPServer | None = None
        self.port = 0

    def start(self) -> int:
        handler = _handler(self.root, self.upstream)
        self._httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.port = int(self._httpd.server_address[1])
        thread = threading.Thread(target=self._httpd.serve_forever, name="orbitly-web", daemon=True)
        thread.start()
        log.info("serving the dashboard at http://127.0.0.1:%s", self.port)
        return self.port

    def stop(self) -> None:
        if self._httpd is not None:
            self._httpd.shutdown()
            self._httpd.server_close()
            self._httpd = None

    @property
    def origin(self) -> str:
        return f"http://127.0.0.1:{self.port}"


def _handler(root: Path, upstream: str):
    guard = _StayOnUpstream(upstream)
    opener = build_opener(_Redirect(guard))

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args) -> None:
            log.debug("web %s", fmt % args)

        def do_GET(self) -> None:  # noqa: N802
            self._dispatch("GET")

        def do_HEAD(self) -> None:  # noqa: N802
            self._dispatch("HEAD")

        def do_POST(self) -> None:  # noqa: N802
            self._dispatch("POST")

        def do_PUT(self) -> None:  # noqa: N802
            self._dispatch("PUT")

        def do_DELETE(self) -> None:  # noqa: N802
            self._dispatch("DELETE")

        def _dispatch(self, method: str) -> None:
            parts = urlsplit(self.path)
            decision = route(method, parts.path)
            if decision == "block":
                self._empty(204)
                return
            if decision == "deny":
                self._empty(403)
                return
            if decision == "proxy":
                self._proxy(method, parts.path, parts.query)
                return
            self._static(method, parts.path)

        def _empty(self, status: int) -> None:
            body = b""
            self.send_response(status)
            self.send_header("Content-Length", "0")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _static(self, method: str, path: str) -> None:
            rel = path.lstrip("/") or "index.html"
            if rel.endswith("/"):
                rel += "index.html"
            candidate = (root / rel).resolve()
            try:
                candidate.relative_to(root.resolve())
            except ValueError:
                self._empty(403)
                return
            if not candidate.is_file():
                self._empty(404)
                return
            data = candidate.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", MIME.get(candidate.suffix.lower(), "application/octet-stream"))
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            if method != "HEAD":
                self.wfile.write(data)

        def _proxy(self, method: str, path: str, query: str) -> None:
            target = upstream + path + (("?" + query) if query else "")
            headers = {"User-Agent": USER_AGENT, "Accept": self.headers.get("Accept", "*/*")}
            if path == "/api/events":
                self._stream(target)
                return
            request = Request(target, headers=headers, method=method)
            try:
                with opener.open(request, timeout=25) as response:
                    payload = response.read()
                    status = getattr(response, "status", 200)
                    self.send_response(status)
                    for name in FORWARDED_HEADERS:
                        value = response.headers.get(name)
                        if value:
                            self.send_header(name, value)
                    self.send_header("Content-Length", str(len(payload)))
                    self.send_header("Cache-Control", response.headers.get("Cache-Control", "no-cache"))
                    self.end_headers()
                    if method != "HEAD":
                        self.wfile.write(payload)
            except HTTPError as exc:
                payload = exc.read() if exc.fp is not None else b""
                self.send_response(exc.code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                if method != "HEAD":
                    self.wfile.write(payload)
            except BrokenPipeError:
                return
            except (URLError, TimeoutError, OSError) as exc:
                log.warning("public feed %s failed: %s", path, exc)
                body = b'{"error":"upstream"}'
                self.send_response(502)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                if method != "HEAD":
                    self.wfile.write(body)

        def _stream(self, target: str) -> None:
            request = Request(target, headers={"User-Agent": USER_AGENT, "Accept": "text/event-stream"})
            try:
                response = opener.open(request, timeout=None)
            except (HTTPError, URLError, TimeoutError, OSError) as exc:
                log.warning("event stream failed: %s", exc)
                self._empty(502)
                return
            try:
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                while True:
                    chunk = response.read(1024)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, OSError):
                return
            finally:
                response.close()

    return Handler


class _Redirect(HTTPRedirectHandler):
    """A redirect handler that refuses to leave the public API host."""

    def __init__(self, guard: _StayOnUpstream):
        super().__init__()
        self._guard = guard

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return self._guard.redirect_request(req, fp, code, msg, headers, newurl)
