"""The animated moon, ported from the MoonPhase web dashboard (``drawAnimatedMoon`` in app.js).

A slowly turning moon with maria and craters, the phase shadow, a pulsing halo, drifting
stars, and a moon base where a rocket lands and takes off again every 14 seconds.

Pure pycairo with no GTK dependency, so frames can be rendered in tests.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import cairo

TAU = 2 * math.pi

# Rocket landing loop length (ms) and a moment in it when the rocket stands on the pad,
# used for the still frame when animations are turned off.
LANDING_LOOP_MS = 14000
STILL_FRAME_MS = 0.7 * LANDING_LOOP_MS


def mulberry32(seed: int):
    """The web dashboard's seeded PRNG, so both apps draw the same craters and stars."""
    a = seed & 0xFFFFFFFF

    def rand() -> float:
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((a ^ (a >> 15)) * (1 | a)) & 0xFFFFFFFF
        t = ((t + (((t ^ (t >> 7)) * (61 | t)) & 0xFFFFFFFF)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    return rand


@dataclass(frozen=True)
class Crater:
    lon: float
    lat: float
    r: float
    shade: float


@dataclass(frozen=True)
class Mare:
    lon: float
    lat: float
    r: float


@dataclass(frozen=True)
class Star:
    x: float
    y: float
    s: float
    p: float
    v: float


def _features():
    rand = mulberry32(0x5EED)
    craters = [Crater(rand() * TAU, (rand() - 0.5) * math.pi * 0.82, 0.018 + rand() * 0.055,
                      0.72 + rand() * 0.28) for _ in range(36)]
    maria = [Mare(rand() * TAU, (rand() - 0.5) * math.pi * 0.55, 0.12 + rand() * 0.16)
             for _ in range(5)]
    stars = [Star(rand(), rand(), 0.4 + rand() * 1.4, rand() * TAU, 0.6 + rand() * 1.8)
             for _ in range(42)]
    return craters, maria, stars


CRATERS, MARIA, STARS = _features()


# ── Small canvas-style helpers ───────────────────────────────────────────────

# Set by draw() for the frame being drawn: every colour then passes through _tone().
_NIGHT = False


def _tone(r, g, b):
    """Night mode: any colour becomes a dim red of the same brightness (Android's nightTone)."""
    if not _NIGHT:
        return r, g, b
    lum = min(1.0, max(0.0, (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255))
    return 255 * (0.15 + 0.65 * lum), 0, 0


def _rgba(cr, r, g, b, a=1.0):
    r, g, b = _tone(r, g, b)
    cr.set_source_rgba(r / 255, g / 255, b / 255, a)


def _hex(cr, colour: str, a: float = 1.0):
    h = colour.lstrip("#")
    _rgba(cr, int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def _stop(grad, offset, r, g, b, a=1.0):
    r, g, b = _tone(r, g, b)
    grad.add_color_stop_rgba(offset, r / 255, g / 255, b / 255, a)


def _hex_stop(grad, offset, colour: str):
    h = colour.lstrip("#")
    _stop(grad, offset, int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _circle(cr, x, y, r):
    cr.new_path()
    cr.arc(x, y, r, 0, TAU)


def _ellipse(cr, x, y, rx, ry, rotation=0.0, a0=0.0, a1=TAU, anticlockwise=False):
    """Canvas ``ellipse()``: adds to the current path, like ``arc()``."""
    cr.save()
    cr.translate(x, y)
    cr.rotate(rotation)
    cr.scale(max(rx, 1e-6), max(ry, 1e-6))
    (cr.arc_negative if anticlockwise else cr.arc)(0, 0, 1, a0, a1)
    cr.restore()


def _quad_to(cr, qx, qy, x, y):
    """Canvas ``quadraticCurveTo()`` as a cubic Bézier."""
    x0, y0 = cr.get_current_point()
    cr.curve_to(x0 + 2 / 3 * (qx - x0), y0 + 2 / 3 * (qy - y0),
                x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), x, y)


def _poly(cr, *points):
    cr.new_path()
    cr.move_to(*points[0])
    for p in points[1:]:
        cr.line_to(*p)
    cr.close_path()


# ── Cached layers ────────────────────────────────────────────────────────────
# The halo, the disc shading and the limb darkening are large gradient fills that only
# change with the widget size, phase or theme, so they are rendered once and reused.

_LAYERS: dict = {}


def _layer(cr, key, size, paint):
    """A ``size`` x ``size`` (user units) surface at the target's device scale, drawn
    by ``paint(ctx)`` on first use."""
    scale = abs(cr.user_to_device_distance(1, 0)[0]) or 1.0
    full_key = key + (round(size, 2), round(scale, 3), _NIGHT)
    surf = _LAYERS.get(full_key)
    if surf is None:
        if len(_LAYERS) > 32:
            _LAYERS.clear()
        px = max(1, math.ceil(size * scale))
        surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, px, px)
        surf.set_device_scale(scale, scale)
        paint(cairo.Context(surf))
        _LAYERS[full_key] = surf
    return surf


def _blit(cr, surf, x, y, size, alpha=1.0):
    cr.save()
    cr.rectangle(x, y, size, size)
    cr.clip()
    cr.set_source_surface(surf, x, y)
    if alpha >= 1:
        cr.paint()
    else:
        cr.paint_with_alpha(alpha)
    cr.restore()


def _halo_layer(cr, radius, glow):
    size = radius * 3.4

    def paint(c):
        m = size / 2
        halo = cairo.RadialGradient(m, m, radius * 0.7, m, m, radius * 1.7)
        _stop(halo, 0, glow[0] * 255, glow[1] * 255, glow[2] * 255, glow[3])
        _stop(halo, 1, 0, 0, 0, 0)
        c.arc(m, m, radius * 1.7, 0, TAU)
        c.set_source(halo)
        c.fill()
    return _layer(cr, ("halo", tuple(round(v, 4) for v in glow)), size, paint), size


def _disc_layer(cr, radius, phase):
    phase = round(phase, 3)
    size = radius * 2

    def paint(c):
        light_x = math.sin(phase * TAU) * radius * 0.42
        disc = cairo.RadialGradient(radius + light_x * 0.3, radius * 0.72, radius * 0.08,
                                    radius, radius, radius)
        _hex_stop(disc, 0, "#fffdf8")
        _hex_stop(disc, 0.5, "#e7dcc0")
        _hex_stop(disc, 1, "#b6a684")
        c.set_source(disc)
        c.paint()
    return _layer(cr, ("disc", phase), size, paint), size


def _limb_layer(cr, radius):
    size = radius * 2

    def paint(c):
        limb = cairo.RadialGradient(radius, radius, radius * 0.72, radius, radius, radius)
        _stop(limb, 0, 0, 0, 0, 0)
        _stop(limb, 1, 0, 0, 0, 0.38)
        c.set_source(limb)
        c.paint()
    return _layer(cr, ("limb",), size, paint), size


# ── Scene pieces ─────────────────────────────────────────────────────────────

def phase_shadow(cr, cx, cy, radius, phase):
    """Path of the unlit part of the disc. 0 = new, 0.25 = first quarter (right half lit),
    0.5 = full, 0.75 = last quarter (left half lit). Northern hemisphere view."""
    cos = math.cos(phase * TAU)
    rx = max(abs(cos) * radius, 0.5)
    cr.new_path()
    if phase <= 0.5:
        cr.arc_negative(cx, cy, radius, -math.pi / 2, math.pi / 2)
        _ellipse(cr, cx, cy, rx, radius, 0, math.pi / 2, -math.pi / 2, cos > 0)
    else:
        cr.arc(cx, cy, radius, -math.pi / 2, math.pi / 2)
        _ellipse(cr, cx, cy, rx, radius, 0, math.pi / 2, -math.pi / 2, -cos > 0)
    cr.close_path()


def _smoothstep(u):
    u = max(0.0, min(1.0, u))
    return u * u * (3 - 2 * u)


def landing_pose(t, pad_x, from_x, from_y, grounded_y, ship_h):
    """Rocket (x, y, tilt, thrust) at loop position ``t`` (0–1)."""
    keys = [
        (0, from_x, from_y, 0.62, 0.65),
        (0.18, from_x * 0.62 + pad_x * 0.38, from_y * 0.62 + (grounded_y - ship_h) * 0.38, 0.3, 0.8),
        (0.36, pad_x, grounded_y - ship_h * 0.95, 0.05, 1),
        (0.54, pad_x, grounded_y, 0, 0.9),
        (0.62, pad_x, grounded_y, 0, 0),
        (0.8, pad_x, grounded_y, 0, 0),
        (0.9, pad_x + ship_h * 0.15, grounded_y - ship_h * 1.15, -0.22, 1),
        (1, from_x, from_y, 0.62, 0.65),
    ]
    i = 0
    while i < len(keys) - 2 and t > keys[i + 1][0]:
        i += 1
    a, b = keys[i], keys[i + 1]
    u = _smoothstep((t - a[0]) / (b[0] - a[0]))
    return tuple(a[k] + (b[k] - a[k]) * u for k in range(1, 5))


def _moon_base(cr, x, y, scale, now, thrust_nearby):
    if scale < 6:
        return
    s = scale
    cr.save()
    cr.translate(x, y)
    cr.new_path()
    _ellipse(cr, 0, s * 0.02, s * 0.62, s * 0.2)
    _rgba(cr, 40, 36, 32, 0.28)
    cr.fill()
    # Landing pad, lit up while the rocket fires close by
    _ellipse(cr, 0, 0, s * 0.46, s * 0.16)
    _hex(cr, "#3e4450")
    cr.fill_preserve()
    cr.set_line_width(max(1, s * 0.035))
    if thrust_nearby > 0.4:
        _rgba(cr, 255, 214, 120, 0.95)
    else:
        _rgba(cr, 214, 222, 232, 0.8)
    cr.stroke()
    cr.move_to(-s * 0.3, 0)
    cr.line_to(s * 0.3, 0)
    cr.move_to(0, -s * 0.1)
    cr.line_to(0, s * 0.1)
    _rgba(cr, 255, 206, 96, 0.85)
    cr.set_line_width(max(1, s * 0.025))
    cr.stroke()
    # Habitat module on a strut
    _hex(cr, "#9aa6b2")
    cr.set_line_width(max(1, s * 0.04))
    cr.move_to(-s * 0.34, -s * 0.02)
    cr.line_to(-s * 0.62, -s * 0.08)
    cr.stroke()
    _ellipse(cr, -s * 0.72, -s * 0.1, s * 0.24, s * 0.11, -0.2)
    _hex(cr, "#e7eef5")
    cr.fill_preserve()
    _hex(cr, "#7f93a6")
    cr.set_line_width(1)
    cr.stroke()
    cr.rectangle(-s * 0.9, -s * 0.12, s * 0.16, s * 0.07)
    _hex(cr, "#c5d0dc")
    cr.fill()
    # Dome
    cr.new_path()
    cr.arc(-s * 0.28, -s * 0.08, s * 0.13, math.pi, 0)
    cr.line_to(-s * 0.15, -s * 0.08)
    _rgba(cr, 186, 224, 255, 0.92)
    cr.fill_preserve()
    _hex(cr, "#8eb4d0")
    cr.stroke()
    # Solar panel
    cr.save()
    cr.translate(s * 0.42, -s * 0.18)
    cr.rotate(-0.45)
    cr.rectangle(0, -s * 0.07, s * 0.4, s * 0.14)
    _hex(cr, "#16385f")
    cr.fill_preserve()
    _rgba(cr, 130, 196, 255, 0.7)
    cr.stroke()
    cr.restore()
    # Mast with a blinking beacon
    cr.move_to(s * 0.16, 0)
    cr.line_to(s * 0.2, -s * 0.42)
    _hex(cr, "#d5dbe3")
    cr.set_line_width(max(1, s * 0.03))
    cr.stroke()
    beacon_on = math.sin(now / 260) > 0
    _circle(cr, s * 0.2, -s * 0.42, s * 0.04)
    _hex(cr, "#ff3b3b" if beacon_on else "#6e2424")
    cr.fill()
    if beacon_on:
        _circle(cr, s * 0.2, -s * 0.42, s * 0.09)
        _rgba(cr, 255, 60, 60, 0.28)
        cr.fill()
    cr.restore()


def _landing_dust(cr, x, y, scale, amount, now):
    if amount < 0.08:
        return
    for i in range(12):
        ang = (i / 12) * TAU + now / 320
        dist = scale * (0.35 + 0.7 * (0.5 + 0.5 * math.sin(now / 160 + i))) * amount
        cr.new_path()
        _ellipse(cr, x + math.cos(ang) * dist, y + math.sin(ang) * dist * 0.32,
                 scale * 0.08, scale * 0.03, ang)
        _hex(cr, "#d9c7aa", 0.18 * amount)
        cr.fill()


def _rocket(cr, x, y, height, angle, thrust, now):
    cr.save()
    cr.translate(x, y)
    cr.rotate(angle)
    w = height * 0.28
    if thrust > 0.04:
        flicker = 0.72 + 0.28 * math.sin(now / 37)
        plume_h = height * (0.28 + 0.9 * thrust) * flicker
        plume = cairo.LinearGradient(0, height * 0.46, 0, height * 0.46 + plume_h)
        _stop(plume, 0, 255, 248, 230, 0.95)
        _stop(plume, 0.22, 255, 168, 48, 0.85)
        _stop(plume, 1, 255, 70, 16, 0)
        _poly(cr, (-w * 0.22, height * 0.44), (w * 0.22, height * 0.44),
              (w * 0.72, height * 0.44 + plume_h), (-w * 0.72, height * 0.44 + plume_h))
        cr.set_source(plume)
        cr.fill()
    steel = cairo.LinearGradient(-w, 0, w, 0)
    _hex_stop(steel, 0, "#8b929b")
    _hex_stop(steel, 0.32, "#f7f9fc")
    _hex_stop(steel, 0.68, "#c4cbd3")
    _hex_stop(steel, 1, "#767e88")
    cr.new_path()
    cr.move_to(-w * 0.5, height * 0.42)
    cr.line_to(-w * 0.4, -height * 0.2)
    _quad_to(cr, 0, -height * 0.58, w * 0.4, -height * 0.2)
    cr.line_to(w * 0.5, height * 0.42)
    cr.close_path()
    cr.set_source(steel)
    cr.fill_preserve()
    _rgba(cr, 255, 255, 255, 0.35)
    cr.set_line_width(0.6)
    cr.stroke()
    _hex(cr, "#4e565f")
    for sx in (-1, 1):
        _poly(cr, (sx * w * 0.4, -height * 0.05), (sx * w * 1.05, height * 0.05),
              (sx * w * 0.46, height * 0.14))
        cr.fill()
        _poly(cr, (sx * w * 0.5, height * 0.2), (sx * w * 0.92, height * 0.42),
              (sx * w * 0.48, height * 0.4))
        cr.fill()
    cr.rectangle(-w * 0.16, -height * 0.01, w * 0.32, height * 0.03)
    _hex(cr, "#1c2633")
    cr.fill()
    cr.restore()


def launch_point(w: float, h: float, now: float) -> tuple[float, float]:
    """Where the landing loop starts and ends: up and away from the moon, towards the top
    right. A window tour (see ``flight``) leaves and rejoins the loop here."""
    cx = w / 2
    cy = h / 2 + math.sin(now / 2400) * 2
    radius = min(w, h) * 0.36
    return min(w - 18, cx + radius * 0.95), max(14, cy - radius * 0.95)


def ship_height(w: float, h: float) -> float:
    return max(26, min(w, h) * 0.36 * 0.46)


def draw(cr, w: float, h: float, phase: float, now: float, light: bool,
         glow: tuple[float, float, float, float], night: bool = False,
         loop_now: float | None = None, rocket_away: bool = False, lunar=None, solar=None):
    """Draw one frame. ``now`` is a time in milliseconds, ``phase`` 0–1 (0 new, 0.5 full),
    ``light`` picks star colours for light themes, ``glow`` is the halo's RGBA (0–1) and
    ``night`` draws everything in dim red for night mode.

    ``loop_now`` is the landing loop's own clock (``now`` when not given), so the loop can
    wait while the rocket is out on a tour of the window; ``rocket_away`` leaves the pad empty.
    ``lunar`` (a ``skyshow.LunarShadow``) draws the Earth's shadow across the Moon on the day of
    a lunar eclipse, and ``solar`` (a ``skyshow.SolarEclipse``) puts the Sun behind the (new)
    Moon on the day of a solar eclipse."""
    global _NIGHT
    _NIGHT = night
    try:
        _draw(cr, w, h, phase, now, light, glow, now if loop_now is None else loop_now, rocket_away, lunar, solar)
    finally:
        _NIGHT = False


def draw_rocket(cr, x: float, y: float, height: float, angle: float, thrust: float, now: float,
                night: bool = False):
    """The rocket on its own, for its tours of the window."""
    global _NIGHT
    _NIGHT = night
    try:
        _rocket(cr, x, y, height, angle, thrust, now)
    finally:
        _NIGHT = False


def _draw(cr, w, h, phase, now, light, glow, loop_now, rocket_away, lunar=None, solar=None):
    # Stars drifting slowly to the right and twinkling
    star = (40, 60, 90, 0.55) if light else (255, 255, 255, 0.9)
    for st in STARS:
        twinkle = 0.25 + 0.75 * abs(math.sin(now / 700 * st.v + st.p))
        _circle(cr, ((st.x + now / 90000) % 1) * w, st.y * h, st.s)
        _rgba(cr, *star[:3], star[3] * twinkle)
        cr.fill()

    cx = w / 2
    cy = h / 2 + math.sin(now / 2400) * 2
    radius = min(w, h) * 0.36
    pulse = 0.65 + 0.35 * math.sin(now / 1100)

    halo, size = _halo_layer(cr, radius, glow)
    _blit(cr, halo, cx - size / 2, cy - size / 2, size, 0.55 + 0.45 * pulse)

    if solar is not None:
        # The Sun behind the Moon: the Moon stays put, so the Sun moves the other way.
        from .spaceart import draw_sun
        sun_r = radius / solar.moon
        sx, sy = cx - solar.dx * sun_r, cy - solar.dy * sun_r
        # Keep the glare and corona inside the widget, so they fade out rather than being cut off.
        room = min(sx, w - sx, sy, h - sy) / sun_r
        draw_sun(cr, sx, sy, sun_r, solar, _NIGHT, reach=max(1.1, room))

    cr.save()
    _circle(cr, cx, cy, radius)
    cr.clip()

    disc, size = _disc_layer(cr, radius, phase)
    _blit(cr, disc, cx - radius, cy - radius, size)

    rot = math.sin(now / 4200) * 0.28
    tilt = math.sin(now / 6100) * 0.08

    def project(lon, lat):
        x = math.cos(lat) * math.sin(lon + rot)
        y = math.sin(lat + tilt)
        z = math.cos(lat) * math.cos(lon + rot)
        return cx + x * radius, cy - y * radius, z

    for m in MARIA:
        px, py, pz = project(m.lon, m.lat)
        if pz <= 0.05:
            continue
        cr.new_path()
        _ellipse(cr, px, py, m.r * radius * pz, m.r * radius * 0.72 * pz, rot)
        _rgba(cr, 120, 110, 96, 0.28)
        cr.fill()
    for c in CRATERS:
        px, py, pz = project(c.lon, c.lat)
        if pz <= 0.08:
            continue
        cr_r = c.r * radius * pz
        _circle(cr, px, py, cr_r)
        _rgba(cr, 90, 82, 70, 0.35 * c.shade)
        cr.fill()
        _circle(cr, px - cr_r * 0.2, py - cr_r * 0.2, cr_r * 0.55)
        _rgba(cr, 255, 250, 236, 0.18)
        cr.fill()

    sheen = now / 2600
    _circle(cr, cx + math.cos(sheen) * radius * 0.34, cy + math.sin(sheen * 0.8) * radius * 0.18,
            radius * 0.09)
    _rgba(cr, 255, 255, 255, 0.22)
    cr.fill()

    phase_shadow(cr, cx, cy, radius, phase)
    _rgba(cr, 7, 10, 20, 0.84)
    cr.fill()

    limb, size = _limb_layer(cr, radius)
    _blit(cr, limb, cx - radius, cy - radius, size)
    if solar is not None and solar.covered > 0:
        # Against the Sun the Moon is a black disc, its night side towards us (the base and
        # rocket, drawn next, stay visible).
        _circle(cr, cx, cy, radius)
        _rgba(cr, 10, 11, 16, min(1.0, solar.appear * (0.55 + 0.45 * solar.covered)))
        cr.fill()

    bx, by, bz = project(0.22, -0.38)
    base_scale = radius * 0.34 * max(bz, 0.35)
    ship_h = ship_height(w, h)
    grounded_y = by - ship_h * 0.4
    from_x, from_y = launch_point(w, h, now)
    px, py, angle, thrust = landing_pose((loop_now % LANDING_LOOP_MS) / LANDING_LOOP_MS,
                                         bx, from_x, from_y, grounded_y, ship_h)
    closeness = 0.0 if rocket_away else 1 - min(1, math.hypot(px - bx, py - grounded_y) / (ship_h * 1.4))
    _moon_base(cr, bx, by, base_scale, now, thrust * closeness)
    if lunar is not None:
        _earth_shadow(cr, cx, cy, radius, lunar)
    cr.restore()

    if not rocket_away:
        _landing_dust(cr, bx, by, base_scale, thrust * closeness, now)
        _rocket(cr, px, py, ship_h, angle, thrust, now)

    _circle(cr, cx, cy, radius)
    _rgba(cr, 255, 248, 230, 0.35)
    cr.set_line_width(1.2)
    cr.stroke()


def _earth_shadow(cr, cx, cy, radius, shadow):
    """The Earth's shadow on the Moon (already clipped to its disc): the soft penumbra, then
    the umbra, which leaves the Moon a dim coppery red rather than black, lit by sunlight
    bent through the Earth's atmosphere."""
    from .skyshow import PENUMBRA, UMBRA
    sx, sy = cx + shadow.dx * radius, cy + shadow.dy * radius
    pen = cairo.RadialGradient(sx, sy, UMBRA * radius * 0.85, sx, sy, PENUMBRA * radius)
    _stop(pen, 0, 12, 8, 10, 0.6)
    _stop(pen, 0.55, 12, 8, 10, 0.35)
    _stop(pen, 1, 12, 8, 10, 0)
    cr.rectangle(cx - radius, cy - radius, 2 * radius, 2 * radius)
    cr.set_source(pen)
    cr.fill()
    if shadow.umbra <= 0:
        return
    r = UMBRA * radius
    cr.save()
    cr.set_operator(cairo.OPERATOR_MULTIPLY)        # tint the lit surface rather than paint over it
    copper = cairo.RadialGradient(sx, sy, r * 0.2, sx, sy, r)
    _stop(copper, 0, 120, 38, 18, shadow.umbra)
    _stop(copper, 0.9, 165, 62, 30, shadow.umbra)
    _stop(copper, 1, 200, 110, 70, 0)
    _circle(cr, sx, sy, r)
    cr.set_source(copper)
    cr.fill()
    cr.restore()


# ── Catch tower ──────────────────────────────────────────────────────────────
# A steel lattice mast with a carriage and two catch arms, for the rocket's tower trips
# (flight.TowerTrip). Sizes are in ship heights, from flight so the two always agree.

from .flight import (TOWER_ARM_AT, TOWER_ARM_LEN, TOWER_CATCH_DX, TOWER_MAST_H,  # noqa: E402
                     TOWER_MAST_W, TOWER_TABLE)


def draw_tower(cr, mast_x: float, base_y: float, ship_h: float, arms: float, now: float,
               night: bool = False, part: str = "back", arm_y: float | None = None):
    """Draw the tower's ``part``: "back" (base, mast, carriage and light, behind the rocket)
    or "front" (the arms, which close in front of it). ``arms`` is 0 open to 1 closed, and
    ``arm_y`` is where the carriage has taken them (catch height when not given)."""
    global _NIGHT
    _NIGHT = night
    if arm_y is None:
        arm_y = base_y - TOWER_MAST_H * ship_h * TOWER_ARM_AT
    try:
        (_tower_back if part == "back" else _tower_arms)(cr, mast_x, base_y, ship_h, arms, now, arm_y)
    finally:
        _NIGHT = False


def _tower_back(cr, mx, base_y, h, _arms, now, arm_y):
    mw, mh = TOWER_MAST_W * h, TOWER_MAST_H * h
    top = base_y - mh
    # Ground and launch mount
    cr.rectangle(mx - 1.4 * h, base_y - 0.18 * h, 2.4 * h, 0.26 * h)
    _hex(cr, "#5d636c")
    cr.fill()
    # Launch mount under the catch point: a table on legs
    mount_x = mx - TOWER_CATCH_DX * h
    cr.rectangle(mount_x - 0.36 * h, base_y - TOWER_TABLE * h, 0.72 * h, 0.12 * h)
    _hex(cr, "#4a5059")
    cr.fill()
    for lx in (mount_x - 0.3 * h, mount_x + 0.22 * h):
        cr.rectangle(lx, base_y - 0.4 * h, 0.08 * h, 0.24 * h)
        cr.fill()
    # Mast with lattice bracing
    cr.rectangle(mx, top, mw, mh)
    _hex(cr, "#39414d")
    cr.fill()
    cr.set_line_width(max(1, 0.035 * h))
    _hex(cr, "#8a96a6", 0.9)
    bay = 0.47 * h
    y = base_y
    while y - bay > top - 1:
        cr.move_to(mx, y)
        cr.line_to(mx + mw, y - bay)
        cr.move_to(mx + mw, y)
        cr.line_to(mx, y - bay)
        cr.move_to(mx, y - bay)
        cr.line_to(mx + mw, y - bay)
        y -= bay
    cr.stroke()
    cr.set_line_width(max(1, 0.06 * h))
    _hex(cr, "#a7b2c0")
    for x in (mx + 0.03 * h, mx + mw - 0.03 * h):
        cr.move_to(x, top)
        cr.line_to(x, base_y)
    cr.stroke()
    # Top cap, mast light and lightning rod
    cr.rectangle(mx - 0.08 * h, top - 0.12 * h, mw + 0.16 * h, 0.14 * h)
    _hex(cr, "#2b313b")
    cr.fill()
    cr.set_line_width(max(1, 0.03 * h))
    _hex(cr, "#d5dbe3")
    cr.move_to(mx + mw * 0.7, top - 0.12 * h)
    cr.line_to(mx + mw * 0.7, top - 0.75 * h)
    cr.stroke()
    on = math.sin(now / 420) > 0.2
    _circle(cr, mx + mw * 0.7, top - 0.75 * h, 0.06 * h)
    _hex(cr, "#ff3b3b" if on else "#6e2424")
    cr.fill()
    if on:
        _circle(cr, mx + mw * 0.7, top - 0.75 * h, 0.15 * h)
        _rgba(cr, 255, 60, 60, 0.25)
        cr.fill()
    # Carriage the arms hang from; it rides up and down the mast
    cr.rectangle(mx - 0.1 * h, arm_y - 0.28 * h, mw + 0.2 * h, 0.56 * h)
    _hex(cr, "#232a33")
    cr.fill_preserve()
    cr.set_line_width(max(1, 0.03 * h))
    _hex(cr, "#8a96a6")
    cr.stroke()


def _tower_arms(cr, mx, base_y, h, arms, _now, arm_y):
    length, thick = TOWER_ARM_LEN * h, 0.08 * h
    spread = math.radians(30) * (1 - arms)       # open: swung apart; closed: level on the rocket
    for side, gap in ((-1, -0.06 * h), (1, 0.06 * h)):
        cr.save()
        cr.translate(mx - 0.06 * h, arm_y + gap)
        cr.rotate(side * -spread)                # upper arm swings up, lower arm down
        cr.rectangle(-length, -thick / 2, length, thick)
        _hex(cr, "#b8c2ce")
        cr.fill_preserve()
        cr.set_line_width(max(1, 0.025 * h))
        _hex(cr, "#5c6775")
        cr.stroke()
        # Truss lines along the arm and a pad at its tip
        cr.set_line_width(max(1, 0.02 * h))
        _hex(cr, "#7d8896")
        x = -length + 0.18 * h
        while x < -0.05 * h:
            cr.move_to(x, -thick / 2)
            cr.line_to(x + 0.1 * h, thick / 2)
            x += 0.18 * h
        cr.stroke()
        cr.rectangle(-length - 0.03 * h, -thick * 0.8, 0.08 * h, thick * 1.6)
        _hex(cr, "#2b313b")
        cr.fill()
        cr.restore()


# ── Mars ─────────────────────────────────────────────────────────────────────
# For the rocket's Mars trips (flight.MarsTrip): a rust-orange globe lit from the upper
# left, with dark markings that turn with the planet, a polar cap and a thin atmosphere.

def _mars_features():
    rand = mulberry32(0x4D415253)          # "MARS"
    # Broad dark regions, then smaller craters.
    dark = [(rand() * TAU, (rand() - 0.5) * math.pi * 0.6, 0.16 + rand() * 0.18) for _ in range(7)]
    craters = [(rand() * TAU, (rand() - 0.5) * math.pi * 0.8, 0.03 + rand() * 0.05) for _ in range(14)]
    return dark, craters


MARS_DARK, MARS_CRATERS = _mars_features()


def draw_mars(cr, x: float, y: float, radius: float, appear: float, spin: float, night: bool = False):
    """Mars at (x, y). ``appear`` (0–1) fades and grows it in; ``spin`` turns its markings."""
    if appear <= 0:
        return
    global _NIGHT
    _NIGHT = night
    try:
        cr.push_group()
        _mars(cr, x, y, radius * (0.7 + 0.3 * appear), spin)
        cr.pop_group_to_source()
        cr.paint_with_alpha(appear)
    finally:
        _NIGHT = False


def _mars(cr, x, y, r, spin):
    # A faint atmosphere glow around the disc
    glow = cairo.RadialGradient(x, y, r * 0.95, x, y, r * 1.18)
    _stop(glow, 0, 255, 150, 100, 0.35)
    _stop(glow, 1, 255, 150, 100, 0)
    _circle(cr, x, y, r * 1.18)
    cr.set_source(glow)
    cr.fill()

    cr.save()
    _circle(cr, x, y, r)
    cr.clip()
    body = cairo.RadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r)
    _hex_stop(body, 0, "#f0a878")
    _hex_stop(body, 0.55, "#c8653a")
    _hex_stop(body, 1, "#7d3419")
    cr.rectangle(x - r, y - r, 2 * r, 2 * r)
    cr.set_source(body)
    cr.fill()

    def project(lon, lat):
        lx = math.cos(lat) * math.sin(lon + spin)
        ly = math.sin(lat)
        z = math.cos(lat) * math.cos(lon + spin)
        return x + lx * r, y - ly * r, z

    for lon, lat, size in MARS_DARK:
        px, py, pz = project(lon, lat)
        if pz <= 0.05:
            continue
        cr.new_path()
        _ellipse(cr, px, py, size * r * pz, size * r * 0.6, 0.3)
        _rgba(cr, 95, 38, 18, 0.33)
        cr.fill()
    for lon, lat, size in MARS_CRATERS:
        px, py, pz = project(lon, lat)
        if pz <= 0.1:
            continue
        _circle(cr, px, py, size * r * pz)
        _rgba(cr, 110, 48, 24, 0.35)
        cr.fill()
        _circle(cr, px - size * r * 0.25, py - size * r * 0.25, size * r * 0.5 * pz)
        _rgba(cr, 255, 205, 170, 0.18)
        cr.fill()

    # Polar caps
    cr.new_path()
    _ellipse(cr, x + r * 0.05, y - r * 0.9, r * 0.42, r * 0.17)
    _rgba(cr, 250, 244, 236, 0.88)
    cr.fill()
    cr.new_path()
    _ellipse(cr, x - r * 0.05, y + r * 0.94, r * 0.25, r * 0.08)
    _rgba(cr, 250, 244, 236, 0.6)
    cr.fill()

    # Night side to the lower right, and a darker limb
    shade = cairo.LinearGradient(x - r * 0.3, y - r * 0.3, x + r, y + r)
    _stop(shade, 0, 20, 8, 4, 0)
    _stop(shade, 0.55, 20, 8, 4, 0.15)
    _stop(shade, 1, 20, 8, 4, 0.7)
    cr.rectangle(x - r, y - r, 2 * r, 2 * r)
    cr.set_source(shade)
    cr.fill()
    limb = cairo.RadialGradient(x, y, r * 0.75, x, y, r)
    _stop(limb, 0, 0, 0, 0, 0)
    _stop(limb, 1, 40, 12, 4, 0.35)
    cr.rectangle(x - r, y - r, 2 * r, 2 * r)
    cr.set_source(limb)
    cr.fill()
    cr.restore()

    _circle(cr, x, y, r)
    _rgba(cr, 255, 190, 150, 0.35)
    cr.set_line_width(1.0)
    cr.stroke()
