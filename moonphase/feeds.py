"""Public feeds from https://getorbitly.app.

The same JSON the web dashboard reads. Nothing here identifies a person: no account,
no cookies, no visit reporting. A failure leaves that feed empty so the card can wait.
"""

from __future__ import annotations

import json
import logging
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone

from . import __version__

log = logging.getLogger(__name__)

BASE = "https://getorbitly.app"
USER_AGENT = f"Orbitly-Ubuntu/{__version__}"

# Seconds the desktop may reuse a response. Close to the server's own cache lifetimes.
TTL = {
    "weather": 10 * 60,
    "solar": 5 * 60,
    "launches": 30 * 60,
    "asteroids": 30 * 60,
    "comets": 30 * 60,
    "showers": 30 * 60,
    "oval": 30 * 60,
    "micro": 60,
    "elements": 60 * 60,
}

PATHS = {
    "weather": "/api/space-weather",
    "solar": "/api/solar-activity",
    "launches": "/api/launches?limit=8",
    "asteroids": "/api/asteroids?max=8",
    "comets": "/api/comets",
    "showers": "/api/meteor-showers",
    "oval": "/api/aurora/oval",
    "micro": "/api/micro-cards",
    "elements": "/api/satellites/elements",
}


@dataclass
class Bundle:
    weather: dict | None = None
    solar: dict | None = None
    launches: dict | None = None
    asteroids: dict | None = None
    comets: dict | None = None
    showers: dict | None = None
    oval: dict | None = None
    micro: list | None = None
    elements: dict | None = None
    errors: list[str] = field(default_factory=list)


class Client:
    """A small cache in front of the public JSON routes."""

    def __init__(self, base: str = BASE, getter=None, clock=None):
        self.base = base.rstrip("/")
        self._get = getter  # callable(path) -> parsed JSON or None, for tests
        self._clock = clock or time.monotonic
        self._lock = threading.Lock()
        self._cache: dict[str, tuple[float, object]] = {}

    def load_all(self, force: bool = False) -> Bundle:
        bundle = Bundle()
        with ThreadPoolExecutor(max_workers=len(PATHS)) as pool:
            futures = {name: pool.submit(self.get, name, force) for name in PATHS}
        for name, fut in futures.items():
            try:
                value = fut.result()
            except Exception as exc:  # noqa: BLE001
                log.warning("feed %s failed: %s", name, exc)
                value = None
            if value is None:
                bundle.errors.append(name)
            setattr(bundle, name, value)
        return bundle

    def get(self, name: str, force: bool = False):
        path = PATHS[name]
        ttl = TTL[name]
        now = self._clock()
        if not force:
            with self._lock:
                hit = self._cache.get(name)
            if hit and now - hit[0] < ttl:
                return hit[1]
        value = self._fetch(path)
        if value is not None:
            with self._lock:
                self._cache[name] = (now, value)
        return value

    def _fetch(self, path: str):
        if self._get is not None:
            return self._get(path)
        url = self.base + path
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=12) as res:
                if not 200 <= res.status < 300:
                    return None
                return json.loads(res.read().decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            log.warning("fetch failed %s: %s", url, exc)
            return None


def chance_at(points, latitude: float, longitude: float | None = None):
    """Aurora probability (percent) from the OVATION oval grid, looked up on this computer.

    ``points`` is the oval's ``[longitude 0–359, latitude, probability]`` list. The saved
    coordinates never leave the machine for this lookup: the oval itself is a world grid.
    """
    if not points or latitude is None:
        return None
    try:
        lat = float(latitude)
    except (TypeError, ValueError):
        return None
    if lat != lat:  # NaN
        return None
    band = max(-90, min(90, round(lat / 2) * 2))
    if longitude is None:
        best = 0
        saw = False
        for point in points:
            if point[1] != band:
                continue
            saw = True
            if point[2] > best:
                best = point[2]
        return best if saw else 0
    lon = float(longitude)
    if lon < 0:
        lon += 360
    grid_lon = round(lon / 2) * 2
    if grid_lon >= 360:
        grid_lon = 0
    for point in points:
        if point[0] == grid_lon and point[1] == band:
            return point[2]
    return 0


def future_launches(body: dict | None, now: datetime) -> list[dict]:
    """Launches whose net time is still ahead, soonest first."""
    launches = ((body or {}).get("data") or {}).get("launches") or []
    now = now.astimezone(timezone.utc)
    out = []
    for item in launches:
        when = _parse_time(item.get("net"))
        if when is not None and when > now:
            out.append(item)
    out.sort(key=lambda item: item.get("net") or "")
    return out


def next_crewed(body: dict | None, now: datetime) -> dict | None:
    crew = ((body or {}).get("data") or {}).get("nextCrewed")
    if not isinstance(crew, dict):
        return None
    when = _parse_time(crew.get("net"))
    if when is None or when <= now.astimezone(timezone.utc):
        return None
    return crew


def _parse_time(text) -> datetime | None:
    if not text or not isinstance(text, str):
        return None
    try:
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        when = datetime.fromisoformat(text)
    except ValueError:
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    return when.astimezone(timezone.utc)
