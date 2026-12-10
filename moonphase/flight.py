"""Flight paths for the rocket's outings over the window.

Now and then the rocket in the animated moon (``moonart``) keeps going when its landing loop
takes it up and away from the moon, and comes back to the same point later, where the loop
carries on with its descent to the pad. There are two kinds of outing:

* ``Tour``: a random loop around the whole window.
* ``TowerTrip``: a catch tower rises in the window's bottom-right corner; the rocket is
  caught by its arms, lowered onto the launch table, and launches from it to fly home.
* ``MarsTrip``: Mars appears somewhere in the window; the rocket flies out, orbits it
  (passing behind it on the far side), lands on it, takes off again and flies home as
  Mars fades.

Flight legs are Catmull-Rom splines travelled at a steady speed with an ease in and out. The
nose follows the direction of travel, but its turn rate is limited, so it never spins round
however sharply a path bends. The plume brightens in turns and on landing burns.

Pure Python with no GTK or cairo dependency, so it can be unit tested.
"""

from __future__ import annotations

import math
import random

TAU = 2 * math.pi
from dataclasses import dataclass

# The rocket's tilt and plume at the start and end of the landing loop (moonart.landing_pose
# at t = 0 and 1), so an outing leaves and rejoins the loop without a jump.
LOOP_ANGLE = 0.62
LOOP_THRUST = 0.65

SPEED = 260.0             # px/s along a flight leg
MIN_MS, MAX_MS = 9000, 20000   # a tour's length
BLEND_MS = 700            # tilt/plume blend where a leg meets the loop or a hover
SAMPLES = 480             # arc-length table resolution
ANGLE_STEP_MS = 10        # tilt track resolution
MAX_TURN_RATE = 5.0       # rad/s the nose may turn: about 10° a frame at 30 fps

# The mix of outings
OUTING_SHARES = (("tour", 0.14), ("tower", 0.2), ("mars", 0.12),
                 ("mercury", 0.06), ("venus", 0.06), ("jupiter", 0.06), ("saturn", 0.06),
                 ("uranus", 0.06), ("neptune", 0.06), ("pluto", 0.06),
                 ("jwst", 0.03), ("voyager1", 0.03), ("voyager2", 0.03), ("new_horizons", 0.03))

# Mars trips
MARS_ORBITS = (1.0, 1.5)  # laps round Mars before landing: the orbit ends out at a side
MARS_ORBIT_POINTS = 12    # spline points per lap
MARS_RX, MARS_RY = 1.75, 0.62   # the orbit's half-axes, in planet radii
MARS_TILT = -0.26         # the orbit's tilt, radians
MARS_FADE_MS = 1400       # Mars fading in at the start and out at the end
ORBIT_SPEED = 130.0       # px/s round Mars: slower than cruising, so the orbit reads as one
MARS_SITE = math.radians(25)   # the landing site, this far round from the top of Mars
MARS_HOVER_SHIPS = 2.6    # hover this many ship heights above the landing site
MARS_DESCENT_MS = 2000
MARS_STAY_MS = 2600       # on the surface, engine off
MARS_LAUNCH_MS = 2200     # ignition then climbing straight off the surface

# Tower trips
HOVER_SHIPS = 3.2         # hover this many ship heights above the catch point
DESCENT_MS = 2200         # landing burn down between the open arms
CAUGHT_MS = 700           # held still once caught
LOWER_MS = 2400           # the carriage lowers the ship onto the launch table
ARMS_MS = 500             # arms closing or opening
RAISE_MS = 1900           # the empty arms ride the carriage up to the top of the tower
IGNITION_MS = 700         # engine lighting on the table before lift-off
LAUNCH_MS = 2300          # climbing straight up, clear of the tower
RISE_MS = 1600            # the tower rising into view, and sinking away again
# The tower's size in ship heights (moonart.draw_tower draws it to these): about twice the
# rocket's height, like a real catch tower.
TOWER_MAST_W = 0.6
TOWER_MAST_H = 3.4
TOWER_ARM_AT = 0.78       # where the arms wait to catch, as a share of the mast's height
TOWER_ARM_TOP = 0.4       # where they park at the top: this far below the mast's top
TOWER_CATCH_DX = 0.55     # the rocket hangs this far out from the mast
TOWER_ARM_LEN = 0.72      # the arms reach just past the far side of the rocket's body
TOWER_GRIP = 0.15         # the arms hold it this far above its origin (its upper body)
TOWER_TABLE = 0.5         # the launch table's top, above the ground
ROCKET_BASE = 0.42        # from the rocket's origin down to the bottom of its body and fins


@dataclass(frozen=True)
class Pose:
    x: float
    y: float
    angle: float          # radians, 0 = nose up, positive = clockwise (cairo's y-down rotation)
    thrust: float         # 0–1


@dataclass(frozen=True)
class PlanetState:
    """A planet during a trip: centre and radius in window coordinates, ``appear`` 0 (not
    there) to 1 (fully there), ``spin`` its rotation (radians) so its markings turn slowly,
    and which planet it is."""
    x: float
    y: float
    radius: float
    appear: float
    spin: float
    name: str = "mars"


MarsState = PlanetState


@dataclass(frozen=True)
class TowerState:
    """The catch tower during a trip: ``rise`` 0 (out of sight below the window) to 1
    (standing), ``arms`` 0 (open) to 1 (closed on the rocket), and ``arm_y`` the height in
    window coordinates the carriage has carried the arms to."""
    rise: float
    arms: float
    arm_y: float


def _catmull_rom(p0, p1, p2, p3, u):
    u2, u3 = u * u, u * u * u
    return tuple(0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3)
                 for a, b, c, d in zip(p0, p1, p2, p3))


def _smoothstep(u):
    u = max(0.0, min(1.0, u))
    return u * u * (3 - 2 * u)


def _lerp_angle(a, b, u):
    d = (b - a + math.pi) % (2 * math.pi) - math.pi
    return a + d * u


def _wrap(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


def waypoints(start, width, height, margin, rng: random.Random, count: int | None = None):
    """Random points for a loop around the window (kept ``margin`` px inside its edges).

    The points go round the window's centre in order, clockwise or anticlockwise, starting
    from ``start``'s side, at random distances out from the centre. Each leg turns by about
    360° / (count + 1), so the rocket sweeps round in curves and never doubles back, and the
    last leg carries on round to ``start`` instead of reversing to get home."""
    count = count or rng.randint(4, 6)
    cx, cy = width / 2, height / 2
    rx, ry = max(1.0, width / 2 - margin), max(1.0, height / 2 - margin)
    direction = rng.choice((-1, 1))
    theta0 = math.atan2((start[1] - cy) / ry, (start[0] - cx) / rx)
    step = 2 * math.pi / (count + 1)
    points = []
    for k in range(1, count + 1):
        theta = theta0 + direction * (k + rng.uniform(-0.25, 0.25)) * step
        reach = rng.uniform(0.45, 1.0)
        points.append((cx + rx * reach * math.cos(theta), cy + ry * reach * math.sin(theta)))
    return points


class _Spline:
    """A path through ``points``, starting and ending at rest, measured by arc length."""

    def __init__(self, points):
        self._ctrl = [points[0]] + list(points) + [points[-1]]
        self._segments = len(points) - 1
        self._table = [(0.0, points[0])]
        total, last = 0.0, points[0]
        for i in range(1, SAMPLES + 1):
            p = self._at_u(i / SAMPLES)
            total += math.dist(p, last)
            self._table.append((total, p))
            last = p
        self.length = total

    def _at_u(self, u):
        u = max(0.0, min(1.0, u)) * self._segments
        i = min(int(u), self._segments - 1)
        c = self._ctrl
        return _catmull_rom(c[i], c[i + 1], c[i + 2], c[i + 3], u - i)

    def at(self, s):
        """Point at arc length ``s``."""
        t = self._table
        lo, hi = 0, len(t) - 1
        while lo < hi - 1:
            mid = (lo + hi) // 2
            if t[mid][0] < s:
                lo = mid
            else:
                hi = mid
        (s0, p0), (s1, p1) = t[lo], t[hi]
        f = 0.0 if s1 <= s0 else (s - s0) / (s1 - s0)
        return p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f

    def arc_at(self, index):
        """Distance along the path at its ``index``-th point (the path passes its points in
        order, so this is exact even where it passes the same place twice)."""
        return self._table[round(index / self._segments * SAMPLES)][0]

    def heading(self, s, default):
        """Direction of travel at arc length ``s`` (0 = up, clockwise positive)."""
        ahead = self.at(min(self.length, s + 30))
        behind = self.at(max(0.0, s - 30))
        dx, dy = ahead[0] - behind[0], ahead[1] - behind[1]
        return math.atan2(dx, -dy) if (dx or dy) else default


@dataclass
class _Segment:
    duration: float
    pos: object           # e (ms into the segment) -> (x, y)
    angle: object         # e -> wanted tilt, before the turn-rate limit
    thrust: object        # (e, turn in rad per 100 ms) -> 0–1


def _leg(spline: _Spline, duration, from_angle, to_angle, s_at=None):
    """A segment flying along ``spline``, easing in and out, with the nose blending from
    ``from_angle`` to the direction of travel and, at the end, to ``to_angle``. ``s_at``
    maps time to distance along the spline (an even ease in and out when not given)."""
    if s_at is None:
        def s_at(e):
            return _smoothstep(e / duration) * spline.length

    def angle(e):
        heading = spline.heading(s_at(e), from_angle)
        a = _lerp_angle(from_angle, heading, _smoothstep(e / BLEND_MS))
        return _lerp_angle(a, to_angle, 1 - _smoothstep((duration - e) / BLEND_MS))

    def thrust(e, turn):
        blend = min(_smoothstep(e / BLEND_MS), _smoothstep((duration - e) / BLEND_MS))
        return LOOP_THRUST + (min(1.0, 0.55 + 1.5 * turn) - LOOP_THRUST) * blend

    return _Segment(duration, lambda e: spline.at(s_at(e)), angle, thrust)


class _Trip:
    """An outing made of segments back to back, from ``start`` back to ``start``, with one
    tilt track for the whole trip limited to MAX_TURN_RATE."""

    #: the last part of the trip, as a share of its duration, bends towards a moved landing point
    BEND_FROM = 0.7

    def __init__(self, start, segments: list[_Segment]):
        self.start = start
        self._segments = segments
        self._starts = []
        t = 0.0
        for seg in segments:
            self._starts.append(t)
            t += seg.duration
        self.duration_ms = t
        self._angles = self._angle_track()

    def _locate(self, e):
        e = max(0.0, min(self.duration_ms, e))
        for i in range(len(self._segments) - 1, -1, -1):
            if e >= self._starts[i]:
                return self._segments[i], e - self._starts[i]
        return self._segments[0], e

    def _angle_track(self):
        """The nose's tilt every ANGLE_STEP_MS. A forward pass limits the turn rate from the
        start; a backward pass from the end keeps that limit while making sure the trip
        finishes on the landing loop's own tilt."""
        d = self.duration_ms
        n = max(1, math.ceil(d / ANGLE_STEP_MS))
        self._step = d / n                      # evenly spaced, so the last sample is the end
        raw = []
        for i in range(n + 1):
            seg, e = self._locate(i * self._step)
            raw.append(seg.angle(e))
        limit = MAX_TURN_RATE * self._step / 1000

        def step(frm, to):
            return frm + max(-limit, min(limit, _wrap(to - frm)))

        fwd = [LOOP_ANGLE]
        for a in raw[1:]:
            fwd.append(step(fwd[-1], a))
        out = [0.0] * (n + 1)
        out[n] = LOOP_ANGLE
        for i in range(n - 1, -1, -1):
            out[i] = step(out[i + 1], fwd[i])
        return out

    def done(self, elapsed_ms) -> bool:
        return elapsed_ms >= self.duration_ms

    def tower(self, elapsed_ms) -> TowerState | None:
        return None

    def planet(self, elapsed_ms) -> PlanetState | None:
        return None

    def mars(self, elapsed_ms) -> PlanetState | None:
        return self.planet(elapsed_ms)

    def behind(self, elapsed_ms) -> bool:
        """Whether the rocket is on the far side of something and drawn behind it."""
        return False

    def pose(self, elapsed_ms, live_end=None) -> Pose:
        """Where the rocket is ``elapsed_ms`` into the trip. ``live_end`` is where the loop now
        expects it back (the moon may have scrolled or bobbed since the trip began); the last
        part of the flight bends towards it so the hand-back is exact."""
        d = self.duration_ms
        e = max(0.0, min(d, elapsed_ms))
        seg, local = self._locate(e)
        x, y = seg.pos(local)
        f = e / self._step
        i = min(int(f), len(self._angles) - 2)
        angle = _wrap(_lerp_angle(self._angles[i], self._angles[i + 1], f - i))   # -π..π: orbits add whole turns
        j = min(len(self._angles) - 1, i + max(1, round(100 / self._step)))
        turn = abs(_wrap(self._angles[j] - self._angles[i]))
        thrust = seg.thrust(local, turn)
        bend_from = max(self.BEND_FROM * d, self._starts[-1])   # only on the flight home
        if live_end is not None and e > bend_from:
            k = _smoothstep((e - bend_from) / (d - bend_from))
            x += (live_end[0] - self.start[0]) * k
            y += (live_end[1] - self.start[1]) * k
        return Pose(x, y, angle, thrust)


class Tour(_Trip):
    """One flight from ``start`` in a random loop around the window and back to ``start``."""

    def __init__(self, start, width, height, margin, rng: random.Random | None = None):
        rng = rng or random.Random()
        spline = _Spline([start] + waypoints(start, width, height, margin, rng) + [start])
        self.length = spline.length
        duration = max(MIN_MS, min(MAX_MS, spline.length / SPEED * 1000))
        super().__init__(start, [_leg(spline, duration, LOOP_ANGLE, LOOP_ANGLE)])


@dataclass(frozen=True)
class Tower:
    """Where the catch tower stands, in window coordinates: ``catch`` is the point the rocket
    is caught at (its origin, as moonart draws it), ``mast_x`` the left edge of the mast,
    ``base_y`` the ground line and ``ship_h`` the rocket's height it is sized for."""
    catch: tuple[float, float]
    mast_x: float
    base_y: float
    ship_h: float

    @property
    def catch_arm_y(self) -> float:
        """The arms' height when they catch."""
        return self.base_y - TOWER_MAST_H * self.ship_h * TOWER_ARM_AT

    @property
    def top_arm_y(self) -> float:
        """The arms' height when parked at the top of the tower."""
        return self.base_y - (TOWER_MAST_H - TOWER_ARM_TOP) * self.ship_h

    @property
    def on_table(self) -> tuple[float, float]:
        """The rocket's origin when it stands on the launch table."""
        return self.catch[0], self.base_y - (TOWER_TABLE + ROCKET_BASE) * self.ship_h


def tower_for(width, height, ship_h) -> Tower:
    """The tower's place in the bottom-right corner of a ``width`` x ``height`` window.
    Proportions are in ship heights and match moonart.draw_tower."""
    mast_x = width - 28 - TOWER_MAST_W * ship_h
    base_y = height - 8
    arm_y = base_y - TOWER_MAST_H * ship_h * TOWER_ARM_AT
    return Tower((mast_x - TOWER_CATCH_DX * ship_h, arm_y + TOWER_GRIP * ship_h), mast_x, base_y, ship_h)


class TowerTrip(_Trip):
    """Out to the catch tower and home again. The arms catch the rocket and the carriage
    lowers it onto the launch table; the arms let go and ride up to the top of the tower;
    then the rocket launches from the table and flies back to the moon."""

    BEND_FROM = 0.85

    def __init__(self, start, width, height, tower: Tower, rng: random.Random | None = None):
        rng = rng or random.Random()
        self.tower_spot = tower
        h = tower.ship_h
        cx, cy = tower.catch
        table_y = tower.on_table[1]
        hover = (cx, cy - HOVER_SHIPS * h)
        # Lift-off ends clear above the tower's top and its parked arms.
        clear = (cx, tower.base_y - (TOWER_MAST_H + 1.9) * h)

        def via():
            """A random point mid-window so the legs curve rather than run straight."""
            return (rng.uniform(0.3, 0.7) * width, rng.uniform(0.2, 0.6) * height)

        out = _Spline([start, via(), hover])
        back = _Spline([clear, via(), start])
        out_ms = max(3500, min(9000, out.length / SPEED * 1000))
        back_ms = max(3500, min(9000, back.length / SPEED * 1000))
        upright = lambda e: 0.0  # noqa: E731
        engine_off = lambda e, _t: 0.0  # noqa: E731

        def descend(e):
            return cx, hover[1] + (cy - hover[1]) * _smoothstep(e / DESCENT_MS)

        def lower(e):
            return cx, cy + (table_y - cy) * _smoothstep(e / LOWER_MS)

        def launch(e):
            k = _smoothstep((e - IGNITION_MS) / (LAUNCH_MS - IGNITION_MS))
            return cx, table_y + (clear[1] - table_y) * k

        segments = [
            _leg(out, out_ms, LOOP_ANGLE, 0.0),
            _Segment(DESCENT_MS, descend, upright, lambda e, _t: 1.0 - 0.25 * _smoothstep(e / DESCENT_MS)),
            _Segment(CAUGHT_MS, lambda e: (cx, cy), upright, engine_off),
            _Segment(LOWER_MS, lower, upright, engine_off),
            # Set down: the arms open, then ride the carriage up to the top.
            _Segment(ARMS_MS + RAISE_MS, lambda e: (cx, table_y), upright, engine_off),
            _Segment(LAUNCH_MS, launch, upright, lambda e, _t: _smoothstep(e / IGNITION_MS)),
            _leg(back, back_ms, 0.0, LOOP_ANGLE),
        ]
        super().__init__(start, segments)
        s = self._starts
        self._catch_at = s[2]                     # the rocket reaches the arms
        self._lower_at = s[3]                     # the carriage starts down
        self._set_down_at = s[4]                  # on the table: the arms open
        self._raise_at = s[4] + ARMS_MS           # the empty arms go up
        self._launch_at = s[5]                    # the engine lights
        self._sink_at = s[6] + 1200               # the tower sinks once the rocket is clear

    def tower(self, elapsed_ms) -> TowerState:
        e = elapsed_ms
        t = self.tower_spot
        rise = min(_smoothstep(e / RISE_MS), 1 - _smoothstep((e - self._sink_at) / RISE_MS))
        closing = _smoothstep((e - (self._catch_at - 0.6 * ARMS_MS)) / ARMS_MS)
        opening = _smoothstep((e - self._set_down_at) / ARMS_MS)
        arms = max(0.0, closing - opening)
        # The carriage: at catch height, down with the rocket, then up to the top.
        lowered = t.catch_arm_y + (t.on_table[1] - t.catch[1]) * _smoothstep((e - self._lower_at) / LOWER_MS)
        if e < self._raise_at:
            arm_y = lowered
        else:
            arm_y = lowered + (t.top_arm_y - lowered) * _smoothstep((e - self._raise_at) / RAISE_MS)
        return TowerState(rise, arms, arm_y)


#: Planet flybys: size relative to Mars, and the orbit's long half-axis in planet radii (wide
#: enough to clear rings). Only Mars is landed on.
PLANETS = {
    "mercury": (0.6, 1.75), "venus": (0.85, 1.75), "mars": (1.0, MARS_RX), "jupiter": (1.35, 1.6),
    "saturn": (0.95, 2.6), "uranus": (0.9, 2.0), "neptune": (0.9, 1.75), "pluto": (0.5, 1.75),
    # Deep-space probes, visited the same way
    "jwst": (0.85, 1.75), "voyager1": (0.8, 1.75), "voyager2": (0.8, 1.75), "new_horizons": (0.7, 1.75),
}
PROBES = ("jwst", "voyager1", "voyager2", "new_horizons")


def planet_radius(name, width, height, ship_h):
    base = max(1.6 * ship_h, min(2.4 * ship_h, 0.09 * min(width, height)))
    return base * PLANETS[name][0]


def _orbit_axes(name, radius, ship_h):
    """The orbit's half-axes: at least far enough out that the rocket clears the planet."""
    rx = max(PLANETS[name][1] * radius, radius + 1.3 * ship_h)
    return rx, rx * MARS_RY / MARS_RX


def planet_spot(start, width, height, ship_h, rng: random.Random, name="mars"):
    """A centre and radius for a planet: a random spot whose whole orbit (and, for Mars, the
    approach to its landing site) fits in the window, as far from ``start`` (the moon) as can
    be found."""
    radius = planet_radius(name, width, height, ship_h)
    rx, ry = _orbit_axes(name, radius, ship_h)
    # The tilted orbit's reach, plus room for the rocket itself.
    reach_x = rx + 1.2 * ship_h
    reach_y = abs(math.sin(MARS_TILT)) * rx + ry + 1.2 * ship_h
    # Above Mars there must also be room for the hover over the landing site.
    above = radius + (ROCKET_BASE + MARS_HOVER_SHIPS + 1.2) * ship_h if name == "mars" else reach_y
    lo_x, hi_x = reach_x, max(reach_x, width - reach_x)
    lo_y, hi_y = max(reach_y, above), max(reach_y, above, height - reach_y)
    want = 0.35 * math.hypot(width, height)
    best = None
    for _ in range(40):
        c = (rng.uniform(lo_x, hi_x), rng.uniform(lo_y, hi_y))
        if math.dist(c, start) >= want:
            return c, radius
        if best is None or math.dist(c, start) > math.dist(best, start):
            best = c
    return best, radius


def mars_spot(start, width, height, ship_h, rng: random.Random):
    return planet_spot(start, width, height, ship_h, rng, "mars")


class PlanetTrip(_Trip):
    """Out to a planet, an orbit round it (passing behind it on the far side) and home.

    The flight out, the orbit and the flight home are one smooth path, slowing to
    ORBIT_SPEED round the planet, so the rocket never stops to change course. The planet
    fades in as the rocket sets off and away once it has left orbit."""

    def __init__(self, name, start, width, height, ship_h, rng: random.Random | None = None,
                 spot: tuple[tuple[float, float], float] | None = None):
        rng = rng or random.Random()
        self.name = name
        (mx, my), r = spot or planet_spot(start, width, height, ship_h, rng, name)
        self.centre, self.radius, self.ship_h = (mx, my), r, ship_h
        self._rx, self._ry = _orbit_axes(name, r, ship_h)
        self._dir = rng.choice((-1, 1))
        self._spin0 = rng.uniform(0, TAU)
        # Join the orbit on the side facing home, so the leg in is short and curves on, then
        # go round until the orbit is out at a side (where it is clear of the disc).
        theta0 = math.atan2((start[1] - my) / self._ry, (start[0] - mx) / self._rx)
        lo, hi = (round(laps * MARS_ORBIT_POINTS) for laps in MARS_ORBITS)
        steps = min(range(lo, hi + 1), key=lambda k: abs(math.sin(theta0 + self._dir * TAU * k / MARS_ORBIT_POINTS)))
        self._orbit = [self._on_orbit(theta0 + self._dir * TAU * k / MARS_ORBIT_POINTS)
                       for k in range(steps + 1)]
        self._via_out = ((start[0] + self._orbit[0][0]) / 2 + rng.uniform(-0.1, 0.1) * width,
                         (start[1] + self._orbit[0][1]) / 2 + rng.uniform(-0.1, 0.1) * height)
        self._build(start, width, height, rng)

    def _build(self, start, width, height, rng):
        end = self._orbit[-1]
        via_back = ((start[0] + end[0]) / 2 + rng.uniform(-0.1, 0.1) * width,
                    (start[1] + end[1]) / 2 + rng.uniform(-0.1, 0.1) * height)
        path = _Spline([start, self._via_out] + self._orbit + [via_back, start])
        self.length = path.length
        s_in, s_out = path.arc_at(2), path.arc_at(2 + len(self._orbit) - 1)
        times, total = self._timetable(path.length, s_in, s_out)
        super().__init__(start, [_leg(path, total, LOOP_ANGLE, LOOP_ANGLE, self._s_at(times))])
        self._orbit_from = self._time_at(times, s_in)
        self._orbit_to = self._time_at(times, s_out)
        self._gone_from = self._orbit_to + 1200
        # Only the flight home may bend towards a moved moon, never the orbit.
        self.BEND_FROM = max(0.85, min(0.97, (self._orbit_to + 1500) / total))

    @staticmethod
    def _s_at(times):
        def s_at(e):
            """Distance along the path at time ``e`` (from the speed profile's timetable)."""
            lo, hi = 0, len(times) - 1
            while lo < hi - 1:
                mid = (lo + hi) // 2
                if times[mid][0] < e:
                    lo = mid
                else:
                    hi = mid
            (t0, a), (t1, b) = times[lo], times[hi]
            return a if t1 <= t0 else a + (b - a) * (e - t0) / (t1 - t0)
        return s_at

    @staticmethod
    def _timetable(length, s_in, s_out, step=4.0):
        """(time, distance) pairs for a speed profile: cruising on the legs, ORBIT_SPEED
        round the planet with a smooth change either side, and a gentle start and finish."""
        blend, ramp = 140.0, 160.0
        out, t, s = [(0.0, 0.0)], 0.0, 0.0
        while s < length:
            into = _smoothstep((s - (s_in - blend)) / blend)
            leaving = _smoothstep((s - s_out) / blend)
            v = SPEED + (ORBIT_SPEED - SPEED) * (into - leaving)
            v *= max(0.12, min(_smoothstep(s / ramp), _smoothstep((length - s) / ramp)))
            ds = min(step, length - s)
            t += ds / v * 1000
            s += ds
            out.append((t, s))
        return out, t

    @staticmethod
    def _time_at(times, s_target):
        return min(times, key=lambda ts: abs(ts[1] - s_target))[0]

    def _on_orbit(self, theta):
        x, y = self._rx * math.cos(theta), self._ry * math.sin(theta)
        c, s = math.cos(MARS_TILT), math.sin(MARS_TILT)
        return self.centre[0] + x * c - y * s, self.centre[1] + x * s + y * c

    def planet(self, elapsed_ms) -> PlanetState:
        e = elapsed_ms
        appear = min(_smoothstep(e / MARS_FADE_MS), 1 - _smoothstep((e - self._gone_from) / MARS_FADE_MS))
        return PlanetState(self.centre[0], self.centre[1], self.radius, max(0.0, appear),
                           self._spin0 + e / 9000, self.name)

    def behind(self, elapsed_ms) -> bool:
        """On the far half of the orbit (the upper half of the tilted ellipse, seen from
        slightly above), the rocket passes behind the planet."""
        if not (self._orbit_from - 300 <= elapsed_ms <= self._orbit_to + 300):
            return False
        p = self.pose(elapsed_ms)
        dx, dy = p.x - self.centre[0], p.y - self.centre[1]
        c, s = math.cos(-MARS_TILT), math.sin(-MARS_TILT)
        return dx * s + dy * c < 0


class MarsTrip(PlanetTrip):
    """Out to Mars, an orbit round it, a landing, a take-off and home again.

    The orbit ends out at one side of Mars, clear of the planet, and the path curves up to a
    hover above a landing site near the top, on that side. The rocket stands on the site
    tilted to point straight out from the surface."""

    BEND_FROM = 0.85

    def __init__(self, start, width, height, ship_h, rng: random.Random | None = None,
                 spot: tuple[tuple[float, float], float] | None = None):
        super().__init__("mars", start, width, height, ship_h, rng, spot)

    def _build(self, start, width, height, rng):
        (mx, my), r, h = self.centre, self.radius, self.ship_h
        self._spin0 = 0.0
        # The landing site, on the side the orbit ends on.
        side = 1 if self._orbit[-1][0] >= mx else -1
        self.tilt = side * MARS_SITE
        ux, uy = math.sin(self.tilt), -math.cos(self.tilt)       # straight out from the surface
        stand = r + ROCKET_BASE * h                              # origin to centre when standing
        self.landing = (mx + ux * stand, my + uy * stand)
        hover = (mx + ux * (stand + MARS_HOVER_SHIPS * h), my + uy * (stand + MARS_HOVER_SHIPS * h))
        clear = (mx + ux * (stand + 2.4 * h), my + uy * (stand + 2.4 * h))
        via_back = ((start[0] + clear[0]) / 2 + rng.uniform(-0.1, 0.1) * width,
                    (start[1] + clear[1]) / 2 + rng.uniform(-0.1, 0.1) * height)

        out = _Spline([start, self._via_out] + self._orbit + [hover])
        self.length = out.length
        s_in = out.arc_at(2)                          # start, via_out, then the orbit
        s_out = out.arc_at(2 + len(self._orbit) - 1)
        times, out_ms = self._timetable(out.length, s_in, s_out)

        back = _Spline([clear, via_back, start])
        back_ms = max(3500, min(9000, back.length / SPEED * 1000))
        tilt = self.tilt
        held = lambda e: tilt  # noqa: E731

        def descend(e):
            k = _smoothstep(e / MARS_DESCENT_MS)
            return hover[0] + (self.landing[0] - hover[0]) * k, hover[1] + (self.landing[1] - hover[1]) * k

        def launch(e):
            k = _smoothstep((e - IGNITION_MS) / (MARS_LAUNCH_MS - IGNITION_MS))
            return self.landing[0] + (clear[0] - self.landing[0]) * k, self.landing[1] + (clear[1] - self.landing[1]) * k

        _Trip.__init__(self, start, [
            _leg(out, out_ms, LOOP_ANGLE, tilt, self._s_at(times)),
            _Segment(MARS_DESCENT_MS, descend, held, lambda e, _t: 1.0 - 0.25 * _smoothstep(e / MARS_DESCENT_MS)),
            _Segment(MARS_STAY_MS, lambda e: self.landing, held, lambda e, _t: 0.0),
            _Segment(MARS_LAUNCH_MS, launch, held, lambda e, _t: _smoothstep(e / IGNITION_MS)),
            _leg(back, back_ms, tilt, LOOP_ANGLE),
        ])
        self._orbit_from = self._time_at(times, s_in)
        self._orbit_to = self._time_at(times, s_out)
        st = self._starts
        self._descend_at, self._land_at, self._launch_at, self._depart_at = st[1], st[2], st[3], st[4]
        self._gone_from = self._depart_at + 1200


# ── Near-Earth spacecraft passes ─────────────────────────────────────────────
# Now and then, whatever the rocket is doing, a spacecraft from low Earth orbit drifts across
# the window along a gentle arc: the ISS, Tiangong, Hubble, or a "train" of Starlink or
# Amazon Kuiper satellites strung out one behind another, as they are just after launch.

PASS_SHARES = (("iss", 0.3), ("tiangong", 0.2), ("hubble", 0.2), ("starlink", 0.15), ("kuiper", 0.15))
#: Each craft's drawing scale in ship heights (each satellite in a train comes out about as
#: big as Hubble), and its speed across the window in px/s
CRAFT_SIZE = {"iss": 1.15, "tiangong": 1.0, "hubble": 0.75, "starlink": 3.1, "kuiper": 2.5}
CRAFT_SPEED = {"iss": 70.0, "tiangong": 75.0, "hubble": 80.0, "starlink": 90.0, "kuiper": 85.0}
TRAINS = {"starlink": (8, 14), "kuiper": (6, 10)}    # how many in a train, after launch
TRAIN_GAP = {"starlink": 1.9, "kuiper": 1.5}         # from one to the next, in ship heights


@dataclass(frozen=True)
class CraftPose:
    x: float
    y: float
    angle: float          # radians, 0 = the drawing's up (its direction of travel), clockwise
    glint: float          # 0–1, a flash of sunlight off the craft


class CraftPass:
    """One spacecraft (or a Starlink train) crossing the window from one side to the other."""

    def __init__(self, name, width, height, ship_h, rng: random.Random | None = None):
        rng = rng or random.Random()
        self.name = name
        self.size = CRAFT_SIZE[name] * ship_h
        reach = 1.5 * self.size
        side = rng.choice((-1, 1))
        y0 = rng.uniform(0.1, 0.9) * height
        y1 = max(0.1 * height, min(0.9 * height, y0 + rng.uniform(-0.4, 0.4) * height))
        x0, x1 = (-reach, width + reach) if side > 0 else (width + reach, -reach)
        self._p0, self._p2 = (x0, y0), (x1, y1)
        self._p1 = ((x0 + x1) / 2, (y0 + y1) / 2 + rng.uniform(-0.15, 0.15) * height)
        length = math.dist(self._p0, self._p1) + math.dist(self._p1, self._p2)
        self._cross_ms = length / CRAFT_SPEED[name] * 1000
        self.count = rng.randint(*TRAINS[name]) if name in TRAINS else 1
        self._gap_ms = TRAIN_GAP.get(name, 0) * ship_h / CRAFT_SPEED[name] * 1000
        self.duration_ms = self._cross_ms + (self.count - 1) * self._gap_ms
        self._attitude = rng.uniform(-0.5, 0.5) if name == "hubble" else 0.0
        self._glint_at = rng.uniform(0.3, 0.7)     # where along the path the sun catches it

    def done(self, elapsed_ms) -> bool:
        return elapsed_ms >= self.duration_ms

    def _at(self, u):
        (ax, ay), (bx, by), (cx, cy) = self._p0, self._p1, self._p2
        v = 1 - u
        x = v * v * ax + 2 * v * u * bx + u * u * cx
        y = v * v * ay + 2 * v * u * by + u * u * cy
        dx = 2 * v * (bx - ax) + 2 * u * (cx - bx)
        dy = 2 * v * (by - ay) + 2 * u * (cy - by)
        return x, y, math.atan2(dx, -dy)

    def crafts(self, elapsed_ms) -> list[CraftPose]:
        out = []
        for k in range(self.count):
            u = (elapsed_ms - k * self._gap_ms) / self._cross_ms
            if not 0 <= u <= 1:
                continue
            x, y, heading = self._at(u)
            glint = max(0.0, 1 - abs(u - self._glint_at) / 0.04) if self.name not in TRAINS \
                else max(0.0, 1 - abs(u - self._glint_at - 0.02 * (k % 5)) / 0.02)
            out.append(CraftPose(x, y, heading + self._attitude + elapsed_ms / 60000 * (self.name == "hubble"),
                                 glint))
        return out


class Schedule:
    """When the next outing may start, in ms of time spent with the rocket at home."""

    def __init__(self, rng: random.Random | None = None, first_ms: float = 12000,
                 gap_ms: tuple[float, float] = (45000, 90000), shares=None):
        self.rng = rng or random.Random()
        self.shares = shares or OUTING_SHARES
        self.gap_ms = gap_ms
        self.due_at = first_ms

    def due(self, home_ms: float) -> bool:
        return home_ms >= self.due_at

    def flown(self, home_ms: float):
        self.due_at = home_ms + self.rng.uniform(*self.gap_ms)

    def next_kind(self, planets: bool = True) -> str:
        """The next outing ("tour", "tower" or a planet), picked at random by its share.
        With ``planets`` off, a planet or probe pick becomes a tour or a tower trip, in
        their usual mix (as the web dashboard's Planets flyby switch does)."""
        r = self.rng.random()
        kind = self.shares[-1][0]
        for k, share in self.shares:
            if r < share:
                kind = k
                break
            r -= share
        if not planets and kind in PLANETS:
            kind = "tour" if self.rng.random() < 0.4 else "tower"
        return kind
