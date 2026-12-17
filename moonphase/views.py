"""Cairo pictures for the cards the web dashboard draws on a canvas.

Each one is a desktop reading of that view: the orrery can be dragged and zoomed,
the tide curve scrubbed, the radiant sketched from the shower's guide stars, and the
near-Earth rings spread with the same anchors as the web picture. Night mode stays
in reds and greys.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone

import gi

gi.require_version("Gtk", "4.0")
from gi.repository import Gtk  # noqa: E402

from . import astro, orbits, passes
from .widgets import PALETTE, CairoWidget

_PLANETS = (
    ("Mercury", astro.MERCURY, (0.75, 0.72, 0.68)),
    ("Venus", astro.VENUS, (0.86, 0.75, 0.45)),
    ("Earth", astro.EARTH, (0.35, 0.62, 0.95)),
    ("Mars", astro.MARS, (0.80, 0.38, 0.28)),
    ("Jupiter", astro.JUPITER, (0.86, 0.72, 0.48)),
    ("Saturn", astro.SATURN, (0.86, 0.78, 0.52)),
    ("Uranus", astro.URANUS, (0.55, 0.78, 0.82)),
    ("Neptune", astro.NEPTUNE, (0.32, 0.45, 0.86)),
    ("Pluto", astro.PLUTO, (0.72, 0.62, 0.55)),
)
_INNER = {"Mercury", "Venus", "Earth", "Mars"}


def _ink():
    if PALETTE.get("night"):
        return (0.85, 0.35, 0.35)
    return PALETTE.get("chart", (0.21, 0.52, 0.89))


def _dim():
    if PALETTE.get("night"):
        return (0.45, 0.18, 0.18)
    return (0.45, 0.55, 0.65) if not PALETTE.get("light") else (0.25, 0.35, 0.48)


class Orrery(CairoWidget):
    """Angled or top-down solar system. Drag rotates, the scroll wheel zooms."""

    def __init__(self):
        super().__init__(-1, 240)
        self.set_hexpand(True)
        self.when = datetime.now(timezone.utc)
        self.angle = 0.3
        self.zoom = 1.0
        self.inner = True
        self.angled = True
        self.selected = "Earth"
        drag = Gtk.GestureDrag()
        drag.connect("drag-begin", lambda *_: setattr(self, "_last_drag", 0.0))
        drag.connect("drag-update", self._on_drag)
        drag.connect("drag-end", lambda *_: setattr(self, "_last_drag", 0.0))
        self.add_controller(drag)
        scroll = Gtk.EventControllerScroll.new(Gtk.EventControllerScrollFlags.VERTICAL)
        scroll.connect("scroll", self._on_scroll)
        self.add_controller(scroll)
        click = Gtk.GestureClick()
        click.connect("released", self._on_click)
        self.add_controller(click)
        self._last_drag = 0.0
        self._dots: list[tuple[str, float, float]] = []

    def advance(self, days: float):
        self.when = self.when + timedelta(days=days)
        self.queue_draw()

    def _on_drag(self, _gesture, offset_x, _offset_y):
        self.angle += (offset_x - self._last_drag) * 0.01
        self._last_drag = offset_x
        self.queue_draw()

    def _on_scroll(self, _controller, _dx, dy):
        self.zoom = min(4.0, max(0.6, self.zoom * (0.9 if dy > 0 else 1.1)))
        self.queue_draw()
        return True

    def _on_click(self, _gesture, _n, x, y):
        if not self._dots:
            return
        nearest = min(self._dots, key=lambda dot: (dot[1] - x) ** 2 + (dot[2] - y) ** 2)
        if (nearest[1] - x) ** 2 + (nearest[2] - y) ** 2 <= 28 ** 2:
            self.selected = nearest[0]
            self.queue_draw()

    def draw(self, cr, w, h):
        self._dots = []
        bodies = [row for row in _PLANETS if not self.inner or row[0] in _INNER]
        placed = []
        max_r = 0.2
        for name, planet, color in bodies:
            x, y, z = planet.heliocentric_position(self.when)
            radius = math.sqrt(x * x + y * y + z * z)
            if not self.inner and radius > 0:
                factor = math.log10(radius + 0.25) / radius
                x, y, z = x * factor, y * factor, z * factor
            ca, sa = math.cos(self.angle), math.sin(self.angle)
            xr, yr = x * ca - y * sa, x * sa + y * ca
            if self.angled:
                tilt = 0.78
                yr = yr * math.cos(tilt) - z * math.sin(tilt)
            placed.append((name, xr, yr, color))
            max_r = max(max_r, math.hypot(xr, yr))
        scale = (min(w, h) * 0.42 / max_r) * self.zoom
        cx, cy = w / 2, h / 2 + 6
        ink = _dim()
        cr.set_source_rgba(*ink, 0.35)
        cr.set_line_width(1)
        for name, xr, yr, _color in placed:
            cr.arc(cx, cy, max(2, math.hypot(xr, yr) * scale), 0, math.tau)
            cr.stroke()
        # The Sun.
        cr.arc(cx, cy, 5, 0, math.tau)
        cr.set_source_rgb(*( (0.85, 0.35, 0.3) if PALETTE.get("night") else (0.95, 0.78, 0.35)))
        cr.fill()
        for name, xr, yr, color in placed:
            px, py = cx + xr * scale, cy - yr * scale
            self._dots.append((name, px, py))
            if PALETTE.get("night"):
                color = (0.9, 0.4, 0.35) if name == self.selected else (0.7, 0.3, 0.3)
            cr.arc(px, py, 7 if name == self.selected else 4, 0, math.tau)
            cr.set_source_rgb(*color)
            cr.fill()


class Series(CairoWidget):
    """A row of Kp bars, or a log-scale sparkline of X-ray flux."""

    def __init__(self, kind: str):
        super().__init__(-1, 72)
        self.set_hexpand(True)
        self.kind = kind
        self.kp: list[dict] = []
        self.flux: list[float] = []

    def draw(self, cr, w, h):
        ink = _ink()
        if self.kind == "kp" and self.kp:
            n = len(self.kp)
            gap = 2
            bw = max(1, (w - gap * (n - 1)) / n)
            for i, point in enumerate(self.kp):
                try:
                    value = float(point.get("kp") or 0)
                except (TypeError, ValueError):
                    value = 0
                bh = max(1, (h - 8) * min(value, 9) / 9)
                cr.rectangle(i * (bw + gap), h - 4 - bh, bw, bh)
                if PALETTE.get("night"):
                    cr.set_source_rgba(0.85, 0.3, 0.3, 0.45 + 0.55 * min(value, 9) / 9)
                elif value >= 5:
                    cr.set_source_rgb(0.85, 0.25, 0.22)
                elif value >= 4:
                    cr.set_source_rgb(0.9, 0.6, 0.15)
                else:
                    cr.set_source_rgba(*ink, 0.85)
                cr.fill()
                if point.get("current"):
                    cr.rectangle(i * (bw + gap), 2, bw, 2)
                    cr.set_source_rgb(*ink)
                    cr.fill()
            return
        if self.kind == "flux" and len(self.flux) > 1:
            logs = [math.log10(max(v, 1e-9)) for v in self.flux]
            lo, hi = min(logs), max(logs)
            span = hi - lo or 1
            cr.set_source_rgb(*ink)
            cr.set_line_width(1.6)
            cr.move_to(0, h - 6 - (logs[0] - lo) / span * (h - 12))
            for i, value in enumerate(logs[1:], start=1):
                x = w * i / (len(logs) - 1)
                y = h - 6 - (value - lo) / span * (h - 12)
                cr.line_to(x, y)
            cr.stroke()


class TideCurve(CairoWidget):
    """The equilibrium tidal index across the current lunar month."""

    def __init__(self):
        super().__init__(-1, 120)
        self.set_hexpand(True)
        self.samples: list[float] = []
        self.index = 0

    def draw(self, cr, w, h):
        if len(self.samples) < 2:
            return
        lo, hi = min(self.samples), max(self.samples)
        span = hi - lo or 1
        ink = _ink()
        cr.set_source_rgba(*ink, 0.9)
        cr.set_line_width(1.8)
        def xy(i, value):
            return w * i / (len(self.samples) - 1), h - 8 - (value - lo) / span * (h - 16)
        cr.move_to(*xy(0, self.samples[0]))
        for i, value in enumerate(self.samples[1:], start=1):
            cr.line_to(*xy(i, value))
        cr.stroke()
        x, y = xy(max(0, min(self.index, len(self.samples) - 1)), self.samples[self.index])
        cr.arc(x, y, 4, 0, math.tau)
        cr.set_source_rgb(*ink)
        cr.fill()


class RadiantSky(CairoWidget):
    """Guide stars around a shower's radiant. Streaks point back toward it."""

    def __init__(self):
        super().__init__(-1, 180)
        self.set_hexpand(True)
        self.stars: list[dict] = []
        self.ra = 0.0
        self.dec = 0.0
        self.zhr = 0

    def draw(self, cr, w, h):
        if not self.stars and not self.ra and not self.dec:
            return
        cx, cy = w / 2, h / 2
        scale = min(w, h) / 90
        ink = _ink()
        cr.set_source_rgba(*_dim(), 0.5)
        cr.arc(cx, cy, min(w, h) * 0.42, 0, math.tau)
        cr.stroke()
        cos_dec = math.cos(math.radians(self.dec)) or 1
        for star in self.stars:
            try:
                ra, dec, mag = float(star["raDeg"]), float(star["decDeg"]), float(star.get("magnitude") or 2)
            except (KeyError, TypeError, ValueError):
                continue
            dra = ((ra - self.ra + 540) % 360) - 180
            dx = dra * cos_dec * scale
            dy = (dec - self.dec) * scale
            radius = max(1.2, 3.4 - mag)
            if PALETTE.get("night"):
                star_rgb = (0.9, 0.45, 0.4)
            elif PALETTE.get("light"):
                star_rgb = (0.12, 0.16, 0.28)
            else:
                star_rgb = (0.95, 0.95, 0.9)
            cr.arc(cx + dx, cy - dy, radius, 0, math.tau)
            cr.set_source_rgba(*star_rgb, 0.95)
            cr.fill()
        streaks = 4 if self.zhr >= 80 else 2 if self.zhr else 0
        cr.set_source_rgba(*ink, 0.7)
        cr.set_line_width(1.2)
        for i in range(streaks):
            ang = i * 1.7
            cr.move_to(cx + math.cos(ang) * 18, cy + math.sin(ang) * 18)
            cr.line_to(cx + math.cos(ang) * 46, cy + math.sin(ang) * 46)
            cr.stroke()
        cr.arc(cx, cy, 5, 0, math.tau)
        cr.set_source_rgb(*ink)
        cr.stroke()


class ApproachSketch(CairoWidget):
    """Earth, the Moon's orbit, and a close approach at its published miss distance."""

    def __init__(self):
        super().__init__(-1, 160)
        self.set_hexpand(True)
        self.distance_ld = 5.0
        self.name = ""

    def draw(self, cr, w, h):
        cx, cy = w * 0.38, h / 2
        earth = min(w, h) * 0.08
        moon = min(w, h) * 0.28
        ink = _ink()
        cr.set_source_rgba(*ink, 0.35)
        cr.arc(cx, cy, moon, 0, math.tau)
        cr.stroke()
        cr.arc(cx, cy, earth, 0, math.tau)
        cr.set_source_rgb(*((0.75, 0.3, 0.28) if PALETTE.get("night") else (0.35, 0.55, 0.85)))
        cr.fill()
        cr.arc(cx + moon, cy, 3, 0, math.tau)
        cr.set_source_rgb(*ink)
        cr.fill()
        reach = min(w * 0.9, cx + moon + 24 + min(self.distance_ld, 30) * 6)
        cr.arc(reach, cy, 4, 0, math.tau)
        cr.set_source_rgb(*( (0.95, 0.45, 0.35) if PALETTE.get("night") else (0.95, 0.55, 0.25)))
        cr.fill()


class OrbitRings(CairoWidget):
    """Stations and the two constellation shells around a schematic Earth."""

    def __init__(self):
        super().__init__(-1, 180)
        self.set_hexpand(True)
        self.bodies: list[tuple[str, float]] = []
        self.angle = 0.4
        drag = Gtk.GestureDrag()
        drag.connect("drag-begin", lambda *_: setattr(self, "_last", 0.0))
        drag.connect("drag-update", self._on_drag)
        drag.connect("drag-end", lambda *_: setattr(self, "_last", 0.0))
        self.add_controller(drag)
        self._last = 0.0

    def _on_drag(self, _gesture, offset_x, _offset_y):
        self.angle += (offset_x - self._last) * 0.01
        self._last = offset_x
        self.queue_draw()

    def draw(self, cr, w, h):
        cx, cy = w / 2, h / 2
        earth = min(w, h) * 0.16
        cr.arc(cx, cy, earth, 0, math.tau)
        cr.set_source_rgb(*((0.55, 0.22, 0.2) if PALETTE.get("night") else (0.25, 0.45, 0.75)))
        cr.fill()
        ink = _ink()
        for i, (name, alt) in enumerate(self.bodies):
            if alt <= 0:
                continue
            radius = earth * orbits.visual_radius(alt) / 1.56
            cr.arc(cx, cy, radius, 0, math.tau)
            cr.set_source_rgba(*ink, 0.45)
            cr.set_line_width(1)
            cr.stroke()
            ang = self.angle + i * 1.3
            cr.arc(cx + math.cos(ang) * radius, cy + math.sin(ang) * radius * 0.35, 3.5, 0, math.tau)
            cr.set_source_rgb(*ink)
            cr.fill()


_TRACK = {
    "iss": (0.20, 0.75, 0.95),
    "tiangong": (0.95, 0.62, 0.25),
    "hubble": (0.72, 0.55, 0.95),
}


def _track_rgb(key: str):
    if PALETTE.get("night"):
        return (0.85, 0.35, 0.32)
    return _TRACK.get(key, _ink())


class GroundMap(CairoWidget):
    """Equirectangular ground tracks. Coastlines are the Natural Earth 1:110m outline."""

    def __init__(self):
        super().__init__(-1, 180)
        self.set_hexpand(True)
        self.tracks: dict = {}
        self.now: dict = {}
        self.observer: tuple[float, float] | None = None

    def draw(self, cr, w, h):
        def xy(lon, lat):
            return (lon + 180) / 360 * w, (90 - lat) / 180 * h

        cr.set_source_rgba(*_dim(), 0.35)
        rings = passes.land_rings()
        for ring in rings:
            if len(ring) < 2:
                continue
            x, y = xy(*ring[0])
            cr.move_to(x, y)
            for lon, lat in ring[1:]:
                cr.line_to(*xy(lon, lat))
            cr.stroke()
        for key, segments in self.tracks.items():
            cr.set_source_rgb(*_track_rgb(key))
            cr.set_line_width(1.6)
            for segment in segments:
                if len(segment) < 2:
                    continue
                cr.move_to(*xy(*segment[0]))
                for lon, lat in segment[1:]:
                    cr.line_to(*xy(lon, lat))
                cr.stroke()
            if key in self.now:
                lat, lon = self.now[key]
                cr.arc(*xy(lon, lat), 3.2, 0, math.tau)
                cr.fill()
        if self.observer:
            cr.arc(*xy(self.observer[1], self.observer[0]), 3, 0, math.tau)
            cr.set_source_rgb(*_ink())
            cr.stroke()


class ZenithCompass(CairoWidget):
    """North-up dial. The centre is the zenith; the rim is the horizon."""

    def __init__(self):
        super().__init__(-1, 180)
        self.set_hexpand(True)
        self.look: dict = {}
        self.arc: list = []

    def draw(self, cr, w, h):
        cx, cy = w / 2, h / 2
        radius = min(w, h) * 0.42
        ink = _ink()
        cr.set_source_rgba(*ink, 0.45)
        cr.set_line_width(1)
        for ring, label_el in ((1.0, 0), (2 / 3, 30), (1 / 3, 60)):
            cr.arc(cx, cy, radius * ring, 0, math.tau)
            cr.stroke()
        cr.move_to(cx, cy - radius)
        cr.line_to(cx, cy - radius + 8)
        cr.stroke()
        cr.select_font_face("sans-serif")
        cr.set_font_size(11)
        cr.move_to(cx - 4, cy - radius - 4)
        cr.show_text("N")

        def place(az, el):
            reach = radius * max(0, min(1, (90 - el) / 90))
            rad = math.radians(az - 90)
            return cx + math.cos(rad) * reach, cy + math.sin(rad) * reach

        if len(self.arc) > 1:
            cr.set_source_rgba(*ink, 0.8)
            cr.set_line_width(1.4)
            cr.move_to(*place(*self.arc[0]))
            for az, el in self.arc[1:]:
                cr.line_to(*place(az, el))
            cr.stroke()
        for key, look in self.look.items():
            if look.el < 0:
                continue
            cr.arc(*place(look.az, look.el), 4, 0, math.tau)
            cr.set_source_rgb(*_track_rgb(key))
            cr.fill()
