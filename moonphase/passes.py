"""ISS, Tiangong and Hubble ground tracks and passes.

Elements come from ``GET /api/satellites/elements``. Propagation uses the Ubuntu
``sgp4`` package (the same 2010 SGP4 the web dashboard's satellite.js is built on).
The saved coordinates stay on this computer. Times are UTC. The Sun's altitude is
only the darkness check for a "visible" pass and is not shown.
"""

from __future__ import annotations

import json
import math
import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from sgp4.api import Satrec
from sgp4 import omm

from . import astro, skypos

STEP_MS = 30 * 1000
WINDOW_MS = 48 * 60 * 60 * 1000
TRACK_MIN = 45
MIN_EL = 10
NIGHT_SUN = -6.0
EARTH_RADIUS_KM = 6378.137
SUN_RADIUS_KM = 695700
FLATTENING = 1 / 298.257223563
_E2 = FLATTENING * (2 - FLATTENING)

CRAFTS = ("iss", "tiangong", "hubble")
COMPASS_KEYS = (
    "passes_compass_n", "passes_compass_nne", "passes_compass_ne", "passes_compass_ene",
    "passes_compass_e", "passes_compass_ese", "passes_compass_se", "passes_compass_sse",
    "passes_compass_s", "passes_compass_ssw", "passes_compass_sw", "passes_compass_wsw",
    "passes_compass_w", "passes_compass_wnw", "passes_compass_nw", "passes_compass_nnw",
)
_HERE = os.path.dirname(__file__)
_LAND = None


@dataclass
class Pass:
    key: str
    start: datetime
    end: datetime
    max_el: float
    rise_key: str
    set_key: str
    visible: bool

    def as_alert(self) -> dict:
        return {"key": self.key, "start": self.start, "end": self.end, "maxEl": self.max_el,
                "visible": self.visible, "riseKey": self.rise_key, "setKey": self.set_key}


@dataclass
class Look:
    az: float
    el: float


@dataclass
class Overhead:
    tracks: dict[str, list[list[tuple[float, float]]]] = field(default_factory=dict)
    now: dict[str, tuple[float, float]] = field(default_factory=dict)
    look: dict[str, Look] = field(default_factory=dict)
    passes: list[Pass] = field(default_factory=list)
    arc: list[tuple[float, float]] = field(default_factory=list)
    attribution: str = ""


def compass_key(azimuth_deg: float) -> str:
    az = float(azimuth_deg)
    az = ((az % 360) + 360) % 360
    # Math.round, not Python's bankers' round: 0.5 goes away from zero.
    index = math.floor(az / 22.5 + 0.5) % 16
    return COMPASS_KEYS[index]


def split_antimeridian(points: list[dict]) -> list[list[dict]]:
    """Split a lon/lat line so no segment crosses the antimeridian."""
    if not points:
        return []
    segments = []
    seg = [points[0]]
    for point in points[1:]:
        previous = seg[-1]
        raw = point["lon"] - previous["lon"]
        if abs(raw) <= 180:
            seg.append(point)
            continue
        unwrapped = previous["lon"] + (raw - 360 if raw > 0 else raw + 360)
        edge = 180 if unwrapped > previous["lon"] else -180
        denom = unwrapped - previous["lon"]
        t = 0 if denom == 0 else (edge - previous["lon"]) / denom
        t = min(1, max(0, t))
        lat = previous["lat"] + (point["lat"] - previous["lat"]) * t
        seg.append({"lon": edge, "lat": lat})
        segments.append(seg)
        seg = [{"lon": -edge, "lat": lat}, point]
    if seg:
        segments.append(seg)
    return segments


def project(lon: float, lat: float) -> tuple[float, float]:
    """Equirectangular: longitude into 0..360, latitude flipped into 0..180."""
    return lon + 180, 90 - lat


def in_earth_shadow(sat: tuple[float, float, float], sun: tuple[float, float, float]) -> bool:
    """Conical Earth umbra. True when the Earth hides the Sun from the satellite."""
    n = math.sqrt(sat[0] ** 2 + sat[1] ** 2 + sat[2] ** 2)
    sun_dist = math.sqrt(sun[0] ** 2 + sun[1] ** 2 + sun[2] ** 2)
    if not n > 0 or not sun_dist > 0:
        return False
    if n <= EARTH_RADIUS_KM:
        return True
    to_sun = (sun[0] - sat[0], sun[1] - sat[1], sun[2] - sat[2])
    dist_sun = math.sqrt(to_sun[0] ** 2 + to_sun[1] ** 2 + to_sun[2] ** 2)
    if not dist_sun > 0:
        return False
    cos = ((-sat[0]) * to_sun[0] + (-sat[1]) * to_sun[1] + (-sat[2]) * to_sun[2]) / (n * dist_sun)
    cos = max(-1.0, min(1.0, cos))
    theta = math.acos(cos)
    theta_earth = math.asin(min(1.0, EARTH_RADIUS_KM / n))
    theta_sun = math.asin(min(1.0, SUN_RADIUS_KM / dist_sun))
    return theta_earth > theta_sun and theta < (theta_earth - theta_sun)


def sunlit(sat, sun) -> bool:
    if not sat or not sun:
        return False
    return not in_earth_shadow(sat, sun)


def _jday(when: datetime) -> float:
    """Julian date, the same calendar formula satellite.js uses."""
    when = when.astimezone(timezone.utc)
    y, m, d = when.year, when.month, when.day
    sec = when.hour * 3600 + when.minute * 60 + when.second + when.microsecond / 1e6
    return (367.0 * y - math.floor((7 * (y + math.floor((m + 9) / 12.0))) * 0.25)
            + math.floor(275 * m / 9.0) + d + 1721013.5 + sec / 86400.0)


def _gstime(jd: float) -> float:
    tut1 = (jd - 2451545.0) / 36525.0
    temp = (-6.2e-6 * tut1 ** 3 + 0.093104 * tut1 ** 2
            + (876600.0 * 3600 + 8640184.812866) * tut1 + 67310.54841)
    temp = (temp * math.pi / 180.0 / 240.0) % (2 * math.pi)
    if temp < 0:
        temp += 2 * math.pi
    return temp


def _sun_eci(when: datetime) -> tuple[float, float, float]:
    pos = astro.moon_sun_position(astro.julian_date(when))
    eps = math.radians(astro.axial_tilt_deg(when))
    lon = math.radians(pos.sun_lon)
    return (math.cos(lon) * pos.sun_distance_km,
            math.sin(lon) * math.cos(eps) * pos.sun_distance_km,
            math.sin(lon) * math.sin(eps) * pos.sun_distance_km)


def satrec_from_entry(entry: dict) -> Satrec | None:
    """A satellite record from an elements-feed entry (OMM, or a two-line set)."""
    try:
        if entry.get("omm") and entry.get("source") != "tle":
            return _from_omm(entry["omm"])
        if entry.get("line1") and entry.get("line2"):
            return Satrec.twoline2rv(entry["line1"], entry["line2"])
        if entry.get("omm"):
            return _from_omm(entry["omm"])
    except (KeyError, ValueError, TypeError, RuntimeError):
        return None
    return None


def _from_omm(raw: dict) -> Satrec:
    fields = {}
    for key, value in raw.items():
        if value is None:
            continue
        fields[key] = str(value)
    epoch = fields["EPOCH"]
    if epoch.endswith("Z"):
        epoch = epoch[:-1]
    if "." not in epoch:
        epoch += ".000000"
    else:
        head, frac = epoch.split(".", 1)
        epoch = head + "." + (frac + "000000")[:6]
    fields["EPOCH"] = epoch
    sat = Satrec()
    omm.initialize(sat, fields)
    return sat


def _eci(sat: Satrec, when: datetime) -> tuple[float, float, float] | None:
    jd = _jday(when)
    whole = math.floor(jd)
    err, r, _v = sat.sgp4(whole, jd - whole)
    if err != 0 or r is None:
        return None
    if not all(math.isfinite(c) for c in r):
        return None
    return r


def _ecef(eci: tuple[float, float, float], gmst: float) -> tuple[float, float, float]:
    x, y, z = eci
    return (x * math.cos(gmst) + y * math.sin(gmst),
            -x * math.sin(gmst) + y * math.cos(gmst),
            z)


def geodetic(sat: Satrec, when: datetime) -> dict | None:
    eci = _eci(sat, when)
    if eci is None:
        return None
    gmst = _gstime(_jday(when))
    x, y, z = _ecef(eci, gmst)
    a, e2 = EARTH_RADIUS_KM, _E2
    b = a * (1 - FLATTENING)
    p = math.hypot(x, y)
    if p == 0:
        return None
    lon = math.atan2(y, x)
    theta = math.atan2(z * a, p * b)
    lat = math.atan2(z + e2 * b * math.sin(theta) ** 3, p - e2 * a * math.cos(theta) ** 3)
    n = a / math.sqrt(1 - e2 * math.sin(lat) ** 2)
    alt = p / math.cos(lat) - n
    if not math.isfinite(alt) or alt < 80:
        return None
    return {"lat": math.degrees(lat), "lon": math.degrees(lon), "altKm": alt, "eci": eci, "ecef": (x, y, z)}


def look_angles(lat_deg: float, lon_deg: float, ecef: tuple[float, float, float]) -> Look | None:
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    n = EARTH_RADIUS_KM / math.sqrt(1 - _E2 * math.sin(lat) ** 2)
    ox = n * math.cos(lat) * math.cos(lon)
    oy = n * math.cos(lat) * math.sin(lon)
    oz = n * (1 - _E2) * math.sin(lat)
    dx, dy, dz = ecef[0] - ox, ecef[1] - oy, ecef[2] - oz
    sl, cl = math.sin(lat), math.cos(lat)
    so, co = math.sin(lon), math.cos(lon)
    south = sl * co * dx + sl * so * dy - cl * dz
    east = -so * dx + co * dy
    up = cl * co * dx + cl * so * dy + sl * dz
    rng = math.sqrt(dx * dx + dy * dy + dz * dz)
    if not rng > 0:
        return None
    el = math.degrees(math.asin(max(-1.0, min(1.0, up / rng))))
    az = math.degrees(math.atan2(east, -south)) % 360
    if not math.isfinite(el) or not math.isfinite(az):
        return None
    return Look(az, el)


def _sample(sat: Satrec, lat: float, lon: float, when: datetime) -> dict | None:
    where = geodetic(sat, when)
    if where is None:
        return None
    look = look_angles(lat, lon, where["ecef"])
    if look is None:
        return None
    lit = sunlit(where["eci"], _sun_eci(when))
    sun_alt = skypos.sun_altitude_deg(when, lat, lon)
    return {"t": when, "el": look.el, "az": look.az, "sunlit": lit, "sunAlt": sun_alt,
            "lat": where["lat"], "lon": where["lon"]}


def _lerp_angle(a: float, b: float, t: float) -> float:
    delta = ((b - a + 540) % 360) - 180
    return (a + delta * t + 360) % 360


def _cross(a: dict, b: dict) -> tuple[datetime, float]:
    span = b["el"] - a["el"]
    t = 0 if span == 0 else (0 - a["el"]) / span
    t = min(1, max(0, t))
    start = a["t"] + (b["t"] - a["t"]) * t
    return start, _lerp_angle(a["az"], b["az"], t)


def passes_from(craft: str, samples: list[dict]) -> list[Pass]:
    found = []
    current = None
    for i, sample in enumerate(samples):
        prev = samples[i - 1] if i else None
        if sample["el"] >= 0:
            if current is None:
                rise_az, start = sample["az"], sample["t"]
                if prev is not None and prev["el"] < 0:
                    start, rise_az = _cross(prev, sample)
                current = {"start": start, "max": sample["el"], "rise": rise_az, "set": sample["az"],
                           "end": sample["t"], "visible": _visible(sample)}
            else:
                if sample["el"] > current["max"]:
                    current["max"] = sample["el"]
                current["set"] = sample["az"]
                current["end"] = sample["t"]
                if _visible(sample):
                    current["visible"] = True
        elif current is not None:
            if prev is not None and prev["el"] >= 0:
                end, set_az = _cross(prev, sample)
                current["set"] = set_az
                current["end"] = end
            _keep(found, craft, current)
            current = None
    if current is not None:
        _keep(found, craft, current)
    return found


def _visible(sample: dict) -> bool:
    return (sample["el"] >= MIN_EL and sample["sunlit"] and sample["sunAlt"] is not None
            and sample["sunAlt"] < NIGHT_SUN)


def _keep(found: list[Pass], craft: str, current: dict) -> None:
    if current["max"] < MIN_EL:
        return
    found.append(Pass(craft, current["start"], current["end"], current["max"],
                      compass_key(current["rise"]), compass_key(current["set"]), bool(current["visible"])))


def next_arc(samples: list[dict], now: datetime) -> dict | None:
    runs = []
    run = []
    for sample in samples:
        if sample and sample["el"] >= 0:
            run.append(sample)
        elif run:
            runs.append(run)
            run = []
    if run:
        runs.append(run)
    chosen = next((item for item in runs if item[-1]["t"] >= now), None)
    if not chosen:
        return None
    step = max(1, round(len(chosen) / 24))
    points = chosen[::step]
    if points[-1]["t"] != chosen[-1]["t"]:
        points.append(chosen[-1])
    return {"start": chosen[0]["t"], "end": chosen[-1]["t"],
            "maxEl": max(item["el"] for item in chosen),
            "points": [(item["az"], item["el"]) for item in points]}


def predict_passes(sat: Satrec, lat: float, lon: float, start: datetime, key: str = "iss") -> list[Pass]:
    """Passes of at least 10° in the 48 hours from ``start``."""
    samples = _samples(sat, lat, lon, start, WINDOW_MS, STEP_MS)
    return passes_from(key, samples)


def _samples(sat: Satrec, lat: float, lon: float, start: datetime, window_ms: int, step_ms: int) -> list[dict]:
    samples = []
    count = int(window_ms / step_ms)
    for i in range(count + 1):
        when = start + timedelta(milliseconds=i * step_ms)
        sample = _sample(sat, lat, lon, when)
        if sample:
            samples.append(sample)
    return samples


def track(sat: Satrec, when: datetime) -> list[list[tuple[float, float]]]:
    points = []
    for minute in range(-TRACK_MIN, TRACK_MIN + 1):
        where = geodetic(sat, when + timedelta(minutes=minute))
        if where:
            points.append({"lon": where["lon"], "lat": where["lat"]})
    return [[(p["lon"], p["lat"]) for p in seg] for seg in split_antimeridian(points) if len(seg) > 1]


def from_feed(body: dict | None, lat: float, lon: float, now: datetime) -> Overhead:
    """Tracks, the current look angles and the passes for the three stations."""
    result = Overhead(attribution=(body or {}).get("attribution") or "")
    satellites = ((body or {}).get("data") or {}).get("satellites") or []
    all_passes: list[Pass] = []
    arc_samples: list[dict] = []
    for entry in satellites:
        key = entry.get("craft") or ""
        if key not in CRAFTS:
            continue
        sat = satrec_from_entry(entry)
        if sat is None:
            continue
        where = geodetic(sat, now)
        if where:
            result.now[key] = (where["lat"], where["lon"])
            look = look_angles(lat, lon, where["ecef"])
            if look:
                result.look[key] = look
        result.tracks[key] = track(sat, now)
        samples = _samples(sat, lat, lon, now, WINDOW_MS, STEP_MS)
        all_passes.extend(passes_from(key, samples))
        arc_samples.extend(samples)
    all_passes.sort(key=lambda item: item.start)
    result.passes = all_passes
    upcoming = next_arc(arc_samples, now) if arc_samples else None
    # The arc must belong to one craft. Recompute from the soonest pass's craft only.
    if all_passes:
        soon = next((item for item in all_passes if item.end >= now), all_passes[0])
        entry = next((row for row in satellites if row.get("craft") == soon.key), None)
        if entry:
            sat = satrec_from_entry(entry)
            if sat:
                samples = _samples(sat, lat, lon, now, WINDOW_MS, STEP_MS)
                chosen = next_arc(samples, now)
                result.arc = chosen["points"] if chosen else []
    return result


def land_rings() -> list[list[tuple[float, float]]]:
    """Coastline rings from the Natural Earth 1:110m outline, cached after the first read."""
    global _LAND
    if _LAND is not None:
        return _LAND
    path = os.path.join(_HERE, "world-110m.json")
    rings: list[list[tuple[float, float]]] = []
    try:
        with open(path, encoding="utf-8") as fh:
            collection = json.load(fh)
    except (OSError, ValueError):
        _LAND = []
        return _LAND
    for feature in collection.get("features") or []:
        geometry = (feature or {}).get("geometry") or {}
        kind = geometry.get("type")
        coords = geometry.get("coordinates") or []
        polygons = coords if kind == "MultiPolygon" else [coords] if kind == "Polygon" else []
        for polygon in polygons:
            for ring in polygon:
                if len(ring) > 1:
                    rings.append([(point[0], point[1]) for point in ring])
    _LAND = rings
    return _LAND
