"""Custom Cairo-drawn widgets: the moon graphic and the history chart."""

from __future__ import annotations

import math
from datetime import date, datetime

import cairo
import gi

from . import flight, i18n, moonart, skyevents, skyshow, spaceart

gi.require_version("Gtk", "4.0")
gi.require_version("Graphene", "1.0")
from gi.repository import Gdk, GLib, Graphene, Gtk  # noqa: E402

TAU = 2 * math.pi

DEFAULT_MOON_RGB = (0.93, 0.86, 0.62)
DEFAULT_CHART_RGB = (0.21, 0.52, 0.89)
DEFAULT_GLOW = (240 / 255, 230 / 255, 140 / 255, 0.5)
# Colours the current theme gives the phase strip, the history chart and the animated moon
# ("light" switches the moon's stars to dark ones, "glow" is its halo).
PALETTE = {"moon": DEFAULT_MOON_RGB, "chart": DEFAULT_CHART_RGB, "light": False, "glow": DEFAULT_GLOW,
           "night": False}


class CairoWidget(Gtk.Widget):
    """Widget drawn with pycairo.

    Draws into an in-memory image surface and hands GTK a texture, so it
    works without the optional ``python3-gi-cairo`` bridge.
    """

    def __init__(self, width: int = -1, height: int = -1):
        super().__init__()
        self.set_size_request(width, height)

    def do_snapshot(self, snapshot):
        w, h = self.get_width(), self.get_height()
        if w <= 0 or h <= 0:
            return
        scale = max(1, self.get_scale_factor())
        surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, w * scale, h * scale)
        cr = cairo.Context(surf)
        cr.scale(scale, scale)
        self.draw(cr, w, h)
        surf.flush()
        tex = Gdk.MemoryTexture.new(w * scale, h * scale, Gdk.MemoryFormat.B8G8R8A8_PREMULTIPLIED,
                                    GLib.Bytes.new(bytes(surf.get_data())), surf.get_stride())
        rect = Graphene.Rect()
        rect.init(0, 0, w, h)
        snapshot.append_texture(tex, rect)

    def draw(self, cr, w, h):
        raise NotImplementedError


class MoonView(CairoWidget):
    """The web dashboard's animated moon (see ``moonart``): a turning moon with the
    current phase, a halo, drifting stars and a rocket landing at a moon base.

    Animates on the frame clock at about 30 fps while it is on screen, and shows a
    still frame when the desktop has animations turned off.

    With a ``FlightLayer`` attached, the rocket now and then keeps going when its landing
    loop takes it up and away from the moon, tours the whole window (see ``flight``) and
    comes back to land. The loop waits for it, and the pad stays empty meanwhile."""

    FRAME_MS = 33

    def __init__(self, height: int = 200):
        super().__init__(240, height)
        self.set_hexpand(True)
        self.phase = 0.0
        self._now = moonart.STILL_FRAME_MS
        self._last = 0.0
        self._tick_id = 0
        # Window tours
        self.tours_enabled = True
        # The Flybys switches: planet trips, near-Earth passes and sky events (all on by default)
        self.flybys = {"planets": True, "satellites": True, "sky": True}
        self._layer: FlightLayer | None = None
        self._viewport: Gtk.Widget | None = None
        self._schedule = flight.Schedule()
        self._home_ms = 0.0          # time spent with the rocket at home, for the schedule
        self._loop_offset = 0.0      # landing-loop clock = now - offset while at home
        self._tour: flight.Tour | flight.TowerTrip | flight.PlanetTrip | None = None
        self.force_kind: str | None = None     # tests and demos: "tour", "tower" or a planet next
        # Spacecraft passes, on their own schedule (in ms of animation)
        self._pass: flight.CraftPass | None = None
        self._pass_start = 0.0
        self._pass_ms = 0.0
        self._pass_schedule = flight.Schedule(first_ms=30000, gap_ms=(40000, 80000),
                                              shares=flight.PASS_SHARES)
        self.force_craft: str | None = None    # tests and demos: "iss", "tiangong", "hubble", "starlink" or "kuiper" next
        # Sky Calendar events on their day (see skyshow): meteors, and lunar and solar eclipses
        self.event_date: date | None = None    # tests and demos: pretend it is this day
        self._events_day: date | None = None
        self._shower = None                    # (SkyEvent, meteors a minute) today, or None
        self._lunar = None                     # today's lunar eclipse, or None
        self._solar = None                     # today's solar eclipse, or None
        self._meteors: skyshow.MeteorStream | None = None
        self._tour_start = 0.0
        self._tour_loop = 0.0        # the loop waits here (a whole number of loops) during a tour
        self._settings = Gtk.Settings.get_default()
        self._settings.connect("notify::gtk-enable-animations", lambda *_: self._sync_ticking())
        self.connect("map", lambda *_: self._sync_ticking())
        self.connect("unmap", lambda *_: self._sync_ticking())

    def set_flyby(self, key: str, on: bool):
        """Turn one of the Flybys switches on or off. Turning Satellites off clears a pass in
        flight; a planet trip already under way still comes home."""
        self.flybys[key] = on
        if key == "satellites" and not on:
            self._end_pass()
        self.queue_draw()

    def attach_flight(self, layer: "FlightLayer", viewport: Gtk.Widget):
        """Let the rocket tour ``layer`` (a see-through layer over the window). Tours only
        start while the launch point is inside ``viewport`` (the scrolled dashboard)."""
        self._layer, self._viewport = layer, viewport

    @property
    def touring(self) -> bool:
        return self._tour is not None

    def _animate(self) -> bool:
        return bool(self._settings.props.gtk_enable_animations)

    def _sync_ticking(self):
        want = self.get_mapped() and self._animate()
        if want and not self._tick_id:
            self._tick_id = self.add_tick_callback(self._on_tick)
        elif not want and self._tick_id:
            self.remove_tick_callback(self._tick_id)
            self._tick_id = 0
            self._end_tour(self._now)
            self._end_pass()
            if self._layer:
                self._layer.show_sky([], None)
            self._now = moonart.STILL_FRAME_MS
            self._loop_offset = 0.0
            self.queue_draw()

    def _on_tick(self, _widget, clock):
        now = clock.get_frame_time() / 1000
        if now - self._last >= self.FRAME_MS:
            prev = self._now if self._last else now
            self._last = now
            self._now = now
            self._fly(prev, now)
            self.queue_draw()
        return GLib.SOURCE_CONTINUE

    # ── Window tours ─────────────────────────────────────────────────────────

    def _to_layer(self, x, y, target=None):
        target = target or self._layer
        p = Graphene.Point()
        p.x, p.y = x, y
        ok, out = self.compute_point(target, p)
        return (out.x, out.y) if ok else None

    def _sky_events(self):
        """Look up today's Sky Calendar events, once a day."""
        today = self.event_date or date.today()
        if today != self._events_day:
            self._events_day = today
            self._shower = skyshow.shower_today(today)
            self._lunar = skyshow.eclipse_today(today, skyevents.LUNAR_ECLIPSE)
            self._solar = skyshow.eclipse_today(today, skyevents.SOLAR_ECLIPSE)
            self._meteors = None

    def solar_eclipse(self, now):
        """The Sun behind the Moon now, on the day of a solar eclipse."""
        if not (self.tours_enabled and self.flybys["sky"]):
            return None
        self._sky_events()
        return skyshow.solar_eclipse(now, skyshow.eclipse_kind(self._solar)) if self._solar else None

    def lunar_shadow(self, now):
        """The Earth's shadow on the Moon now, on the day of a lunar eclipse."""
        if not (self.tours_enabled and self.flybys["sky"]):
            return None
        self._sky_events()
        return skyshow.lunar_shadow(now, skyshow.eclipse_kind(self._lunar)) if self._lunar else None

    def _fly_events(self, now):
        """Meteors on shower nights and the Sun on solar eclipse days, on the flight layer."""
        if self._layer is None:
            return
        self._sky_events()
        lw, lh = self._layer.get_width(), self._layer.get_height()
        meteors, sun = [], None             # the Sun is drawn in the moon view (moonart)
        if self.tours_enabled and self.flybys["sky"] and self._shower:
            event, per_minute = self._shower
            if self._meteors is None or self._meteors.key != event.key:
                self._meteors = skyshow.MeteorStream(event.key, per_minute)
            self._meteors.update(now, lw, lh)
            meteors = self._meteors.meteors(now)
        self._layer.show_sky(meteors, sun)

    def _fly(self, prev, now):
        self._fly_events(now)
        self._fly_craft(prev, now)
        if self._tour is not None:
            elapsed = now - self._tour_start
            w, h = self.get_width(), self.get_height()
            live_end = self._to_layer(*moonart.launch_point(w, h, now))
            if live_end is None or self._tour.done(elapsed):
                self._end_tour(now)
                return
            trip = self._tour
            pose = trip.pose(elapsed, live_end)
            tower = trip.tower(elapsed)
            self._layer.show(pose, moonart.ship_height(w, h), now, PALETTE["night"],
                             (trip.tower_spot, tower) if tower else None,
                             trip.planet(elapsed), trip.behind(elapsed))
            return

        self._home_ms += min(now - prev, 100)
        if not (self.tours_enabled and self._layer and self._schedule.due(self._home_ms)):
            return
        loop, before = now - self._loop_offset, prev - self._loop_offset
        if int(loop // moonart.LANDING_LOOP_MS) == int(before // moonart.LANDING_LOOP_MS):
            return  # leave only as the loop sends the rocket away from the moon
        w, h = self.get_width(), self.get_height()
        lx, ly = moonart.launch_point(w, h, now)
        start = self._to_layer(lx, ly)
        seen = self._to_layer(lx, ly, self._viewport)
        vw, vh = self._viewport.get_width(), self._viewport.get_height()
        lw, lh = self._layer.get_width(), self._layer.get_height()
        ship = moonart.ship_height(w, h)
        if start is None or seen is None or not (0 <= seen[0] <= vw and 0 <= seen[1] <= vh) \
                or lw < 4 * ship or lh < 4 * ship:
            return  # the moon is scrolled out of sight or the window is too small: try next loop
        kind = self.force_kind or self._schedule.next_kind(planets=self.flybys["planets"])
        self.force_kind = None
        if kind == "tower" and lw >= 10 * ship and lh >= 7 * ship:
            self._tour = flight.TowerTrip(start, lw, lh, flight.tower_for(lw, lh, ship))
        elif kind == "mars" and lw >= 10 * ship and lh >= 8 * ship:
            self._tour = flight.MarsTrip(start, lw, lh, ship)
        elif kind in flight.PLANETS and lw >= 10 * ship and lh >= 7 * ship:
            self._tour = flight.PlanetTrip(kind, start, lw, lh, ship)
        else:
            self._tour = flight.Tour(start, lw, lh, margin=1.4 * ship)
        self._tour_start = now
        self._tour_loop = (loop // moonart.LANDING_LOOP_MS) * moonart.LANDING_LOOP_MS

    def _fly_craft(self, prev, now):
        """Start, move or finish a spacecraft's pass across the window."""
        if self._layer is None:
            return
        if self._pass is not None:
            elapsed = now - self._pass_start
            if self._pass.done(elapsed):
                self._end_pass()
            else:
                self._layer.show_crafts(self._pass.name, self._pass.size, self._pass.crafts(elapsed),
                                        PALETTE["night"])
            return
        self._pass_ms += min(now - prev, 100)
        if not ((self.tours_enabled and self.flybys["satellites"] and self._pass_schedule.due(self._pass_ms))
                or self.force_craft):
            return
        lw, lh = self._layer.get_width(), self._layer.get_height()
        ship = moonart.ship_height(self.get_width(), self.get_height())
        if lw < 6 * ship or lh < 4 * ship:
            return
        name = self.force_craft or self._pass_schedule.next_kind()
        self.force_craft = None
        self._pass = flight.CraftPass(name, lw, lh, ship)
        self._pass_start = now

    def _end_pass(self):
        if self._pass is None:
            return
        self._pass = None
        self._pass_schedule.flown(self._pass_ms)
        if self._layer:
            self._layer.show_crafts(None, 0, [], False)

    def _end_tour(self, now):
        if self._tour is None:
            return
        self._tour = None
        self._loop_offset = now - self._tour_loop   # the loop carries on with its descent
        self._schedule.flown(self._home_ms)
        if self._layer:
            self._layer.clear()

    def set_phase(self, fraction: float):
        self.phase = fraction % 1.0
        self.queue_draw()

    def draw(self, cr, w, h):
        loop_now = self._tour_loop if self._tour else self._now - self._loop_offset
        moonart.draw(cr, w, h, self.phase, self._now, PALETTE["light"], PALETTE["glow"], PALETTE["night"],
                     loop_now=loop_now, rocket_away=self._tour is not None, lunar=self.lunar_shadow(self._now),
                     solar=self.solar_eclipse(self._now))


class FlightLayer(Gtk.Widget):
    """A see-through layer over the whole window that the rocket flies across on its outings,
    with the catch tower in the bottom-right corner during tower trips and the planet on
    planet trips, and the spacecraft that now and then pass across the window.
    It never takes input, so clicks, scrolling and selection reach the dashboard beneath.

    Only the rocket is drawn (into a small texture); GTK moves and rotates it, so a frame
    costs about the same however big the window is."""

    # The rocket's extent around its origin, in ship heights: fins, nose, and the longest plume.
    _LEFT, _TOP, _WIDTH, _HEIGHT = -0.6, -0.7, 1.2, 2.5

    def __init__(self):
        super().__init__()
        self.set_can_target(False)
        self.set_can_focus(False)
        self.set_overflow(Gtk.Overflow.HIDDEN)   # the tower rises from below the window's edge
        self._pose: flight.Pose | None = None
        self._tower: tuple[flight.Tower, flight.TowerState] | None = None
        self._mars: flight.PlanetState | None = None
        self._mars_cache: tuple[tuple, tuple] | None = None   # (key, (texture, rect))
        self._craft: tuple[str, float, list[flight.CraftPose], bool] | None = None
        self._craft_cache: dict = {}                          # (name, size, glint, night, scale) -> texture
        self._meteor_list: list = []
        self._sun = None                                       # (x, y, radius, skyshow.SolarEclipse)
        self._behind = False
        self._ship_h = 30.0
        self._now = 0.0
        self._night = False

    def show(self, pose: flight.Pose, ship_h: float, now: float, night: bool,
             tower: tuple[flight.Tower, flight.TowerState] | None = None,
             mars: flight.PlanetState | None = None, behind: bool = False):
        self._pose, self._ship_h, self._now, self._night, self._tower = pose, ship_h, now, night, tower
        self._mars, self._behind = mars, behind
        self.queue_draw()

    def show_sky(self, meteors: list, sun):
        """Meteors (``skyshow.Meteor``) and a solar eclipse's Sun, ``(x, y, radius, state)``."""
        if meteors or sun or self._meteor_list or self._sun:
            self._meteor_list, self._sun = meteors, sun
            self.queue_draw()

    def _sky(self, snapshot):
        night = PALETTE["night"]
        if self._sun:
            x, y, r, state = self._sun
            reach = 2.7 * r
            tex, rect = self._texture(x - reach, y - reach, 2 * reach, 2 * reach,
                                      lambda cr: spaceart.draw_solar_eclipse(cr, x, y, r, state, night))
            snapshot.append_texture(tex, rect)
        for m in self._meteor_list:
            tail_x, tail_y = m.x - math.cos(m.angle) * m.length, m.y - math.sin(m.angle) * m.length
            pad = 9
            x0, y0 = min(m.x, tail_x) - pad, min(m.y, tail_y) - pad
            w, h = abs(m.x - tail_x) + 2 * pad, abs(m.y - tail_y) + 2 * pad
            tex, rect = self._texture(x0, y0, w, h, lambda cr, m=m: spaceart.draw_meteor(cr, m, night, PALETTE["light"]))
            snapshot.append_texture(tex, rect)

    def show_crafts(self, name: str | None, size: float, poses: list[flight.CraftPose], night: bool):
        """Draw spacecraft ``name`` at each of ``poses`` (none: clear them)."""
        self._craft = (name, size, poses, night) if name and poses else None
        if name is None:
            self._craft_cache.clear()
        self.queue_draw()

    def _crafts(self, snapshot):
        name, size, poses, night = self._craft
        left, top, w, h = spaceart.CRAFT_EXTENT[name]
        scale = max(1, self.get_scale_factor())
        for p in poses:
            glint = round(p.glint, 1)
            key = (name, round(size, 1), glint, night, scale)
            tex = self._craft_cache.get(key)
            if tex is None:
                w_px, h_px = math.ceil(w * size * scale), math.ceil(h * size * scale)
                surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, w_px, h_px)
                cr = cairo.Context(surf)
                cr.scale(scale, scale)
                spaceart.draw_craft(cr, name, -left * size, -top * size, size, night, glint)
                surf.flush()
                tex = Gdk.MemoryTexture.new(w_px, h_px, Gdk.MemoryFormat.B8G8R8A8_PREMULTIPLIED,
                                            GLib.Bytes.new(bytes(surf.get_data())), surf.get_stride())
                self._craft_cache[key] = tex
            snapshot.save()
            origin = Graphene.Point()
            origin.x, origin.y = p.x, p.y
            snapshot.translate(origin)
            snapshot.rotate(math.degrees(p.angle))
            rect = Graphene.Rect()
            rect.init(left * size, top * size, w * size, h * size)
            snapshot.append_texture(tex, rect)
            snapshot.restore()

    def clear(self):
        self._mars_cache = None
        if self._pose is not None or self._tower is not None or self._mars is not None:
            self._pose = self._tower = self._mars = None
            self.queue_draw()

    def _planet(self, snapshot):
        m = self._mars
        if m is None or m.appear <= 0:
            return
        # The planet stays put and turns slowly, so its texture is only redrawn when it has
        # turned about a degree, faded a step, or the theme or scale has changed.
        key = (m.name, round(m.x, 1), round(m.y, 1), round(m.radius, 1), round(m.appear, 2),
               int(m.spin / 0.02), self._night, self.get_scale_factor())
        if self._mars_cache is None or self._mars_cache[0] != key:
            reach = m.radius * spaceart.planet_reach(m.name)
            self._mars_cache = (key, self._texture(
                m.x - reach, m.y - reach, 2 * reach, 2 * reach,
                lambda cr: spaceart.draw_planet(cr, m.name, m.x, m.y, m.radius, m.appear, m.spin, self._night)))
        tex, rect = self._mars_cache[1]
        snapshot.append_texture(tex, rect)

    def _texture(self, x, y, w, h, paint):
        """Draw ``paint(cr)`` (in layer coordinates) into a texture covering x, y, w, h."""
        scale = max(1, self.get_scale_factor())
        w_px, h_px = max(1, math.ceil(w * scale)), max(1, math.ceil(h * scale))
        surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, w_px, h_px)
        cr = cairo.Context(surf)
        cr.scale(scale, scale)
        cr.translate(-x, -y)
        paint(cr)
        surf.flush()
        tex = Gdk.MemoryTexture.new(w_px, h_px, Gdk.MemoryFormat.B8G8R8A8_PREMULTIPLIED,
                                    GLib.Bytes.new(bytes(surf.get_data())), surf.get_stride())
        rect = Graphene.Rect()
        rect.init(x, y, w_px / scale, h_px / scale)
        return tex, rect

    def _tower_part(self, snapshot, part):
        spot, state = self._tower
        if state.rise <= 0:
            return
        h = spot.ship_h
        # The whole tower, light and rod included, slides up from below the window's edge.
        total = (flight.TOWER_MAST_H + 1.0) * h
        drop = (1 - state.rise) * total
        x = spot.mast_x - (flight.TOWER_CATCH_DX + 1.0) * h
        y = spot.base_y - total
        w = (flight.TOWER_CATCH_DX + 1.0 + flight.TOWER_MAST_W + 0.6) * h
        tex, rect = self._texture(x, y, w, total + 0.3 * h, lambda cr: moonart.draw_tower(
            cr, spot.mast_x, spot.base_y, h, state.arms, self._now, self._night, part, state.arm_y))
        snapshot.save()
        offset = Graphene.Point()
        offset.x, offset.y = 0, drop
        snapshot.translate(offset)
        snapshot.append_texture(tex, rect)
        snapshot.restore()

    def do_snapshot(self, snapshot):
        if self._meteor_list or self._sun:
            self._sky(snapshot)               # the sky itself: behind everything else
        if self._craft:
            self._crafts(snapshot)            # low Earth orbit
        if self._tower:
            self._tower_part(snapshot, "back")
        if not self._behind:
            self._planet(snapshot)
        pose = self._pose
        if pose is not None:
            self._rocket(snapshot, pose)
        if self._behind:
            self._planet(snapshot)               # on the far side of the orbit
        if self._tower:
            self._tower_part(snapshot, "front")

    def _rocket(self, snapshot, pose):
        h = self._ship_h
        scale = max(1, self.get_scale_factor())
        w_px, h_px = math.ceil(self._WIDTH * h * scale), math.ceil(self._HEIGHT * h * scale)
        surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, w_px, h_px)
        cr = cairo.Context(surf)
        cr.scale(scale, scale)
        moonart.draw_rocket(cr, -self._LEFT * h, -self._TOP * h, h, 0.0, pose.thrust, self._now, self._night)
        surf.flush()
        tex = Gdk.MemoryTexture.new(w_px, h_px, Gdk.MemoryFormat.B8G8R8A8_PREMULTIPLIED,
                                    GLib.Bytes.new(bytes(surf.get_data())), surf.get_stride())
        snapshot.save()
        origin = Graphene.Point()
        origin.x, origin.y = pose.x, pose.y
        snapshot.translate(origin)
        snapshot.rotate(math.degrees(pose.angle))
        rect = Graphene.Rect()
        rect.init(self._LEFT * h, self._TOP * h, w_px / scale, h_px / scale)
        snapshot.append_texture(tex, rect)
        snapshot.restore()


def _lit_path(cr, cx, cy, r, phase):
    """Path of the sunlit part of a disc for a phase fraction (0 new, 0.5 full).
    Waxing lights the right limb (northern hemisphere view)."""
    tx = math.cos(TAU * phase)          # terminator x-scale: +1 new … -1 full
    side = 1 if phase < 0.5 else -1
    n = 32
    cr.new_path()
    for i in range(n + 1):              # limb: top -> bottom on the lit side
        t = -math.pi / 2 + math.pi * i / n
        fn = cr.move_to if i == 0 else cr.line_to
        fn(cx + side * r * math.cos(t), cy + r * math.sin(t))
    for i in range(n + 1):              # terminator: bottom -> top
        t = math.pi / 2 - math.pi * i / n
        cr.line_to(cx + side * tx * r * math.cos(t), cy + r * math.sin(t))
    cr.close_path()


class PhaseIcon(CairoWidget):
    """One small moon in the lunar-cycle strip; the current phase gets a ring."""

    def __init__(self, phase: float, size: int = 26):
        super().__init__(size, size)
        self.phase = phase
        self.current = False

    def set_current(self, current: bool):
        if current != self.current:
            self.current = current
            self.queue_draw()

    def draw(self, cr, w, h):
        fg = self.get_color()
        cx, cy = w / 2, h / 2
        r = min(w, h) * 0.31
        cr.set_source_rgba(fg.red, fg.green, fg.blue, 0.18)
        cr.arc(cx, cy, r, 0, TAU)
        cr.fill()
        if abs(self.phase - 0.5) < 1e-6:
            cr.arc(cx, cy, r, 0, TAU)
        elif self.phase > 1e-6:
            _lit_path(cr, cx, cy, r, self.phase)
        else:
            cr.new_path()
        cr.set_source_rgb(*PALETTE["moon"])
        cr.fill()
        if self.current:
            cr.set_source_rgba(fg.red, fg.green, fg.blue, 0.9)
            cr.set_line_width(1.5)
            cr.arc(cx, cy, min(w, h) * 0.44, 0, TAU)
            cr.stroke()


def _rounded(cr, x, y, w, h, rad):
    cr.new_sub_path()
    cr.arc(x + w - rad, y + rad, rad, -math.pi / 2, 0)
    cr.arc(x + w - rad, y + h - rad, rad, 0, math.pi / 2)
    cr.arc(x + rad, y + h - rad, rad, math.pi / 2, math.pi)
    cr.arc(x + rad, y + rad, rad, math.pi, 1.5 * math.pi)
    cr.close_path()


class HistoryChart(CairoWidget):
    """Minimal line chart for (datetime, value) points."""

    def __init__(self):
        super().__init__(-1, 260)
        self.set_hexpand(True)
        self.points: list[tuple[datetime, float]] = []
        self.label = ""
        self.message = i18n.t("history_no_data")

    def set_data(self, points, label: str, message: str | None = None):
        self.points, self.label = points, label
        self.message = message or i18n.t("history_no_data")
        self.queue_draw()

    def draw(self, cr, w, h):
        fg = self.get_color()
        cr.select_font_face("Sans")
        cr.set_font_size(11)
        if len(self.points) < 1:
            cr.set_source_rgba(fg.red, fg.green, fg.blue, 0.6)
            ext = cr.text_extents(self.message)
            cr.move_to((w - ext.width) / 2, h / 2)
            cr.show_text(self.message)
            return
        vals = [v for _, v in self.points]
        lo, hi = min(vals), max(vals)
        if math.isclose(lo, hi):
            pad = abs(lo) * 0.01 or 1.0
            lo, hi = lo - pad, hi + pad
        left, right, top, bottom = 70, 16, 14, 34
        pw, ph = w - left - right, h - top - bottom
        t0 = self.points[0][0].timestamp()
        t1 = self.points[-1][0].timestamp()
        span = (t1 - t0) or 1.0

        def xy(ts, v):
            x = left + (ts.timestamp() - t0) / span * pw if len(self.points) > 1 else left + pw / 2
            return x, top + (hi - v) / (hi - lo) * ph

        # Grid + y labels
        cr.set_line_width(1)
        for i in range(5):
            v = lo + (hi - lo) * i / 4
            y = top + (hi - v) / (hi - lo) * ph
            cr.set_source_rgba(fg.red, fg.green, fg.blue, 0.12)
            cr.move_to(left, y)
            cr.line_to(left + pw, y)
            cr.stroke()
            cr.set_source_rgba(fg.red, fg.green, fg.blue, 0.7)
            txt = _fmt(v)
            ext = cr.text_extents(txt)
            cr.move_to(left - 8 - ext.width, y + 4)
            cr.show_text(txt)
        # x labels (first, middle, last)
        idxs = sorted({0, len(self.points) // 2, len(self.points) - 1})
        for i in idxs:
            ts = self.points[i][0]
            x, _ = xy(ts, lo)
            txt = f"{i18n.short_date(ts)} {ts:%y}"
            ext = cr.text_extents(txt)
            x = min(max(x - ext.width / 2, left), left + pw - ext.width)
            cr.move_to(x, h - 12)
            cr.show_text(txt)
        # Area + line
        accent = PALETTE["chart"]
        cr.move_to(*xy(*self.points[0]))
        for ts, v in self.points[1:]:
            cr.line_to(*xy(ts, v))
        path = cr.copy_path()
        cr.set_source_rgb(*accent)
        cr.set_line_width(2)
        cr.stroke()
        cr.append_path(path)
        cr.line_to(xy(self.points[-1][0], lo)[0], top + ph)
        cr.line_to(xy(self.points[0][0], lo)[0], top + ph)
        cr.close_path()
        cr.set_source_rgba(*accent, 0.15)
        cr.fill()
        if len(self.points) <= 60:
            cr.set_source_rgb(*accent)
            for ts, v in self.points:
                cr.arc(*xy(ts, v), 2.5, 0, TAU)
                cr.fill()


def _fmt(v: float) -> str:
    a = abs(v)
    if a >= 100_000:
        return i18n.number(v)
    if a >= 100:
        return i18n.number(v, 1, False)
    if a >= 1:
        return i18n.number(v, 3, False)
    return i18n.number(v, 4, False)
