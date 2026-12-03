"""Planets and near-Earth spacecraft for the window animations (see ``flight``).

* ``draw_planet``: the eight planets other than Earth, and Pluto, as lit globes whose
  markings turn with the planet: Mercury's craters, Venus's cloud chevrons, Jupiter's belts
  and Great Red Spot, Saturn's rings, Uranus's near-vertical rings, Neptune's Great Dark Spot
  and Pluto's bright "heart" (Mars is ``moonart``'s).
* ``draw_probe`` (via ``draw_planet``): the deep-space probes the rocket also visits, James
  Webb, Voyager 1 and 2 and New Horizons.
* ``draw_craft``: the ISS, the Tiangong space station, the Hubble Space Telescope, and
  Starlink and Amazon Kuiper satellites, drawn from above with their real layouts, in proportion, with the
  direction of travel up.

Colours go through ``moonart``'s night-mode tone like the rest of the animation.
"""

from __future__ import annotations

import math

import cairo

from . import moonart as m
from .moonart import TAU, _circle, _ellipse, _hex, _hex_stop, _rgba, _stop, mulberry32

# ── Planets ──────────────────────────────────────────────────────────────────

#: Saturn's rings, as (inner, outer, rgb, alpha) in planet radii: the C, B and A rings with
#: the Cassini Division between B and A.
SATURN_RINGS = (
    (1.24, 1.53, (150, 135, 110), 0.35),
    (1.53, 1.95, (226, 208, 168), 0.85),
    (2.03, 2.27, (200, 182, 145), 0.7),
)
RING_SQUASH = 0.3          # rings seen from a little above their plane
URANUS_RINGS = (1.55, 1.62, 1.7)


def planet_reach(name: str) -> float:
    """How far, in planet radii, a planet's drawing reaches from its centre (rings and glow)."""
    return {"saturn": 2.32, "uranus": 1.75, "jwst": 1.15, "voyager1": 1.15, "voyager2": 1.15,
            "new_horizons": 1.15}.get(name, 1.22)


def _project(x, y, r, spin):
    def at(lon, lat):
        lx = math.cos(lat) * math.sin(lon + spin)
        z = math.cos(lat) * math.cos(lon + spin)
        return x + lx * r, y - math.sin(lat) * r, z
    return at


def _body(cr, x, y, r, stops):
    body = cairo.RadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r)
    for offset, colour in stops:
        _hex_stop(body, offset, colour)
    cr.rectangle(x - r, y - r, 2 * r, 2 * r)
    cr.set_source(body)
    cr.fill()


def _glow(cr, x, y, r, rgb, a):
    glow = cairo.RadialGradient(x, y, r * 0.95, x, y, r * 1.2)
    _stop(glow, 0, *rgb, a)
    _stop(glow, 1, *rgb, 0)
    _circle(cr, x, y, r * 1.2)
    cr.set_source(glow)
    cr.fill()


def _shade(cr, x, y, r, limb_rgb=(0, 0, 0), night=0.72):
    """The night side to the lower right and a darker limb, like ``moonart``'s Mars."""
    shade = cairo.LinearGradient(x - r * 0.3, y - r * 0.3, x + r, y + r)
    _stop(shade, 0, 6, 6, 10, 0)
    _stop(shade, 0.55, 6, 6, 10, 0.15)
    _stop(shade, 1, 6, 6, 10, night)
    cr.rectangle(x - r, y - r, 2 * r, 2 * r)
    cr.set_source(shade)
    cr.fill()
    limb = cairo.RadialGradient(x, y, r * 0.75, x, y, r)
    _stop(limb, 0, *limb_rgb, 0)
    _stop(limb, 1, *limb_rgb, 0.35)
    cr.rectangle(x - r, y - r, 2 * r, 2 * r)
    cr.set_source(limb)
    cr.fill()


def _bands(cr, x, y, r, bands):
    """Horizontal cloud bands: (top latitude, bottom latitude, colour, alpha), in degrees."""
    for top, bottom, colour, a in bands:
        y0, y1 = y - math.sin(math.radians(top)) * r, y - math.sin(math.radians(bottom)) * r
        cr.rectangle(x - r, y0, 2 * r, y1 - y0)
        _hex(cr, colour, a)
        cr.fill()


def _spots(cr, at, spots):
    """Ovals fixed to the surface: (lon, lat, rx, ry, colour, alpha), angles in degrees and
    sizes in planet radii. They narrow towards the limb and are hidden round the back."""
    for lon, lat, rx, ry, colour, a in spots:
        px, py, pz = at(math.radians(lon), math.radians(lat))
        if pz <= 0.05:
            continue
        cr.new_path()
        _ellipse(cr, px, py, rx * at.r * pz, ry * at.r)
        _hex(cr, colour, a * min(1.0, pz * 2.5))
        cr.fill()


def _mercury_craters():
    rand = mulberry32(0x4D455243)          # "MERC"
    return [(rand() * TAU, (rand() - 0.5) * math.pi * 0.8, 0.03 + rand() * 0.09) for _ in range(26)]


MERCURY_CRATERS = _mercury_craters()


def _mercury(cr, x, y, r, spin):
    _body(cr, x, y, r, ((0, "#c9c3bb"), (0.55, "#958f88"), (1, "#56514c")))
    at = _project(x, y, r, spin)
    for lon, lat, size in MERCURY_CRATERS:
        px, py, pz = at(lon, lat)
        if pz <= 0.1:
            continue
        cr.new_path()
        _ellipse(cr, px, py, size * r * pz, size * r)
        _rgba(cr, 70, 66, 62, 0.35)
        cr.fill()
        cr.new_path()
        _ellipse(cr, px - size * r * 0.2, py - size * r * 0.2, size * r * 0.6 * pz, size * r * 0.6)
        _rgba(cr, 235, 230, 222, 0.22)
        cr.fill()
    # A bright young rayed crater
    px, py, pz = at(1.1, 0.5)
    if pz > 0.1:
        cr.set_line_width(max(0.6, r * 0.012))
        for k in range(9):
            a = k * TAU / 9 + 0.3
            cr.move_to(px, py)
            cr.line_to(px + math.cos(a) * r * 0.32 * pz, py + math.sin(a) * r * 0.32)
        _rgba(cr, 245, 242, 235, 0.25 * pz)
        cr.stroke()
        _circle(cr, px, py, r * 0.04 * max(pz, 0.3))
        _rgba(cr, 250, 248, 242, 0.7)
        cr.fill()
    _shade(cr, x, y, r)


def _venus(cr, x, y, r, spin):
    _body(cr, x, y, r, ((0, "#fbf0d2"), (0.55, "#e6cc94"), (1, "#a9864f")))
    # The sideways "Y" of the upper clouds: chevrons opening to one side, drifting with spin.
    shift = (spin * 0.35 % 2.0 - 1.0) * r
    cr.set_line_cap(cairo.LINE_CAP_ROUND)
    for k, (dy, a, colour) in enumerate(((-0.55, 0.16, "#fff8e2"), (-0.25, 0.2, "#c8a468"),
                                         (0.05, 0.18, "#fff6dc"), (0.32, 0.2, "#c39d5f"),
                                         (0.6, 0.14, "#fff8e2"))):
        cr.set_line_width(r * (0.16 if k % 2 else 0.2))
        for off in (-2 * r, 0, 2 * r):
            x0 = x - r + shift + off
            cr.move_to(x0 - 0.2 * r, y + dy * r - 0.25 * r)
            cr.curve_to(x0 + 0.6 * r, y + dy * r + 0.1 * r, x0 + 1.2 * r, y + dy * r + 0.1 * r,
                        x0 + 2.2 * r, y + dy * r - 0.1 * r)
        _hex(cr, colour, a)
        cr.stroke()
    _shade(cr, x, y, r)


JUPITER_BANDS = (
    (90, 62, "#9c8a78", 0.55), (62, 40, "#d9c6ab", 0.5), (40, 30, "#a8774f", 0.7),
    (30, 20, "#efe2cb", 0.6), (20, 7, "#b5784a", 0.8), (7, -7, "#f3e7d2", 0.55),
    (-7, -20, "#a96c43", 0.85), (-20, -30, "#efe2cb", 0.6), (-30, -38, "#b48461", 0.6),
    (-38, -62, "#d7c3a6", 0.5), (-62, -90, "#998675", 0.55),
)


def _jupiter(cr, x, y, r, spin):
    _body(cr, x, y, r, ((0, "#f4e6cf"), (0.55, "#d6b38c"), (1, "#8a6748")))
    _bands(cr, x, y, r, JUPITER_BANDS)
    at = _project(x, y, r, spin * 2.4)      # it spins fastest of all
    at.r = r
    # Festoons and white ovals, then the Great Red Spot in its hollow in the south belt
    _spots(cr, at, [(lon, 4, 0.1, 0.035, "#7d4a2c", 0.45) for lon in range(0, 360, 45)])
    _spots(cr, at, [(lon, -33, 0.05, 0.025, "#fbf5ea", 0.8) for lon in (40, 75, 110, 200, 300)])
    _spots(cr, at, [(160, -22, 0.24, 0.12, "#f1e2c9", 0.7),
                    (160, -22, 0.19, 0.09, "#c35a3a", 0.95),
                    (160, -22, 0.1, 0.045, "#d97b55", 0.8)])
    _shade(cr, x, y, r, (40, 25, 10))


SATURN_BANDS = (
    (90, 70, "#a9a07a", 0.45), (70, 45, "#d8c38f", 0.45), (45, 28, "#c7a566", 0.55),
    (28, 12, "#ecdcaf", 0.5), (12, -12, "#f2e4bd", 0.45), (-12, -28, "#c9a86b", 0.5),
    (-28, -50, "#dcc796", 0.45), (-50, -90, "#b7a47c", 0.45),
)


def _rings(cr, x, y, r, rings, tilt, half, squash=RING_SQUASH, vertical=False):
    """The far (``half`` = -1) or near (+1) half of a ring system, seen from a little above."""
    cr.save()
    cr.translate(x, y)
    cr.rotate(tilt)
    reach = 3 * r
    if vertical:   # Uranus: the rings stand on end, the near half on the left
        cr.rectangle(-reach if half > 0 else 0, -reach, reach, 2 * reach)
    else:
        cr.rectangle(-reach, -reach if half < 0 else 0, 2 * reach, reach)
    cr.clip()
    for inner, outer, rgb, a in rings:
        cr.new_path()
        sx, sy = (squash, 1.0) if vertical else (1.0, squash)
        _ellipse(cr, 0, 0, outer * r * sx, outer * r * sy)
        cr.new_sub_path()
        _ellipse(cr, 0, 0, inner * r * sx, inner * r * sy)
        cr.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
        _rgba(cr, *rgb, a)
        cr.fill()
    cr.restore()


def _saturn_shadow(cr, x, y, r, tilt):
    """The rings' shadow on the globe, just below their near edge."""
    cr.save()
    cr.translate(x, y)
    cr.rotate(tilt)
    cr.new_path()
    _ellipse(cr, 0, r * 0.06, 1.75 * r, 1.75 * r * RING_SQUASH, 0, 0, math.pi)
    cr.set_line_width(r * 0.07)
    _rgba(cr, 40, 30, 15, 0.35)
    cr.stroke()
    cr.restore()


def _saturn(cr, x, y, r, spin):
    _body(cr, x, y, r, ((0, "#f6e8c3"), (0.55, "#d9bd84"), (1, "#8c7448")))
    _bands(cr, x, y, r, SATURN_BANDS)
    # The hexagon round the north pole
    cr.new_path()
    for k in range(6):
        a = k * TAU / 6 + spin
        px, py = x + math.cos(a) * r * 0.22, y - r * 0.93 + math.sin(a) * r * 0.05
        (cr.line_to if k else cr.move_to)(px, py)
    cr.close_path()
    _hex(cr, "#8f8a68", 0.5)
    cr.fill()
    _shade(cr, x, y, r, (40, 30, 10))


def _uranus(cr, x, y, r, spin):
    _body(cr, x, y, r, ((0, "#d8f6f6"), (0.55, "#97d8df"), (1, "#4c94a2")))
    # Lying on its side: faint bands run up and down, round the pole facing the Sun.
    cr.new_path()
    _ellipse(cr, x - r * 0.25, y - r * 0.1, r * 0.35, r * 0.4)
    _hex(cr, "#e9fbfa", 0.3)
    cr.fill()
    for dx, a in ((0.35, 0.12), (0.6, 0.1)):
        cr.rectangle(x + dx * r, y - r, r * 0.12, 2 * r)
        _hex(cr, "#6fb7c3", a)
        cr.fill()
    _shade(cr, x, y, r, (10, 40, 50))


def _neptune(cr, x, y, r, spin):
    _body(cr, x, y, r, ((0, "#86b4ff"), (0.55, "#3f6ae0"), (1, "#1b2a80")))
    _bands(cr, x, y, r, ((60, 45, "#2c4bb5", 0.35), (-35, -50, "#5c86ee", 0.35), (-55, -70, "#28409e", 0.35)))
    at = _project(x, y, r, spin * 1.6)
    at.r = r
    _spots(cr, at, [(90, -20, 0.2, 0.1, "#10195a", 0.85),            # the Great Dark Spot
                    (90, -13, 0.14, 0.03, "#eef3ff", 0.7),           # its bright companion cloud
                    (150, -42, 0.08, 0.03, "#f4f7ff", 0.85),         # "Scooter"
                    (240, 25, 0.22, 0.025, "#e6eeff", 0.55),
                    (300, 32, 0.15, 0.02, "#e6eeff", 0.45)])
    _shade(cr, x, y, r, (5, 10, 40))


def _pluto(cr, x, y, r, spin):
    _body(cr, x, y, r, ((0, "#ead6bd"), (0.55, "#c19a76"), (1, "#6a4732")))
    at = _project(x, y, r, spin)
    at.r = r
    # Cthulhu Macula, the long dark band along the equator, then the bright heart
    # (Tombaugh Regio): Sputnik Planitia's lobe to the west and a fainter lobe to the east.
    _spots(cr, at, [(lon, -10 + 5 * math.sin(math.radians(lon * 3)), 0.3, 0.2, "#4a2a1c", 0.4)
                    for lon in range(-150, -20, 8)])
    _spots(cr, at, [(lon, -8, 0.22, 0.14, "#6b3d28", 0.3) for lon in range(60, 150, 10)])
    _spots(cr, at, [(-10, 22, 0.38, 0.42, "#f6eee2", 0.9),        # Sputnik Planitia
                    (30, 14, 0.4, 0.38, "#f1e5d4", 0.7),
                    (12, -2, 0.24, 0.24, "#f3e9dc", 0.75),         # the heart's point
                    (0, 78, 0.7, 0.2, "#d9c3a8", 0.4)])
    _shade(cr, x, y, r, (30, 15, 5))


# ── Deep-space probes ────────────────────────────────────────────────────────
# Visited like the planets (flight.PlanetTrip), drawn within ``r`` of their centre and
# turning slowly as they drift.

def _jwst(cr, r):
    """James Webb: the five-layer sunshield, the bus and its solar array beneath, and the gold
    honeycomb of 18 mirror segments above with the secondary mirror on its three struts."""
    for k in range(5):                         # the layers, the top one last
        d = (4 - k) * 0.035 * r
        cr.move_to(-1.0 * r, 0.15 * r + d)
        for px, py in ((-0.55, -0.18), (0.55, -0.18), (1.0, 0.15), (0.55, 0.5), (-0.55, 0.5)):
            cr.line_to(px * r, py * r + d)
        cr.close_path()
        g = cairo.LinearGradient(0, -0.2 * r, 0, 0.6 * r)
        _hex_stop(g, 0, "#e4d6ee" if k == 4 else "#b7a4c9")
        _hex_stop(g, 1, "#8c78a6" if k == 4 else "#6f5e88")
        cr.set_source(g)
        cr.fill_preserve()
        cr.set_line_width(max(0.4, 0.012 * r))
        _hex(cr, "#5b4c70")
        cr.stroke()
    # The bus and its solar array below the shield
    cr.rectangle(-0.12 * r, 0.62 * r, 0.24 * r, 0.16 * r)
    _hex(cr, "#3a3d44")
    cr.fill()
    cr.rectangle(0.12 * r, 0.66 * r, 0.32 * r, 0.08 * r)
    _hex(cr, "#24305a")
    cr.fill()
    # The tower up to the mirror, then the mirror's 18 hexagons round an empty centre
    cr.set_line_width(max(0.6, 0.03 * r))
    _hex(cr, "#2c2f36")
    cr.move_to(0, 0.1 * r)
    cr.line_to(0, -0.35 * r)
    cr.stroke()
    s, cy = 0.1 * r, -0.5 * r
    cells = [(q, w) for q in range(-2, 3) for w in range(-2, 3) if max(abs(q), abs(w), abs(q + w)) in (1, 2)]
    for q, w in cells:
        hx, hy = s * math.sqrt(3) * (q + w / 2), cy + s * 1.5 * w * 0.82
        cr.new_path()
        for k in range(6):
            ang = math.pi / 6 + k * math.pi / 3
            (cr.line_to if k else cr.move_to)(hx + 0.95 * s * math.cos(ang), hy + 0.95 * s * 0.82 * math.sin(ang))
        cr.close_path()
        g = cairo.LinearGradient(hx - s, hy - s, hx + s, hy + s)
        _hex_stop(g, 0, "#fbe58c")
        _hex_stop(g, 1, "#b8862a")
        cr.set_source(g)
        cr.fill()
    # Secondary mirror on its three struts
    tip = (0, -0.98 * r)
    cr.set_line_width(max(0.4, 0.012 * r))
    _hex(cr, "#3b3e45")
    for bx, by in ((-0.36 * r, cy + 0.1 * r), (0.36 * r, cy + 0.1 * r), (0, cy + 0.33 * r)):
        cr.move_to(bx, by)
        cr.line_to(*tip)
    cr.stroke()
    _circle(cr, tip[0], tip[1], 0.04 * r)
    _hex(cr, "#d9b04a")
    cr.fill()


def _voyager(cr, r):
    """Voyager (1 and 2 are twins): the 3.7 m high-gain dish over the ten-sided bus with the
    Golden Record on its side, the RTG boom, the science boom with its scan platform, the long
    magnetometer boom and the two plasma-wave antennas."""
    cr.set_line_cap(cairo.LINE_CAP_ROUND)
    bus = (0, 0.28 * r)
    cr.set_line_width(max(0.3, 0.008 * r))         # plasma-wave antennas
    _hex(cr, "#c9ccd2")
    for ex in (-0.32, 0.36):
        cr.move_to(*bus)
        cr.line_to(ex * r, 0.98 * r)
    cr.stroke()
    cr.set_line_width(max(0.4, 0.012 * r))         # magnetometer boom, with its sensors
    _hex(cr, "#d6d9de")
    cr.move_to(-0.15 * r, 0.2 * r)
    cr.line_to(-0.98 * r, -0.72 * r)
    cr.stroke()
    for f in (0.55, 1.0):
        _circle(cr, -0.15 * r + (-0.83 * r) * f, 0.2 * r + (-0.92 * r) * f, 0.025 * r)
        _hex(cr, "#9aa1ab")
        cr.fill()
    cr.set_line_width(max(0.5, 0.025 * r))         # RTG boom with its three generators
    _hex(cr, "#8a9099")
    cr.move_to(*bus)
    cr.line_to(-0.78 * r, 0.62 * r)
    cr.stroke()
    for f in (0.55, 0.75, 0.95):
        cr.save()
        cr.translate(-0.78 * r * f, 0.28 * r + 0.34 * r * f)
        cr.rotate(math.atan2(0.34, -0.78))
        cr.rectangle(-0.07 * r, -0.055 * r, 0.14 * r, 0.11 * r)
        _hex(cr, "#3a3c42")
        cr.fill()
        cr.set_line_width(max(0.3, 0.01 * r))
        _hex(cr, "#8a8f98")
        for fx in (-0.04, 0, 0.04):
            cr.move_to(fx * r, -0.075 * r)
            cr.line_to(fx * r, 0.075 * r)
        cr.stroke()
        cr.restore()
    cr.set_line_width(max(0.5, 0.025 * r))         # science boom and scan platform
    _hex(cr, "#8a9099")
    cr.move_to(*bus)
    cr.line_to(0.66 * r, 0.56 * r)
    cr.stroke()
    cr.rectangle(0.58 * r, 0.47 * r, 0.2 * r, 0.14 * r)
    _hex(cr, "#4a4d55")
    cr.fill()
    _cylinder(cr, 0.66 * r, 0.47 * r, 0.66 * r, 0.34 * r, 0.07 * r, "#d6d9de")
    _cylinder(cr, 0.74 * r, 0.47 * r, 0.74 * r, 0.38 * r, 0.05 * r, "#d6d9de")
    # The bus, a decagon, with the Golden Record
    cr.new_path()
    for k in range(10):
        ang = k * TAU / 10
        (cr.line_to if k else cr.move_to)(bus[0] + 0.24 * r * math.cos(ang), bus[1] + 0.16 * r * math.sin(ang))
    cr.close_path()
    _hex(cr, "#2f3238")
    cr.fill()
    _circle(cr, 0.1 * r, 0.31 * r, 0.065 * r)
    _hex(cr, "#e2b84a")
    cr.fill()
    # The dish, facing a little towards us, with its feed and subreflector struts
    cx, cy = 0, -0.2 * r
    g = cairo.RadialGradient(cx - 0.15 * r, cy - 0.1 * r, 0.05 * r, cx, cy, 0.55 * r)
    _hex_stop(g, 0, "#ffffff")
    _hex_stop(g, 1, "#b9bdc5")
    cr.new_path()
    _ellipse(cr, cx, cy, 0.55 * r, 0.42 * r)
    cr.set_source(g)
    cr.fill_preserve()
    cr.set_line_width(max(0.5, 0.02 * r))
    _hex(cr, "#8d929b")
    cr.stroke()
    cr.set_line_width(max(0.3, 0.01 * r))
    for ang in (-2.4, -0.7, 1.57):
        cr.move_to(cx + 0.5 * r * math.cos(ang), cy + 0.38 * r * math.sin(ang))
        cr.line_to(cx, cy - 0.05 * r)
    cr.stroke()
    _circle(cr, cx, cy - 0.05 * r, 0.05 * r)
    _hex(cr, "#d6d9de")
    cr.fill()


def _new_horizons(cr, r):
    """New Horizons: the triangular, gold-foil body with its 2.1 m dish on top and the single
    black RTG standing out to one side, plus the LORRI telescope."""
    # RTG
    _cylinder(cr, 0.3 * r, 0.25 * r, 0.95 * r, 0.55 * r, 0.16 * r, "#3a3b40", "#141518", 0.2)
    cr.save()
    cr.translate(0.3 * r, 0.25 * r)
    cr.rotate(math.atan2(0.3, 0.65))
    cr.set_line_width(max(0.4, 0.012 * r))
    _hex(cr, "#5a5c63")
    for k in range(1, 7):
        cr.move_to(k * 0.1 * r, -0.12 * r)
        cr.line_to(k * 0.1 * r, 0.12 * r)
    cr.stroke()
    cr.restore()
    # The body: a flattened triangle in crinkled gold foil
    cr.move_to(-0.5 * r, -0.05 * r)
    cr.line_to(0.5 * r, -0.05 * r)
    cr.line_to(0.12 * r, 0.62 * r)
    cr.line_to(-0.12 * r, 0.62 * r)
    cr.close_path()
    g = cairo.LinearGradient(-0.5 * r, -0.05 * r, 0.3 * r, 0.6 * r)
    _hex_stop(g, 0, "#f6d77a")
    _hex_stop(g, 0.5, "#c99a35")
    _hex_stop(g, 1, "#8a6420")
    cr.set_source(g)
    cr.fill()
    cr.set_line_width(max(0.3, 0.008 * r))
    _hex(cr, "#fff1b8", 0.5)
    for k in range(5):
        cr.move_to((-0.4 + 0.17 * k) * r, 0.0)
        cr.line_to((-0.3 + 0.12 * k) * r, 0.3 * r)
    cr.stroke()
    # LORRI on the side
    _cylinder(cr, -0.42 * r, 0.12 * r, -0.62 * r, 0.12 * r, 0.1 * r, "#d6d9de")
    # The dish on top, seen almost edge on
    g = cairo.LinearGradient(0, -0.5 * r, 0, -0.05 * r)
    _hex_stop(g, 0, "#ffffff")
    _hex_stop(g, 1, "#b9bdc5")
    cr.new_path()
    _ellipse(cr, 0, -0.22 * r, 0.52 * r, 0.2 * r)
    cr.set_source(g)
    cr.fill_preserve()
    cr.set_line_width(max(0.5, 0.02 * r))
    _hex(cr, "#8d929b")
    cr.stroke()
    _circle(cr, 0, -0.38 * r, 0.04 * r)
    _hex(cr, "#d6d9de")
    cr.fill()


_PROBES = {"jwst": _jwst, "voyager1": _voyager, "voyager2": _voyager, "new_horizons": _new_horizons}


def draw_probe(cr, name, x, y, r, appear, spin, night=False):
    """Probe ``name`` centred at (x, y), within ``r``; it fades in with ``appear`` and slowly
    rocks with ``spin``."""
    m._NIGHT = night
    try:
        cr.push_group()
        cr.save()
        cr.translate(x, y)
        cr.rotate(0.25 * math.sin(spin))
        cr.scale(0.7 + 0.3 * appear, 0.7 + 0.3 * appear)
        _PROBES[name](cr, r)
        cr.restore()
        cr.pop_group_to_source()
        cr.paint_with_alpha(appear)
    finally:
        m._NIGHT = False


_PLANETS = {"mercury": _mercury, "venus": _venus, "jupiter": _jupiter, "saturn": _saturn,
            "uranus": _uranus, "neptune": _neptune, "pluto": _pluto}
_GLOWS = {"venus": ((255, 235, 180), 0.35), "jupiter": ((240, 215, 180), 0.18),
          "saturn": ((245, 225, 170), 0.15), "uranus": ((170, 235, 240), 0.3),
          "neptune": ((110, 150, 255), 0.35)}
_TILT = -0.26     # rings in the same plane as the rocket's orbit (flight.MARS_TILT)


def draw_planet(cr, name: str, x: float, y: float, radius: float, appear: float, spin: float,
                night: bool = False):
    """Planet ``name`` at (x, y). ``appear`` (0–1) fades and grows it in; ``spin`` turns it."""
    if appear <= 0:
        return
    if name == "mars":
        m.draw_mars(cr, x, y, radius, appear, spin, night)
        return
    if name in _PROBES:
        draw_probe(cr, name, x, y, radius, appear, spin, night)
        return
    m._NIGHT = night
    try:
        r = radius * (0.7 + 0.3 * appear)
        cr.push_group()
        if name in _GLOWS:
            _glow(cr, x, y, r, *_GLOWS[name])
        if name == "saturn":
            _rings(cr, x, y, r, SATURN_RINGS, _TILT, -1)
        elif name == "uranus":
            _rings(cr, x, y, r, [(a, a + 0.02, (200, 230, 235), 0.4) for a in URANUS_RINGS], 0.2, -1,
                   squash=0.32, vertical=True)
        cr.save()
        _circle(cr, x, y, r)
        cr.clip()
        _PLANETS[name](cr, x, y, r, spin)
        if name == "saturn":
            _saturn_shadow(cr, x, y, r, _TILT)
        cr.restore()
        if name == "saturn":
            _rings(cr, x, y, r, SATURN_RINGS, _TILT, 1)
        elif name == "uranus":
            _rings(cr, x, y, r, [(a, a + 0.02, (200, 230, 235), 0.4) for a in URANUS_RINGS], 0.2, 1,
                   squash=0.32, vertical=True)
        cr.pop_group_to_source()
        cr.paint_with_alpha(appear)
    finally:
        m._NIGHT = False


# ── Near-Earth spacecraft ────────────────────────────────────────────────────
# Each is drawn round (0, 0) in units of ``size`` (the rocket's height), seen from above
# with the direction of travel up (-y), like the real craft fly: the ISS and Tiangong with
# their modules along the track and their trusses or labs across it.

#: Each craft's extent around its origin as (left, top, width, height), in ``size`` units.
CRAFT_EXTENT = {
    "iss": (-1.35, -0.95, 2.7, 1.9),
    "tiangong": (-1.0, -1.05, 2.0, 2.1),
    "hubble": (-1.0, -1.0, 2.0, 2.0),
    "starlink": (-0.25, -0.25, 0.5, 0.5),
    "kuiper": (-0.3, -0.2, 0.6, 0.4),
}


def _cylinder(cr, x0, y0, x1, y1, width, colour, dark="#6f737a", shine=0.45):
    """A module seen side on, from (x0, y0) to (x1, y1), shaded across its width."""
    length = math.hypot(x1 - x0, y1 - y0)
    if length <= 0:
        return
    cr.save()
    cr.translate(x0, y0)
    cr.rotate(math.atan2(y1 - y0, x1 - x0))
    g = cairo.LinearGradient(0, -width / 2, 0, width / 2)
    _hex_stop(g, 0, dark)
    _hex_stop(g, 0.3, colour)
    _hex_stop(g, 0.45, colour)
    _hex_stop(g, 1, dark)
    cr.rectangle(0, -width / 2, length, width)
    cr.set_source(g)
    cr.fill()
    cr.rectangle(0, -width * 0.32, length, width * 0.1)
    _rgba(cr, 255, 255, 255, shine)
    cr.fill()
    cr.restore()


def _panel(cr, x, y, w, h, cells, frame, rows=8, cols=2, mast=True):
    """A solar array blanket at (x, y), w x h, with its cell grid and a central mast."""
    cr.rectangle(x, y, w, h)
    _hex(cr, cells)
    cr.fill_preserve()
    cr.set_line_width(max(0.4, min(w, h) * 0.06))
    _hex(cr, frame)
    cr.stroke()
    cr.set_line_width(max(0.3, min(w, h) * 0.025))
    _hex(cr, frame, 0.55)
    long_side_vertical = h >= w
    for k in range(1, rows):
        if long_side_vertical:
            cr.move_to(x, y + h * k / rows)
            cr.line_to(x + w, y + h * k / rows)
        else:
            cr.move_to(x + w * k / rows, y)
            cr.line_to(x + w * k / rows, y + h)
    for k in range(1, cols):
        if long_side_vertical:
            cr.move_to(x + w * k / cols, y)
            cr.line_to(x + w * k / cols, y + h)
        else:
            cr.move_to(x, y + h * k / cols)
            cr.line_to(x + w, y + h * k / cols)
    cr.stroke()
    if mast:
        cr.set_line_width(max(0.5, min(w, h) * 0.09))
        _hex(cr, "#d8d2c4")
        if long_side_vertical:
            cr.move_to(x + w / 2, y)
            cr.line_to(x + w / 2, y + h)
        else:
            cr.move_to(x, y + h / 2)
            cr.line_to(x + w, y + h / 2)
        cr.stroke()


def _iss(cr, u):
    """The International Space Station: the integrated truss across the track with four
    pairs of gold solar wings (six carrying the newer, darker roll-out iROSA arrays) and
    white radiators, and the pressurised modules along the track: a Dragon at Harmony with
    Kibo and Columbus either side, Destiny under the truss, Unity, Zarya, Zvezda with its
    own small wings, and a Progress at the back."""
    # Solar wings at the truss's ends (P6, P4 | S4, S6), each with a blanket either side of its mast
    irosa = {(-1.1, -1), (-1.1, 1), (-0.78, -1), (0.78, 1), (1.1, -1), (1.1, 1)}
    for wx in (-1.1, -0.78, 0.78, 1.1):
        for side in (-1, 1):
            y0 = 0.07 * u if side > 0 else -0.85 * u
            _panel(cr, wx * u - 0.12 * u, y0, 0.24 * u, 0.78 * u, "#b5823f", "#6b4a20", rows=14)
            if (wx, side) in irosa:
                iy0 = 0.13 * u if side > 0 else -0.6 * u
                _panel(cr, wx * u - 0.055 * u, iy0, 0.11 * u, 0.47 * u, "#27324a", "#9aa3b0", rows=9,
                       mast=False)
    # Photovoltaic radiators beside each wing pair, and the big main radiators inboard
    for wx in (-0.94, 0.94):
        cr.rectangle(wx * u - 0.03 * u, 0.06 * u, 0.06 * u, 0.24 * u)
        _hex(cr, "#eef0f2")
        cr.fill()
    for rx in (-0.42, -0.34, 0.34, 0.42):
        cr.rectangle(rx * u - 0.035 * u, 0.06 * u, 0.07 * u, 0.5 * u)
        _hex(cr, "#f2f3f5")
        cr.fill_preserve()
        cr.set_line_width(max(0.3, 0.006 * u))
        _hex(cr, "#9aa1ab")
        cr.stroke()
    # The truss, with its lattice
    cr.rectangle(-1.0 * u, -0.035 * u, 2.0 * u, 0.07 * u)
    _hex(cr, "#b7bcc4")
    cr.fill()
    cr.set_line_width(max(0.3, 0.008 * u))
    _hex(cr, "#6c727c")
    x = -1.0 * u
    while x < 1.0 * u:
        cr.move_to(x, -0.035 * u)
        cr.line_to(x + 0.035 * u, 0.035 * u)
        cr.line_to(x + 0.07 * u, -0.035 * u)
        x += 0.07 * u
    cr.stroke()
    for jx in (-0.62, 0.62):                       # the rotary joints
        cr.rectangle(jx * u - 0.03 * u, -0.05 * u, 0.06 * u, 0.1 * u)
        _hex(cr, "#8b9099")
        cr.fill()

    white, beige = "#ece9e1", "#dcd4c2"
    w = 0.1 * u
    # Kibo (with its exposed platform) and Columbus off Harmony's sides
    _cylinder(cr, -0.05 * u, -0.36 * u, -0.3 * u, -0.36 * u, w, white)
    cr.rectangle(-0.42 * u, -0.4 * u, 0.12 * u, 0.08 * u)
    _hex(cr, "#c9c2b0")
    cr.fill()
    _cylinder(cr, 0.05 * u, -0.36 * u, 0.2 * u, -0.36 * u, w * 0.95, white)
    # The modules along the track, front to back
    _cylinder(cr, 0, -0.52 * u, 0, -0.27 * u, w, white)          # Harmony
    _cylinder(cr, 0, -0.27 * u, 0, 0.06 * u, w, white)           # Destiny (the truss sits on it)
    _cylinder(cr, 0, 0.06 * u, 0, 0.2 * u, w * 1.05, beige)      # Unity
    _cylinder(cr, 0, 0.2 * u, 0, 0.5 * u, w * 0.95, beige)       # Zarya
    _cylinder(cr, 0.04 * u, 0.42 * u, 0.24 * u, 0.42 * u, w * 0.9, beige)   # Nauka
    _cylinder(cr, 0, 0.5 * u, 0, 0.8 * u, w * 1.05, "#d7d3c3")   # Zvezda
    for side in (-1, 1):                                          # Zvezda's wings
        x0 = 0.07 * u if side > 0 else -0.42 * u
        _panel(cr, x0, 0.66 * u, 0.35 * u, 0.07 * u, "#2f3d63", "#8f99aa", rows=6, mast=False)
    # Progress at the back, with its small wings
    _cylinder(cr, 0, 0.8 * u, 0, 0.92 * u, w * 0.8, "#9aa07e", "#4c5040")
    for side in (-1, 1):
        x0 = 0.04 * u if side > 0 else -0.2 * u
        _panel(cr, x0, 0.86 * u, 0.16 * u, 0.04 * u, "#2f3d63", "#8f99aa", rows=3, mast=False)
    # Crew Dragon docked at the front: white capsule with its black-edged trunk behind the nose
    _cylinder(cr, 0, -0.52 * u, 0, -0.6 * u, w * 0.9, "#f7f7f5")
    cr.move_to(-0.045 * u, -0.6 * u)
    cr.line_to(0.045 * u, -0.6 * u)
    cr.line_to(0.025 * u, -0.66 * u)
    cr.line_to(-0.025 * u, -0.66 * u)
    cr.close_path()
    _hex(cr, "#f7f7f5")
    cr.fill()


def _tiangong(cr, u):
    """China's Tiangong: the Tianhe core along the track (Shenzhou at the front, Tianzhou at
    the back), with the Wentian and Mengtian laboratories across the front forming the T,
    each carrying a pair of long flexible solar wings at its outer end, and Tianhe's own
    smaller pair of wings."""
    cells, frame = "#2a3a6e", "#c9a35a"
    # Lab wings, long and slender, standing out fore and aft of each lab's end
    for lx in (-0.72, 0.72):
        for side in (-1, 1):
            y0 = -0.98 * u if side < 0 else -0.12 * u
            _panel(cr, lx * u - 0.09 * u, y0, 0.18 * u, 0.7 * u, cells, frame, rows=14)
    # Tianhe's wings, across the track
    for side in (-1, 1):
        x0 = 0.1 * u if side > 0 else -0.5 * u
        _panel(cr, x0, 0.42 * u, 0.4 * u, 0.1 * u, cells, frame, rows=8)
    white = "#e4e6e9"
    # The labs, end to end across the front node
    _cylinder(cr, -0.07 * u, -0.2 * u, -0.74 * u, -0.2 * u, 0.14 * u, white)
    _cylinder(cr, 0.07 * u, -0.2 * u, 0.74 * u, -0.2 * u, 0.14 * u, white)
    # Tianhe: the node, the narrow forward section, the wider living quarters
    _circle(cr, 0, -0.2 * u, 0.09 * u)
    _hex(cr, "#d2d5da")
    cr.fill()
    _cylinder(cr, 0, -0.12 * u, 0, 0.2 * u, 0.12 * u, white)
    _cylinder(cr, 0, 0.2 * u, 0, 0.62 * u, 0.16 * u, white)
    # Shenzhou at the front and Tianzhou behind, each with a pair of wings
    _cylinder(cr, 0, -0.29 * u, 0, -0.5 * u, 0.09 * u, "#cfcabb", "#66625a")
    for side in (-1, 1):
        x0 = 0.05 * u if side > 0 else -0.25 * u
        _panel(cr, x0, -0.44 * u, 0.2 * u, 0.05 * u, cells, frame, rows=4, mast=False)
    _cylinder(cr, 0, 0.62 * u, 0, 0.86 * u, 0.14 * u, "#e7e4dc")
    for side in (-1, 1):
        x0 = 0.08 * u if side > 0 else -0.36 * u
        _panel(cr, x0, 0.76 * u, 0.28 * u, 0.06 * u, cells, frame, rows=5, mast=False)


def _hubble(cr, u):
    """The Hubble Space Telescope across the track: a foil-wrapped tube, aperture door open
    at the front, two rigid solar arrays standing out to either side of its middle and the
    two high-gain antennas on their booms."""
    L, R = 0.66 * u, 0.2 * u                 # half length, radius
    # Solar arrays on their masts
    for side in (-1, 1):
        cr.set_line_width(max(0.5, 0.02 * u))
        _hex(cr, "#9ba1aa")
        cr.move_to(0.05 * u, side * R)
        cr.line_to(0.05 * u, side * 0.3 * u)
        cr.stroke()
        y0 = 0.3 * u if side > 0 else -0.95 * u
        _panel(cr, -0.08 * u, y0, 0.26 * u, 0.65 * u, "#2d2f66", "#b28c4a", rows=10, mast=False)
    # High-gain antenna booms and dishes
    for side in (-1, 1):
        cr.set_line_width(max(0.5, 0.015 * u))
        _hex(cr, "#9ba1aa")
        cr.move_to(-0.2 * u, side * R)
        cr.line_to(-0.2 * u, side * 0.36 * u)
        cr.stroke()
        cr.new_path()
        _ellipse(cr, -0.2 * u, side * 0.38 * u, 0.07 * u, 0.035 * u)
        _hex(cr, "#e3e5e8")
        cr.fill()
    # The tube: the light shield and forward shell, then the wider aft shroud
    _cylinder(cr, -L, 0, 0.25 * u, 0, 2 * R, "#d9dce1", "#7b8089", 0.5)
    _cylinder(cr, 0.25 * u, 0, L, 0, 2.3 * R, "#c4c8ce", "#6d727b", 0.4)
    cr.set_line_width(max(0.3, 0.008 * u))
    _hex(cr, "#8c9199")
    for bx in (-0.4, -0.15, 0.25, 0.45):     # panel seams and the shroud's foil patches
        cr.move_to(bx * u, -R)
        cr.line_to(bx * u, R)
    cr.stroke()
    for px, py in ((-0.3, -0.08), (0.35, 0.1), (0.52, -0.06)):
        cr.rectangle(px * u, py * u, 0.07 * u, 0.06 * u)
        _hex(cr, "#a7abb2", 0.8)
        cr.fill()
    # The aperture door, swung open at the front
    cr.save()
    cr.translate(-L, -R)
    cr.rotate(-0.5)
    cr.rectangle(-0.05 * u, -0.4 * u, 0.05 * u, 0.4 * u)
    _hex(cr, "#c9ccd2")
    cr.fill_preserve()
    cr.set_line_width(max(0.3, 0.01 * u))
    _hex(cr, "#7b8089")
    cr.stroke()
    cr.restore()
    cr.new_path()
    _ellipse(cr, -L, 0, 0.03 * u, R * 0.95)
    _hex(cr, "#15171c")
    cr.fill()


def _starlink(cr, u):
    """A Starlink satellite: the flat chassis, its Earth-facing side tiled with phased-array
    antennas, and the single long solar array on its arm, about three times as long as it is
    wide."""
    cr.set_line_width(max(0.4, 0.01 * u))
    _hex(cr, "#9aa1ab")
    cr.move_to(0, 0.08 * u)
    cr.line_to(0, -0.02 * u)
    cr.stroke()
    _panel(cr, -0.055 * u, -0.24 * u, 0.11 * u, 0.22 * u, "#1f2a4a", "#7c8697", rows=9, cols=3, mast=False)
    cr.rectangle(-0.075 * u, 0.08 * u, 0.15 * u, 0.15 * u)
    _hex(cr, "#c9ccd1")
    cr.fill_preserve()
    cr.set_line_width(max(0.3, 0.008 * u))
    _hex(cr, "#6d737c")
    cr.stroke()
    for k in range(4):                            # the phased-array antennas
        cr.rectangle((-0.062 + (k % 2) * 0.064) * u, (0.093 + (k // 2) * 0.064) * u, 0.06 * u, 0.06 * u)
        _hex(cr, "#2f333b")
        cr.fill()


def _kuiper(cr, u):
    """An Amazon Kuiper satellite: a compact bus whose Earth-facing side carries the flat
    phased-array antennas, with a solar wing out to either side."""
    for side in (-1, 1):
        cr.set_line_width(max(0.4, 0.012 * u))
        _hex(cr, "#9aa1ab")
        cr.move_to(side * 0.06 * u, 0)
        cr.line_to(side * 0.09 * u, 0)
        cr.stroke()
        x0 = 0.09 * u if side > 0 else -0.28 * u
        _panel(cr, x0, -0.06 * u, 0.19 * u, 0.12 * u, "#1c2540", "#8d96a6", rows=6, cols=3, mast=False)
    cr.rectangle(-0.07 * u, -0.13 * u, 0.14 * u, 0.26 * u)
    _hex(cr, "#d9dbdf")
    cr.fill_preserve()
    cr.set_line_width(max(0.3, 0.008 * u))
    _hex(cr, "#7d838c")
    cr.stroke()
    for ay in (-0.1, 0.01):                      # the antenna panels
        cr.rectangle(-0.05 * u, ay * u, 0.1 * u, 0.08 * u)
        _hex(cr, "#3b3f47")
        cr.fill()


_CRAFT = {"iss": _iss, "tiangong": _tiangong, "hubble": _hubble, "starlink": _starlink, "kuiper": _kuiper}


def draw_craft(cr, name: str, x: float, y: float, size: float, night: bool = False, glint: float = 0.0):
    """Spacecraft ``name`` centred at (x, y), ``size`` being the rocket's height. ``glint``
    (0–1) adds a flash of reflected sunlight."""
    m._NIGHT = night
    try:
        cr.save()
        cr.translate(x, y)
        _CRAFT[name](cr, size)
        if glint > 0:
            g = cairo.RadialGradient(0, 0, 0, 0, 0, 0.5 * size)
            _stop(g, 0, 255, 255, 250, 0.8 * glint)
            _stop(g, 1, 255, 255, 250, 0)
            _circle(cr, 0, 0, 0.5 * size)
            cr.set_source(g)
            cr.fill()
        cr.restore()
    finally:
        m._NIGHT = False


# ── Sky Calendar events (``skyshow``) ────────────────────────────────────────

def draw_meteor(cr, meteor, night: bool = False, light: bool = False):
    """A meteor: a bright head with a tapering trail behind it. ``light`` draws it dark, for
    light themes (like the moon view's stars)."""
    m._NIGHT = night
    try:
        b = meteor.brightness
        if b <= 0:
            return
        head_rgb, mid_rgb, tail_rgb = (((40, 60, 110), (60, 80, 140), (90, 110, 170)) if light else
                                       ((255, 252, 240), (210, 225, 255), (160, 190, 255)))
        ux, uy = math.cos(meteor.angle), math.sin(meteor.angle)
        tx, ty = meteor.x - ux * meteor.length, meteor.y - uy * meteor.length
        nx, ny = -uy, ux
        width = 1.6 + 1.4 * b
        trail = cairo.LinearGradient(meteor.x, meteor.y, tx, ty)
        _stop(trail, 0, *head_rgb, 0.95 * b)
        _stop(trail, 0.25, *mid_rgb, 0.55 * b)
        _stop(trail, 1, *tail_rgb, 0)
        cr.move_to(meteor.x + nx * width / 2, meteor.y + ny * width / 2)
        cr.line_to(tx, ty)
        cr.line_to(meteor.x - nx * width / 2, meteor.y - ny * width / 2)
        cr.close_path()
        cr.set_source(trail)
        cr.fill()
        head = cairo.RadialGradient(meteor.x, meteor.y, 0, meteor.x, meteor.y, 5 * b + 2)
        _stop(head, 0, *head_rgb, b)
        _stop(head, 1, *head_rgb, 0)
        _circle(cr, meteor.x, meteor.y, 5 * b + 2)
        cr.set_source(head)
        cr.fill()
    finally:
        m._NIGHT = False


def draw_sun(cr, x: float, y: float, r: float, eclipse, night: bool = False, reach: float = 2.4):
    """The Sun at (x, y), radius ``r``, during a solar eclipse (a ``skyshow.SolarEclipse``),
    drawn behind the Moon: its glare dims as it is covered, and near totality the pearly
    corona shows. An annular eclipse leaves a bright ring round the Moon. Nothing is drawn
    beyond ``reach`` Sun radii from the centre, so it fades out inside a small space instead
    of being cut off at its edges."""
    if eclipse.appear <= 0:
        return
    previous = m._NIGHT
    m._NIGHT = night
    try:
        cr.push_group()
        covered = eclipse.covered
        glare_r = max(1.1, min(2.4, reach))
        glare = cairo.RadialGradient(x, y, r * 0.9, x, y, r * glare_r)
        _stop(glare, 0, 255, 226, 150, 0.6 * (1 - covered) ** 1.5)
        _stop(glare, 1, 255, 226, 150, 0)
        _circle(cr, x, y, r * glare_r)
        cr.set_source(glare)
        cr.fill()
        corona = max(0.0, (covered - 0.96) / 0.04) if eclipse.moon >= 1 else 0.0
        if corona > 0:
            corona_r = max(1.1, min(2.0, reach))
            halo = cairo.RadialGradient(x, y, r * 0.95, x, y, r * corona_r)
            _stop(halo, 0, 245, 248, 255, 0.9 * corona)
            _stop(halo, 0.35, 215, 228, 255, 0.4 * corona)
            _stop(halo, 1, 200, 215, 255, 0)
            _circle(cr, x, y, r * corona_r)
            fit = (corona_r - 1) / 1.0              # streamers shrink to stay inside the reach
            cr.set_source(halo)
            cr.fill()
            for k, (streamer, width) in enumerate(((1.0, 0.16), (0.6, 0.1), (0.85, 0.14), (0.5, 0.09),
                                                   (0.95, 0.15), (0.55, 0.1), (0.75, 0.12))):   # streamers
                a = k * TAU / 7 + 0.4 + 0.25 * math.sin(k * 2.3)
                tip = 1 + streamer * fit * 0.95
                ca, sa = math.cos(a), math.sin(a)
                ray = cairo.LinearGradient(x + ca * r * 0.98, y + sa * r * 0.98, x + ca * r * tip, y + sa * r * tip)
                _stop(ray, 0, 240, 244, 255, 0.5 * corona)
                _stop(ray, 1, 240, 244, 255, 0)
                half = width * 0.55
                cr.move_to(x + math.cos(a - half) * r * 0.98, y + math.sin(a - half) * r * 0.98)
                cr.line_to(x + ca * r * tip, y + sa * r * tip)
                cr.line_to(x + math.cos(a + half) * r * 0.98, y + math.sin(a + half) * r * 0.98)
                cr.close_path()
                cr.set_source(ray)
                cr.fill()
        disc = cairo.RadialGradient(x, y, 0, x, y, r)
        _hex_stop(disc, 0, "#fffdf0")
        _hex_stop(disc, 0.7, "#ffe58a")
        _hex_stop(disc, 1, "#f6a93b")
        _circle(cr, x, y, r)
        cr.set_source(disc)
        cr.fill()
        cr.pop_group_to_source()
        cr.paint_with_alpha(eclipse.appear)
    finally:
        m._NIGHT = previous


def draw_solar_eclipse(cr, x: float, y: float, r: float, eclipse, night: bool = False):
    """The Sun with the Moon in front, on its own (the app draws the Sun behind its animated
    Moon instead; see ``moonart.draw``)."""
    if eclipse.appear <= 0:
        return
    draw_sun(cr, x, y, r, eclipse, night)
    previous = m._NIGHT
    m._NIGHT = night
    try:
        _circle(cr, x + eclipse.dx * r, y + eclipse.dy * r, eclipse.moon * r)
        _rgba(cr, 14, 15, 20, eclipse.appear)
        cr.fill()
    finally:
        m._NIGHT = previous
