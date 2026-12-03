"""Animations for the Sky Calendar's events, on the days they happen.

* Meteor showers: for a few days around each peak (``skyevents``), meteors streak across the
  window now and then, all from the shower's radiant, most often on the peak night. Busier
  showers send more (the Geminids' 150 an hour against the Ursids' 10), and a bright Moon
  washes many out, as it does in the real sky.
* Lunar eclipses: on the day, the Earth's shadow sweeps across the animated Moon over and
  over: right through it for a total eclipse (the Moon turning coppery red), across part of
  it for a partial one, and only the faint outer shadow for a penumbral one.
* Solar eclipses: on the day, a Sun appears in the window's top-left corner now and then and
  the Moon slides across it: covering it completely for a total eclipse (the corona showing),
  leaving a bright ring for an annular one, or clipping it for a partial one.

The day is the local calendar date; ``skyevents`` gives each event's date. Pure Python with
no GTK or cairo dependency, so it can be unit tested.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from datetime import date

from . import skyevents

# Meteor showers
SHOWER_DAYS = {0: 1.0, 1: 0.45, 2: 0.2}   # activity by days from the peak
PEAK_PER_MINUTE = 7.0                    # meteors a minute at the peak of a 150/hr shower, dark sky
MIN_PER_MINUTE = 0.6                     # however weak the shower, a few now and then
METEOR_MS = (550, 1100)                  # how long a meteor takes to burn up
METEOR_LENGTH = (0.12, 0.3)              # its path, as a share of the window's diagonal

# Eclipses
LUNAR_CYCLE_MS = 60000                   # the shadow sweeps across the Moon once a minute…
LUNAR_SWEEP_MS = 38000                   # …taking this long
UMBRA = 1.45                             # the Earth's shadow, in Moon radii
PENUMBRA = 2.3
LUNAR_PATH_Y = {"total": 0.0, "partial": 1.05, "penumbral": 1.75}   # how far off-centre it passes

SOLAR_CYCLE_MS = 75000                   # a solar eclipse shows once every 75 s…
SOLAR_SHOW_MS = 32000                    # …for this long
SOLAR_FADE_MS = 2500
SOLAR_PATH_Y = {"total": 0.0, "annular": 0.0, "partial": 0.62}
SOLAR_MOON_SIZE = {"total": 1.06, "annular": 0.9, "partial": 1.0}   # the Moon against the Sun


def eclipse_kind(e: skyevents.SkyEvent) -> str:
    """"total", "annular", "partial" or "penumbral", from the eclipse's key."""
    return e.key.split("_", 1)[1]


def shower_today(today: date):
    """The meteor shower active today, with its rate in meteors a minute, or None."""
    best = None
    for e in skyevents.meteor_showers(date.fromordinal(today.toordinal() - max(SHOWER_DAYS))):
        days = abs((e.date - today).days)
        if days not in SHOWER_DAYS:
            continue
        moonlight = 1 - 0.6 * e.moon_lit / 100
        rate = PEAK_PER_MINUTE * e.zhr / 150 * SHOWER_DAYS[days] * moonlight
        rate = max(MIN_PER_MINUTE, rate)
        if best is None or rate > best[1]:
            best = (e, rate)
    return best


def eclipse_today(today: date, kind: str):
    """Today's solar (``kind`` = skyevents.SOLAR_ECLIPSE) or lunar eclipse, or None."""
    for e in skyevents.ECLIPSES:
        if e.date == today and e.kind == kind:
            return e
    return None


@dataclass(frozen=True)
class Meteor:
    x: float           # the head, in window coordinates
    y: float
    angle: float       # direction of travel, radians (0 = right, clockwise in window coordinates)
    length: float      # the visible trail behind the head, px
    brightness: float  # 0–1


class MeteorStream:
    """A shower's meteors in a window, spawned at random at ``per_minute`` and radiating from
    a point above the window that depends on the shower."""

    def __init__(self, key: str, per_minute: float, rng: random.Random | None = None):
        self.key = key
        self.per_minute = per_minute
        self.rng = rng or random.Random()
        # The radiant: off the top of the window, its side fixed for each shower.
        seed = sum(ord(c) for c in key)
        self.radiant_u = 0.1 + (seed % 80) / 100          # across the top, as a share of the width
        self._meteors: list[tuple[float, float, float, float, float, float]] = []
        self._next = None

    def _spawn(self, now, width, height):
        rng = self.rng
        diag = math.hypot(width, height)
        rx, ry = self.radiant_u * width, -0.25 * height
        # Start somewhere in the upper two-thirds, heading straight away from the radiant.
        sx, sy = rng.uniform(0.05, 0.95) * width, rng.uniform(0.05, 0.65) * height
        angle = math.atan2(sy - ry, sx - rx)
        path = rng.uniform(*METEOR_LENGTH) * diag
        duration = rng.uniform(*METEOR_MS)
        self._meteors.append((now, duration, sx, sy, angle, path))

    def update(self, now: float, width: float, height: float):
        """Spawn the meteors due by ``now`` and forget the burnt-out ones."""
        if self._next is None:
            self._next = now + self.rng.expovariate(self.per_minute / 60000)
        while now >= self._next:
            self._spawn(self._next, width, height)
            self._next += self.rng.expovariate(self.per_minute / 60000)
        self._meteors = [m for m in self._meteors if now - m[0] < m[1]]

    def meteors(self, now: float) -> list[Meteor]:
        out = []
        for start, duration, sx, sy, angle, path in self._meteors:
            u = (now - start) / duration
            if not 0 <= u <= 1:
                continue
            travelled = path * (1 - (1 - u) ** 2)         # fast, slowing a little as it burns
            x, y = sx + math.cos(angle) * travelled, sy + math.sin(angle) * travelled
            brightness = math.sin(math.pi * min(1.0, u * 1.15)) ** 0.7
            out.append(Meteor(x, y, angle, min(travelled, 0.45 * path), brightness))
        return out


@dataclass(frozen=True)
class LunarShadow:
    """The Earth's shadow over the Moon: its centre relative to the Moon's, in Moon radii,
    and how dark the umbra is drawn (0 for a penumbral eclipse)."""
    dx: float
    dy: float
    umbra: float


def lunar_shadow(now_ms: float, kind: str) -> LunarShadow | None:
    """Where the shadow is ``now_ms`` into the animation, or None between sweeps."""
    t = now_ms % LUNAR_CYCLE_MS
    if t > LUNAR_SWEEP_MS:
        return None
    u = t / LUNAR_SWEEP_MS
    reach = PENUMBRA + 1.1
    dx = -reach + 2 * reach * u                       # from beyond the left limb to beyond the right
    return LunarShadow(dx, LUNAR_PATH_Y.get(kind, 0.0), 0.0 if kind == "penumbral" else 1.0)


@dataclass(frozen=True)
class SolarEclipse:
    """The Moon against the Sun: its centre relative to the Sun's, in Sun radii, its size in
    Sun radii, how much of the Sun it covers (0–1), and ``appear`` (0–1) for the fade."""
    dx: float
    dy: float
    moon: float
    covered: float
    appear: float


def _overlap(d, r1, r2):
    """Area of overlap of two circles, radii r1 and r2, centres d apart."""
    if d >= r1 + r2:
        return 0.0
    if d <= abs(r1 - r2):
        return math.pi * min(r1, r2) ** 2
    a = r1 * r1 * math.acos((d * d + r1 * r1 - r2 * r2) / (2 * d * r1))
    b = r2 * r2 * math.acos((d * d + r2 * r2 - r1 * r1) / (2 * d * r2))
    c = 0.5 * math.sqrt((-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2))
    return a + b - c


def solar_eclipse(now_ms: float, kind: str) -> SolarEclipse | None:
    """The eclipse ``now_ms`` into the animation, or None while the Sun is not shown."""
    t = now_ms % SOLAR_CYCLE_MS
    if t > SOLAR_SHOW_MS:
        return None
    appear = min(1.0, t / SOLAR_FADE_MS, (SOLAR_SHOW_MS - t) / SOLAR_FADE_MS)
    # The Moon crosses at a steady pace, lingering a little at mid-eclipse.
    u = t / SOLAR_SHOW_MS
    s = u + 0.06 * math.sin(2 * math.pi * u)
    moon = SOLAR_MOON_SIZE.get(kind, 1.0)
    reach = 1 + moon + 0.3
    dx = -reach + 2 * reach * s
    dy = SOLAR_PATH_Y.get(kind, 0.0)
    covered = _overlap(math.hypot(dx, dy), 1.0, moon) / math.pi
    return SolarEclipse(dx, dy, moon, min(1.0, covered), max(0.0, appear))
