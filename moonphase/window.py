"""Main application window."""

from __future__ import annotations

import logging
import os
import threading
import time
from datetime import datetime, timezone

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
from gi.repository import Adw, Gio, GLib, Gtk  # noqa: E402

from . import (adminkey, alerts, astro, awtrix, feeds, fetchers, history, i18n, passes,  # noqa: E402
               skyevents, themes, tides, widgets)
from .i18n import plural, t  # noqa: E402
from . import present  # noqa: E402
from .config import DATA_DIR, Settings  # noqa: E402
from .menupanel import CSS as MENU_CSS, FLYBYS, MenuPanel  # noqa: E402
from .widgets import HistoryChart, MoonView, PhaseIcon  # noqa: E402

log = logging.getLogger(__name__)

RANGES = [7, 14, 30, 90, 365, None]     # days of history in the chart; None = all
# The main menu's links, the same as the web dashboard's
FEEDBACK_URI = "mailto:feedback@greenlarma.com?subject=Orbitly%20feedback"
KOFI_URI = "https://ko-fi.com/F1F24JHIW"
SPONSOR_URI = "https://github.com/sponsors/jamieharwood"

CSS = b"""
.mp-card { padding: 14px 16px; }
.mp-card-title { font-weight: 700; font-size: 1.05em; }
.mp-key { opacity: 0.75; }
.mp-value { font-feature-settings: "tnum"; }
.mp-hero { font-size: 3em; font-weight: 800; font-feature-settings: "tnum"; }
.mp-hero-label { font-size: 0.75em; letter-spacing: 0.12em; opacity: 0.7; }
.mp-big { font-size: 1.35em; font-weight: 700; }
.mp-ascii { font-family: monospace; font-size: 1.1em; }
.mp-storm { color: @error_color; font-weight: 700; }
.mp-note { font-size: 0.85em; opacity: 0.7; }
.mp-kicker { font-weight: 700; letter-spacing: 0.08em; font-size: 0.78em; }
.mp-badge { font-weight: 700; font-size: 0.8em; padding: 2px 8px; border-radius: 999px;
  background: alpha(@accent_color, 0.18); }
.mp-tv { background: @window_bg_color; padding: 8px; }
progressbar.mp-cycle trough, progressbar.mp-cycle progress { min-height: 6px; }
"""

# Lunar-cycle strip, New → Full → New, as phase fractions.
PHASE_STRIP = [i / 8 for i in range(8)]
PHASE_FRACTION_BY_NAME = {"New Moon": 0.0, "Waxing Crescent": 0.125, "First Quarter": 0.25,
                          "Waxing Gibbous": 0.375, "Full Moon": 0.5, "Waning Gibbous": 0.625,
                          "Last Quarter": 0.75, "Waning Crescent": 0.875}

# astro's English labels -> translation keys
KP_KEYS = {"Quiet": "kp_quiet", "Unsettled": "kp_unsettled", "Active": "kp_active", "Storm ⚡": "kp_storm",
           "Unavailable": "kp_unavailable"}
SUN_KEYS = {"Polar Night": "u_polar_night", "Midnight Sun": "u_midnight_sun"}
GROUP_KEYS = {"Moon": "mg_moon", "Solar System": "mg_solar", "Deep Space": "mg_probes", "Earth": "mg_earth",
              "Near Earth": "mg_leo", "Upcoming Events": "mg_events"}
PLANETS = ("Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto")


def phase_name(name: str) -> str:
    """A phase name from astro ("Waxing Gibbous"), translated."""
    return t("phase_" + name.lower().replace(" ", "_")) if name in PHASE_FRACTION_BY_NAME else name


def metric_label(key: str, label: str) -> str:
    try:
        return t("m_" + key)
    except KeyError:
        return label


def range_label(days) -> str:
    return t("range_all") if days is None else t("range_days", days)


def _dist_from_au(au: float, units: str, decimals: int = 3) -> str:
    """Solar System or Deep Space distance stored in AU, in the chosen units.
    Planets get 3 decimals in AU, deep-space probes 1."""
    if au <= 0:
        return "—"
    if units == "km":
        return f"{i18n.number(au * astro.KM_PER_AU)} km"
    if units == "mi":
        return f"{i18n.number(au * astro.KM_PER_AU / astro.KM_PER_MILE)} mi"
    return f"{i18n.number(au, decimals)} AU"


def _near_km(km: float, units: str) -> str:
    """Near-Earth distance stored in km (Moon, orbit altitudes, JWST). Never shown
    in AU, where 0.000003 AU means nothing: the AU setting falls back to km."""
    if km is None or km <= 0:
        return "—"
    if units == "mi":
        return f"{i18n.number(km / astro.KM_PER_MILE)} mi"
    return f"{i18n.number(km)} km"


def _moon_date(when, now: datetime | None = None) -> str:
    """'24 Dec · 26 days', 'Tomorrow · 25 Dec' or 'Tonight'."""
    if when is None:
        return "—"
    now = now or datetime.now(timezone.utc)
    days = round((when - now).total_seconds() / 86400)
    local = when.astimezone()
    label = i18n.short_date(local)
    if days <= 0:
        return t("stat_tonight")
    if days == 1:
        return t("w_tomorrow_date", label)
    return f"{label} · {plural('days_count', days)}"


def _num(v, fmt="{:,}") -> str:
    return "—" if v is None or v < 0 else fmt.format(v)


def _count(v) -> str:
    return i18n.number(v) if v is not None and v > 0 else "—"


class Card(Gtk.Box):
    def __init__(self, title: str):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        self.add_css_class("card")
        self.add_css_class("mp-card")
        self.set_valign(Gtk.Align.START)
        self.header = Gtk.Box(spacing=8)
        # The emoji gets its own label so night mode can hide it: colour emoji give off
        # green and blue light that the red palette is there to avoid.
        icon, sep, text = title.partition(" ")
        # A leading emoji is its own label so night mode can hide it. A plain title stays whole.
        if not sep or icon[:1].isalnum():
            icon, text = "", title
        title_box = Gtk.Box(spacing=4, hexpand=True)  # about a space's width, as before
        self.icon = Gtk.Label(label=icon, css_classes=["mp-card-title"])
        self.icon.set_visible(bool(icon))
        title_box.append(self.icon)
        lbl = Gtk.Label(label=text, xalign=0, hexpand=True)
        lbl.add_css_class("mp-card-title")
        title_box.append(lbl)
        self.header.append(title_box)
        self.append(self.header)
        self.grid = Gtk.Grid(column_spacing=16, row_spacing=6)
        self._rows: dict[str, tuple[Gtk.Label, ...]] = {}
        self._n = 0

    def use_grid(self):
        self.append(self.grid)

    def row(self, key: str, *cols: str, header: bool = False) -> tuple[Gtk.Label, ...]:
        labels = []
        for i, text in enumerate(cols):
            lab = Gtk.Label(label=text, xalign=0 if i == 0 else 1, hexpand=(i == 0))
            lab.add_css_class("mp-key" if i == 0 or header else "mp-value")
            if header:
                lab.add_css_class("caption-heading")
            lab.set_selectable(i > 0 and not header)
            self.grid.attach(lab, i, self._n, 1, 1)
            labels.append(lab)
        self._n += 1
        self._rows[key] = tuple(labels)
        return tuple(labels)

    def set(self, key: str, *values: str):
        labels = self._rows[key]
        for lab, v in zip(labels[1:], values):
            lab.set_label(v)

    def note(self, key: str, text: str) -> Gtk.Label:
        """A small, dimmed line under the previous row, across both columns."""
        lab = Gtk.Label(label=text, xalign=0, wrap=True, css_classes=["mp-note"])
        lab.set_margin_bottom(4)
        self.grid.attach(lab, 0, self._n, 2, 1)
        self._n += 1
        self._rows[key] = (lab,)
        return lab

    def clear_rows(self):
        child = self.grid.get_first_child()
        while child:
            nxt = child.get_next_sibling()
            self.grid.remove(child)
            child = nxt
        self._rows.clear()
        self._n = 0


class MainWindow(Adw.ApplicationWindow):
    def __init__(self, app: Adw.Application):
        super().__init__(application=app, title="Orbitly")
        self.set_default_size(1180, 860)
        self.app = app
        self.settings = Settings.load()
        self.live = fetchers.LiveData()
        self.feeds_client = feeds.Client()
        self.feeds = None
        self.overhead = None
        self.snapshot: astro.Snapshot | None = None
        self.store = None
        self._busy = False
        self._last_saved_window = None
        self._notified: dict[str, float] = {}

        provider = Gtk.CssProvider()
        provider.load_from_data(CSS + MENU_CSS.encode())
        Gtk.StyleContext.add_provider_for_display(self.get_display(), provider,
                                                  Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        # Theme palette, above the base styles so it can recolour them.
        self.theme_provider = Gtk.CssProvider()
        Gtk.StyleContext.add_provider_for_display(self.get_display(), self.theme_provider,
                                                  Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 1)

        self.toasts = Adw.ToastOverlay()
        view = Adw.ToolbarView()
        view.add_top_bar(self._build_header())
        scroller = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, vexpand=True)
        scroller.set_child(self._build_cards())
        view.set_content(scroller)
        self.toasts.set_child(view)
        # The rocket's tours fly over everything, header included, on a layer that takes no input.
        overlay = Gtk.Overlay(child=self.toasts)
        self.flight_layer = widgets.FlightLayer()
        overlay.add_overlay(self.flight_layer)
        self.board.mount(overlay)
        self.stack = Gtk.Stack()
        self.stack.add_named(overlay, "dash")
        self.stack.add_named(self.board.tv_root, "tv")
        self.set_content(self.stack)
        self.moon_view.attach_flight(self.flight_layer, scroller)
        self.moon_view.tours_enabled = self.settings.rocket_tours
        for key in FLYBYS:
            self.moon_view.flybys[key] = getattr(self.settings, "flyby_" + key)

        self._apply_theme(self.settings.theme)
        Adw.StyleManager.get_default().connect("notify::dark", self._sync_moon_palette)
        self._open_history()
        self._recompute_local()
        self.refresh()
        GLib.timeout_add_seconds(60, self._on_minute)

    # ── Header ───────────────────────────────────────────────────────────────

    def _build_header(self) -> Adw.HeaderBar:
        hb = Adw.HeaderBar()
        self.refresh_btn = Gtk.Button(icon_name="view-refresh-symbolic", tooltip_text=t("u_refresh_tip"))
        self.refresh_btn.connect("clicked", lambda *_: self.refresh(force=True))
        hb.pack_start(self.refresh_btn)
        self.spinner = Gtk.Spinner()
        hb.pack_start(self.spinner)
        self.compact_btn = Gtk.ToggleButton(label=t("dev_compact"), tooltip_text=t("dev_compact_title"))
        self.compact_btn.connect("toggled", self._on_compact_toggled)
        hb.pack_start(self.compact_btn)
        self.tour_btn = Gtk.Button(label=t("tour_button"), tooltip_text=t("tour_title"))
        self.tour_btn.connect("clicked", lambda *_: self.board.toggle_tour())
        hb.pack_start(self.tour_btn)
        title = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, valign=Gtk.Align.CENTER)
        title.append(Gtk.Label(label="Orbitly", css_classes=["heading"]))
        title.append(Gtk.Label(label=t("w_subtitle"), css_classes=["dim-label", "caption"]))
        hb.set_title_widget(title)

        # The main menu: a panel laid out like the web dashboard's (see menupanel)
        self.menu_panel = MenuPanel(self)
        mb = Gtk.MenuButton(icon_name="open-menu-symbolic", popover=self.menu_panel,
                            tooltip_text=t("u_main_menu"), primary=True)
        hb.pack_end(mb)
        self.set_help_overlay(self._shortcuts_window())
        self.status_lbl = Gtk.Label(css_classes=["dim-label", "caption"])
        hb.pack_end(self.status_lbl)

        current = self.settings.theme if self.settings.theme in dict(themes.CHOICES) else themes.SYSTEM
        theme_act = Gio.SimpleAction.new_stateful("theme", GLib.VariantType.new("s"),
                                                  GLib.Variant.new_string(current))
        theme_act.connect("change-state", self._on_theme)
        self.add_action(theme_act)
        self.theme_act = theme_act
        night_act = Gio.SimpleAction.new_stateful("night", None, GLib.Variant.new_boolean(self.settings.night_mode))
        night_act.connect("change-state", self._on_night)
        self.add_action(night_act)
        self.night_act = night_act

        for name, cb in (("preferences", self._show_prefs), ("populate", self._populate),
                         ("export", self._export_csv), ("reset", self._reset_history),
                         ("refresh", lambda *_: self.refresh(force=True)),
                         ("feedback", lambda *_: self._open_uri(FEEDBACK_URI)),
                         ("kofi", lambda *_: self._open_uri(KOFI_URI)),
                         ("sponsor", lambda *_: self._open_uri(SPONSOR_URI)),
                         ("tour", lambda *_: self.board.toggle_tour()),
                         ("tv", lambda *_: self.board.toggle_tv()),
                         ("layout", lambda *_: self.board.show_layout())):
            act = Gio.SimpleAction.new(name, None)
            act.connect("activate", cb)
            self.add_action(act)
        self.set_admin_unlocked(False)      # Populate Past and Reset History wait for the admin key
        return hb

    def set_admin_unlocked(self, on: bool):
        """Unlock (or lock again) the Advanced history actions. Unlocking lasts until Lock or
        until Orbitly closes; the key itself is never kept."""
        self.admin_unlocked = on
        for name in ("populate", "reset"):
            self.lookup_action(name).set_enabled(on)

    def _shortcuts_window(self) -> Gtk.ShortcutsWindow:
        """The Keyboard Shortcuts window (main menu, or Ctrl+?)."""
        from xml.sax.saxutils import escape

        rows = (("F5 <Ctrl>r", t("cd_refresh")), ("F10", t("u_main_menu")),
                ("t", t("tour_button")), ("F11", t("u_television")),
                ("<Ctrl>comma", t("u_preferences")), ("<Ctrl><Shift>n", t("u_night_mode")),
                ("<Ctrl>question", t("u_shortcuts")), ("<Ctrl>q", t("u_quit")))
        items = "".join(
            f'<child><object class="GtkShortcutsShortcut"><property name="accelerator">{escape(accel)}</property>'
            f'<property name="title">{escape(title)}</property></object></child>'
            for accel, title in rows)
        ui = ('<interface><object class="GtkShortcutsWindow" id="w"><property name="modal">1</property>'
              '<child><object class="GtkShortcutsSection"><child><object class="GtkShortcutsGroup">'
              f'{items}</object></child></object></child></object></interface>')
        return Gtk.Builder.new_from_string(ui, -1).get_object("w")

    # ── Cards ────────────────────────────────────────────────────────────────

    def _build_cards(self) -> Gtk.Widget:
        flow = Gtk.FlowBox(selection_mode=Gtk.SelectionMode.NONE, homogeneous=False,
                           column_spacing=14, row_spacing=14, max_children_per_line=3,
                           min_children_per_line=1, valign=Gtk.Align.START)
        for side in ("top", "bottom", "start", "end"):
            getattr(flow, f"set_margin_{side}")(16)

        # Moon (hero)
        self.moon_card = Card(t("card_moon"))
        self.moon_style = Gtk.ToggleButton(label="ASCII", tooltip_text=t("u_ascii_tip"))
        self.moon_style.set_active(self.settings.moon_style == "ascii")
        self.moon_style.add_css_class("flat")
        self.moon_style.connect("toggled", self._on_moon_style)
        self.moon_card.header.append(self.moon_style)
        self.moon_stack = Gtk.Stack(transition_type=Gtk.StackTransitionType.CROSSFADE)
        self.moon_view = MoonView()
        self.ascii_lbl = Gtk.Label(css_classes=["mp-ascii"], halign=Gtk.Align.CENTER, valign=Gtk.Align.CENTER)
        self.moon_stack.add_named(self.moon_view, "drawn")
        self.moon_stack.add_named(self.ascii_lbl, "ascii")
        self.moon_stack.set_visible_child_name(self.settings.moon_style)
        self.moon_card.append(self.moon_stack)
        self.illum_lbl = Gtk.Label(css_classes=["mp-hero", "mp-moon"])
        self.moon_card.append(self.illum_lbl)
        self.moon_card.append(Gtk.Label(label=t("moon_illuminated").upper(), css_classes=["mp-hero-label"]))
        self.phase_lbl = Gtk.Label(css_classes=["mp-big", "mp-moon"])
        self.moon_card.append(self.phase_lbl)
        self.badge_box = Gtk.Box(spacing=6, halign=Gtk.Align.CENTER, visible=False)
        self.moon_card.append(self.badge_box)

        cycle = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6, margin_top=4)
        cycle_head = Gtk.Box()
        cycle_head.append(Gtk.Label(label=t("moon_lunar_cycle"), xalign=0, hexpand=True, css_classes=["mp-key"]))
        self.cycle_day_lbl = Gtk.Label(xalign=1, css_classes=["mp-value"])
        cycle_head.append(self.cycle_day_lbl)
        cycle.append(cycle_head)
        self.cycle_bar = Gtk.ProgressBar(css_classes=["mp-cycle"])
        cycle.append(self.cycle_bar)
        strip = Gtk.Box(homogeneous=True)
        self.phase_icons = [PhaseIcon(p) for p in PHASE_STRIP]
        for icon in self.phase_icons:
            icon.set_halign(Gtk.Align.CENTER)
            strip.append(icon)
        cycle.append(strip)
        self.moon_card.append(cycle)
        for k, key in (("Next new moon", "moon_next_new"), ("Next full moon", "moon_next_full"),
                       ("Distance", "stat_distance")):
            self.moon_card.row(k, t(key), "")
        self.moon_card.use_grid()

        # Solar system (all distances from the Sun)
        self.sol_card = Card(t("card_solar"))
        self.sol_card.row("_h", t("col_sun_from"), t("col_distance"), t("u_light_travel"), header=True)
        for p in PLANETS:
            self.sol_card.row(p, t("planet_" + p.lower()), "", "")
        self.sol_card.use_grid()

        # Earth
        self.earth_card = Card(t("card_earth"))
        for k, key in (("Orbital Speed", "earth_orbital_speed"), ("Speed", "earth_speed"),
                       ("Daylight Hours", "earth_daylight"), ("Sunrise (UTC~)", "earth_sunrise"),
                       ("Sunset (UTC~)", "earth_sunset"), ("Axial Tilt", "earth_axial_tilt"),
                       ("Aurora Kp Index", "earth_aurora_kp"), ("Location", "u_location")):
            self.earth_card.row(k, t(key), "")
        self.earth_card.use_grid()

        # Near Earth: stations, constellations and people in space (rows rebuilt on render)
        self.near_card = Card(t("card_near"))
        self.near_card.use_grid()
        self.crew_note = Gtk.Label(xalign=0, css_classes=["mp-note"], visible=False)
        self.near_card.append(self.crew_note)

        # Deep space (distances from Earth)
        self.deep_card = Card(t("card_deep"))
        for k in ("James Webb (L2)", "Voyager 1", "Voyager 2", "New Horizons"):
            self.deep_card.row(k, k, "")
        self.deep_card.use_grid()

        # Events
        self.events_card = Card(t("card_events"))
        self.events_card.use_grid()

        # Sky calendar: meteor shower peaks and eclipses (rows rebuilt on render)
        self.sky_card = Card(t("u_card_sky"))
        self.sky_card.grid.set_row_spacing(2)
        self.sky_card.use_grid()

        # History
        self.hist_card = Card(t("card_history"))
        controls = Gtk.Box(spacing=8)
        self._metric_keys = [m[0] for m in history.METRICS]
        self.metric_dd = Gtk.DropDown.new_from_strings(
            [f"{t(GROUP_KEYS.get(g, 'mg_moon'))} · {metric_label(k, label)}" for k, label, g in history.METRICS])
        self.metric_dd.set_hexpand(True)
        self.metric_dd.set_enable_search(True)
        self.range_dd = Gtk.DropDown.new_from_strings([range_label(r) for r in RANGES])
        self.range_dd.set_selected(2)
        csv_btn = Gtk.Button(label="↓ CSV", tooltip_text=t("u_csv_tip"))
        csv_btn.connect("clicked", self._export_csv)
        for w in (self.metric_dd, self.range_dd, csv_btn):
            controls.append(w)
        self.metric_dd.connect("notify::selected", lambda *_: self._load_chart())
        self.range_dd.connect("notify::selected", lambda *_: self._load_chart())
        self.hist_card.append(controls)
        self.chart = HistoryChart()
        self.hist_card.append(self.chart)
        self.hist_status = Gtk.Label(xalign=0, css_classes=["dim-label", "caption"])
        self.hist_card.append(self.hist_status)

        for c in (self.moon_card, self.sol_card, self.earth_card,
                  self.near_card, self.deep_card, self.events_card, self.sky_card):
            c.set_size_request(340, -1)

        outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        outer.append(flow)
        self.hist_card.set_margin_start(16)
        self.hist_card.set_margin_end(16)
        self.hist_card.set_margin_bottom(16)
        outer.append(self.hist_card)
        self._flow = flow
        self._outer = outer
        from .dashboard import install
        install(self)
        return outer

    # ── Data flow ────────────────────────────────────────────────────────────

    def _recompute_local(self):
        """Fast deterministic recompute, keeping last live values."""
        s = astro.compute(latitude=self.settings.latitude, longitude=self.settings.longitude)
        if self.snapshot:
            for k in ("auroraKpIndex", "jamesWebbDistanceKm", "issAltitudeKm", "tiangongAltitudeKm", "hubbleAltitudeKm",
                      "starlinkSatelliteCount", "kuiperSatelliteCount", "totalSatellitesInOrbit",
                      "issCrew", "totalPeopleInSpace", "craftOccupancy"):
                setattr(s, k, getattr(self.snapshot, k))
        self.snapshot = s
        self._render()

    def refresh(self, force: bool = False):
        if self._busy:
            self.toast(t("w_toast_running"))
            return
        self._busy = True
        self.spinner.start()
        self.refresh_btn.set_sensitive(False)
        if force:
            self.live.clear()
        settings = self.settings

        def work():
            s = astro.compute(latitude=settings.latitude, longitude=settings.longitude)
            err = None
            try:
                fetchers.apply_live(s, self.live)
            except Exception as exc:  # noqa: BLE001
                err = str(exc)
            bundle = self.feeds_client.load_all(force=force)
            overhead = None
            try:
                overhead = passes.from_feed(bundle.elements, settings.latitude, settings.longitude, s.timestamp)
            except Exception as exc:  # noqa: BLE001
                log.warning("overhead: %s", exc)
            pushed = None
            if settings.awtrix_enabled and settings.awtrix_host:
                pushed = awtrix.push_all(settings.awtrix_host, s)
            GLib.idle_add(self._refresh_done, s, err, pushed, bundle, overhead)

        threading.Thread(target=work, daemon=True).start()

    def _refresh_done(self, s, err, pushed, bundle=None, overhead=None):
        self._busy = False
        self.spinner.stop()
        self.refresh_btn.set_sensitive(True)
        self.snapshot = s
        if bundle is not None:
            self.feeds = bundle
        if overhead is not None:
            self.overhead = overhead
        self._render()
        self._save_history(s)
        self._maybe_notify(s)
        if err:
            self.toast(t("u_live_error", err))
        if pushed is not None:
            self.toast(plural("u_awtrix_pushed", pushed) if pushed else t("u_awtrix_unreachable"))
        return GLib.SOURCE_REMOVE

    def _on_minute(self):
        if not self._busy:
            self._recompute_local()
            now = datetime.now(timezone.utc)
            # Live fetch every 15 minutes (as the cached Kp value expires), which includes
            # 00:00 UTC, the web app's daily run: the first refresh of each UTC day is the
            # one saved to history (see history.day_window).
            if now.minute % 15 == 0:
                self.refresh()
        return GLib.SOURCE_CONTINUE

    # ── Rendering ────────────────────────────────────────────────────────────

    def _render(self):
        s = self.snapshot
        if not s:
            return
        u = self.settings.units

        # Moon
        self.illum_lbl.set_label(f"{s.moonIlluminationPercent}%")
        self.phase_lbl.set_label(phase_name(s.moonPhaseName))
        self.moon_view.set_phase(s.moonPhaseFraction)
        self.ascii_lbl.set_label("\n".join(s.moonAsciiArt))
        self.cycle_day_lbl.set_label(t("moon_cycle_day", s.moonAgeDays, i18n.number(astro.SYNODIC_MONTH, 1)))
        self.cycle_bar.set_fraction(max(0.0, min(1.0, s.moonAgeDays / astro.SYNODIC_MONTH)))
        current = PHASE_FRACTION_BY_NAME.get(s.moonPhaseName, s.moonPhaseFraction)
        for icon in self.phase_icons:
            icon.set_current(abs(icon.phase - current) < 1e-6)
        self.moon_card.set("Next new moon", _moon_date(s.nextNewMoon, s.timestamp))
        self.moon_card.set("Next full moon", _moon_date(s.nextFullMoon, s.timestamp))
        self.moon_card.set("Distance", _near_km(s.moonDistanceKm, u))
        badges = tides.moon_badges(s.moonPhaseName, s.moonDistanceKm)
        child = self.badge_box.get_first_child()
        while child is not None:
            nxt = child.get_next_sibling()
            self.badge_box.remove(child)
            child = nxt
        for name in badges:
            self.badge_box.append(Gtk.Label(label=t("moon_badge_" + name), css_classes=["mp-badge"]))
        self.badge_box.set_visible(bool(badges))

        # Solar system: Mars/Jupiter/Saturn *DistanceAu are Earth-relative (history,
        # Awtrix), so the Sun-relative card uses their heliocentric values.
        helio = {"Mercury": s.mercuryDistanceAu, "Venus": s.venusDistanceAu, "Earth": s.sunDistanceAu,
                 "Mars": s.marsHelioAu, "Jupiter": s.jupiterHelioAu, "Saturn": s.saturnHelioAu,
                 "Uranus": s.uranusDistanceAu, "Neptune": s.neptuneDistanceAu, "Pluto": s.plutoDistanceAu}
        for p, au in helio.items():
            self.sol_card.set(p, _dist_from_au(au, u), s.lightTimes.get(p, ""))

        # Earth
        e = self.earth_card
        if u == "mi":
            e.set("Orbital Speed", f"{i18n.number(s.earthSpeedKmPerSec / astro.KM_PER_MILE, 2)} mi/s")
            e.set("Speed", f"{i18n.number(s.earthSpeedKmPerHour / astro.KM_PER_MILE)} mph")
        else:
            e.set("Orbital Speed", f"{i18n.number(s.earthSpeedKmPerSec, 2)} km/s")
            e.set("Speed", f"{i18n.number(s.earthSpeedKmPerHour)} km/h")
        e.set("Daylight Hours", f"{i18n.number(s.daylightHours, 2)} h")
        e.set("Sunrise (UTC~)", t(SUN_KEYS[s.sunriseTime]) if s.sunriseTime in SUN_KEYS else s.sunriseTime)
        e.set("Sunset (UTC~)", t(SUN_KEYS[s.sunsetTime]) if s.sunsetTime in SUN_KEYS else s.sunsetTime)
        e.set("Axial Tilt", f"{i18n.number(s.earthAxialTiltDegrees, 3)}°")
        kp = s.auroraKpIndex
        activity = astro.kp_activity(kp)
        e.set("Aurora Kp Index", "—" if kp < 0 else
              f"{i18n.number(kp, 2)} ({t(KP_KEYS[activity]) if activity in KP_KEYS else activity})")
        kp_lbl = e._rows["Aurora Kp Index"][1]
        (kp_lbl.add_css_class if kp >= 5 else kp_lbl.remove_css_class)("mp-storm")
        e.set("Location", t("u_coords", f"{i18n.number(s.latitude, 4, False)}°", f"{i18n.number(s.longitude, 4, False)}°"))

        # Near Earth: altitudes always in km (or mi), never AU
        n = self.near_card
        n.clear_rows()
        n.row("_h1", t("near_stations"), t("near_altitude"), header=True)
        n.row("ISS", "ISS", _near_km(s.issAltitudeKm, u))
        n.row("Tiangong", "Tiangong", _near_km(s.tiangongAltitudeKm, u))
        n.row("Hubble", "Hubble", _near_km(s.hubbleAltitudeKm, u))
        n.row("_h2", t("near_constellations"), t("near_satellites"), header=True)
        n.row("Starlink", "Starlink", _count(s.starlinkSatelliteCount))
        n.row("Kuiper", t("leo_kuiper"), _count(s.kuiperSatelliteCount))
        if s.totalSatellitesInOrbit > 0:
            n.row("Total", t("leo_total"), _count(s.totalSatellitesInOrbit))
        n.row("_h3", t("near_people"), _count(s.totalPeopleInSpace), header=True)
        if s.craftOccupancy:
            for craft, count in s.craftOccupancy.items():
                n.row("craft" + craft, craft, i18n.number(count))
        else:
            n.row("_none", t("waiting_live") if self._busy else t("unavailable"), "")
        self.crew_note.set_visible(s.issCrew > 0)
        self.crew_note.set_label(plural("near_iss_note", s.issCrew) if s.issCrew > 0 else "")

        # Deep space: distances from Earth
        d = self.deep_card
        d.set("James Webb (L2)", _near_km(s.jamesWebbDistanceKm, u))
        d.set("Voyager 1", _dist_from_au(s.voyager1DistanceAu, u, 1))
        d.set("Voyager 2", _dist_from_au(s.voyager2DistanceAu, u, 1))
        d.set("New Horizons", _dist_from_au(s.newHorizonsDistanceAu, u, 1))

        # Events, soonest first (the full moon lives on the Moon card)
        ev = self.events_card
        ev.clear_rows()
        events = sorted([("ev_summer_solstice", s.daysUntilSummerSolstice),
                         ("ev_winter_solstice", s.daysUntilWinterSolstice),
                         ("ev_perihelion", s.daysUntilPerihelion), ("ev_aphelion", s.daysUntilAphelion)],
                        key=lambda x: x[1])
        for key, days in events:
            ev.row(key, t(key), t("days_today") if days == 0 else plural("days_count", days))

        # Sky calendar, soonest first. In night mode the colour emoji are left out.
        sky = self.sky_card
        sky.clear_rows()
        today = s.timestamp.astimezone().date()
        night = self.settings.night_mode
        for i, e in enumerate(skyevents.upcoming(today, 8)):
            name = skyevents.name_text(e)
            if not night:
                name = f"{e.icon} {name}"
            when = f"{i18n.short_date(e.date, year=True)} · {skyevents.days_text(e.days_from(today))}"
            sky.row(f"e{i}", name, when)
            sky.note(f"n{i}", skyevents.detail_text(e))

        self.status_lbl.set_label(t("u_updated", s.timestamp.astimezone().strftime("%H:%M")))
        if hasattr(self, "board"):
            self.board.refresh()

    # ── History ──────────────────────────────────────────────────────────────

    def _open_history(self):
        self.store = None
        try:
            self._open_store()
        finally:
            # The admin key lives with the history store (MongoDB) or in the config folder.
            self.admin = adminkey.AdminKeyStore(self.store)
            try:
                self.admin.seed_from_env()
            except Exception as exc:  # noqa: BLE001
                log.warning("could not store ADMIN_API_KEY's hash: %s", exc)
            if getattr(self, "admin_unlocked", False):
                self.set_admin_unlocked(False)

    def _open_store(self):
        if not self.settings.history_enabled:
            self.hist_card.set_visible(False)
            return
        self.hist_card.set_visible(True)
        try:
            if self.settings.history_backend == "mongodb":
                self.store = history.MongoHistory(self.settings.mongodb_uri)
            else:
                self.store = history.SqliteHistory(os.path.join(DATA_DIR, "history.sqlite3"))
            self.store.prune(int(self.settings.history_retention_days or 0))
        except Exception as exc:  # noqa: BLE001
            log.warning("history unavailable: %s", exc)
            self.store = None
            self.hist_status.set_label(t("u_history_unavailable", exc))
            self.chart.set_data([], "", t("u_history_store_unavailable"))
            return
        self._load_chart()

    def _save_history(self, s):
        if self.store:
            try:
                self.store.save(s)
            except Exception as exc:  # noqa: BLE001
                log.warning("history save failed: %s", exc)
            self._load_chart()

    def _current_metric(self):
        i = self.metric_dd.get_selected()
        return history.METRICS[i] if i < len(history.METRICS) else history.METRICS[0]

    def _load_chart(self):
        if not self.store:
            return
        key, label, _ = self._current_metric()
        days = RANGES[self.range_dd.get_selected()]
        try:
            pts = self.store.query(key, days)
            total = self.store.count()
        except Exception as exc:  # noqa: BLE001
            self.hist_status.set_label(t("u_history_error", exc))
            return
        self.chart.set_data(pts, metric_label(key, label), t("history_no_data"))
        self.hist_status.set_label(f"{plural('u_points_shown', len(pts))} · "
                                   f"{plural('u_snapshots_stored', total, total, self._store_name())}")

    def _store_name(self) -> str:
        return t("u_local_sqlite") if self.store.name == "Local (SQLite)" else self.store.name

    def _export_csv(self, *_):
        if not self.store:
            self.toast(t("u_history_disabled"))
            return
        key, _, _ = self._current_metric()
        days = RANGES[self.range_dd.get_selected()]
        dlg = Gtk.FileDialog(title=t("u_export_title"), initial_name=f"moonphase-{key}.csv")

        def done(d, res):
            try:
                f = d.save_finish(res)
            except GLib.Error:
                return
            data = history.to_csv(key, self.store.query(key, days))
            with open(f.get_path(), "w", encoding="utf-8") as fh:
                fh.write(data)
            self.toast(t("u_saved", os.path.basename(f.get_path())))

        dlg.save(self, None, done)

    def _populate(self, *_):
        if not self.admin_unlocked:
            return
        if not self.store:
            self.toast(t("u_history_disabled"))
            return
        dlg = Adw.MessageDialog(transient_for=self, heading=t("u_populate_title"), body=t("u_populate_body"))
        spin = Gtk.SpinButton.new_with_range(1, 365, 1)
        spin.set_value(30)
        dlg.set_extra_child(spin)
        dlg.add_response("cancel", t("u_cancel"))
        dlg.add_response("go", t("u_populate"))
        dlg.set_response_appearance("go", Adw.ResponseAppearance.SUGGESTED)

        def on_resp(_d, r):
            if r != "go":
                return
            days = int(spin.get_value())
            store, lat, lon = self.store, self.settings.latitude, self.settings.longitude

            def work():
                n = history.backfill(store, days, lat, lon)
                GLib.idle_add(lambda: (self.toast(plural("u_added", n)), self._load_chart()) and False)

            threading.Thread(target=work, daemon=True).start()

        dlg.connect("response", on_resp)
        dlg.present()

    def _reset_history(self, *_):
        if not self.admin_unlocked:
            return
        if not self.store:
            self.toast(t("u_history_disabled"))
            return
        dlg = Adw.MessageDialog(transient_for=self, heading=t("u_reset_title"),
                                body=t("u_reset_body", self._store_name()))
        dlg.add_response("cancel", t("u_cancel"))
        dlg.add_response("delete", t("u_delete_all"))
        dlg.set_response_appearance("delete", Adw.ResponseAppearance.DESTRUCTIVE)

        def on_resp(_d, r):
            if r == "delete":
                self.store.clear()
                self._load_chart()
                self.toast(t("u_history_cleared"))

        dlg.connect("response", on_resp)
        dlg.present()

    # ── Notifications ────────────────────────────────────────────────────────

    def _maybe_notify(self, s):
        if not self.settings.notifications:
            return
        alerts = []
        storm = s.auroraKpIndex >= 5
        alert = (((self.feeds.weather or {}).get("data") or {}).get("alert") if self.feeds else None) or {}
        if alert.get("storm"):
            storm = True
        g_scale = alert.get("gScale")
        if isinstance(g_scale, (int, float)) and g_scale >= 1:
            storm = True
        kp = s.auroraKpIndex if s.auroraKpIndex >= 5 else alert.get("kp", s.auroraKpIndex)
        if storm:
            shown = kp if isinstance(kp, (int, float)) and kp >= 0 else s.auroraKpIndex
            alerts.append(("aurora", t("notif_aurora_title"), t("notif_aurora_body", shown if shown >= 0 else 5)))
        if s.daysUntilFullMoon == 0:
            alerts.append(("full0", t("notif_full_tonight_title"), t("notif_full_tonight_body", s.moonIlluminationPercent)))
        elif s.daysUntilFullMoon == 1:
            alerts.append(("full1", t("notif_full_tomorrow_title"),
                           t("notif_full_tomorrow_body", s.moonIlluminationPercent)))
        for key, title, body in alerts:
            if time.time() - self._notified.get(key, 0) < 6 * 3600:
                continue
            self._notified[key] = time.time()
            n = Gio.Notification.new(title)
            n.set_body(body)
            self.app.send_notification(key, n)
        self._notify_meteors(s)
        self._notify_passes()

    def _notify_meteors(self, s):
        if not self.settings.notify_meteors:
            return
        today = s.timestamp.astimezone(timezone.utc).date()
        due = [event for event in skyevents.meteor_showers(today) if event.days_from(today) == 0]
        if not due:
            return
        event = max(due, key=lambda item: item.zhr)
        outlook = {"name": skyevents.name_text(event), "cloud": None, "shower": {
            "key": event.key, "name": event.name, "date": event.date.isoformat(),
            "daysFromToday": 0, "zhr": event.zhr, "moonLitPercent": event.moon_lit}}
        alert = alerts.meteor_alert(outlook, self.settings.notified_meteor)
        if not alert:
            return
        self.settings.notified_meteor = alert["id"]
        self.settings.save()
        body = t("notif_meteor_body", alert["zhr"])
        if alert["moonLit"] is not None:
            body += " · " + t("notif_meteor_moon", int(round(alert["moonLit"])))
        note = Gio.Notification.new(t("notif_meteor_title", alert["name"]))
        note.set_body(body)
        self.app.send_notification("meteor-" + alert["id"], note)

    def _notify_passes(self):
        if not self.settings.notify_passes or not self.overhead:
            return
        now_ms = time.time() * 1000
        kept = alerts.prune_pass_ids(list(self.settings.notified_passes), now_ms)
        due = alerts.pass_alerts([item.as_alert() for item in self.overhead.passes], now_ms, kept)
        if not due:
            if kept != list(self.settings.notified_passes):
                self.settings.notified_passes = kept
                self.settings.save()
            return
        for item in due:
            passage = item["pass"]
            kept.append(item["id"])
            note = Gio.Notification.new(t("notif_pass_title", t("sat_" + passage["key"]), item["minutes"]))
            note.set_body(t("notif_pass_body", present.clock(passage["start"]), alerts.js_round(passage["maxEl"]),
                           t(passage["riseKey"]), t(passage["setKey"])))
            self.app.send_notification("pass-" + item["id"], note)
        self.settings.notified_passes = kept
        self.settings.save()

    # ── Settings ─────────────────────────────────────────────────────────────

    def set_compact(self, on: bool):
        """The compact strip of micro-cards. The full cards stay hidden while it is on."""
        self.settings.compact = bool(on)
        self.settings.save()
        self._syncing_compact = True
        self.compact_btn.set_active(bool(on))
        self._syncing_compact = False
        if getattr(self, "menu_panel", None) is not None:
            self.menu_panel.sync()
        if getattr(self, "board", None) is not None:
            self.board.reflow()

    def _on_compact_toggled(self, btn):
        if getattr(self, "_syncing_compact", False):
            return
        self.set_compact(btn.get_active())

    def set_units(self, key: str):
        self.settings.units = key
        self.settings.save()
        self._render()

    def set_flyby(self, key: str, on: bool):
        """One of the Flybys switches: planet trips, satellite passes or sky events."""
        setattr(self.settings, "flyby_" + key, on)
        self.moon_view.set_flyby(key, on)
        self.settings.save()

    def _on_theme(self, action, value):
        action.set_state(value)
        self.settings.theme = value.get_string()
        self.settings.save()
        self._apply_theme(self.settings.theme)

    def _on_night(self, action, value):
        action.set_state(value)
        self.settings.night_mode = value.get_boolean()
        self.settings.save()
        self._apply_theme(self.settings.theme)

    def _apply_theme(self, key: str):
        """Apply a palette from themes.THEMES, or follow the desktop for 'system'.
        Night mode replaces either, as on Android: red light protects dark-adapted eyes."""
        night = self.settings.night_mode
        theme = themes.NIGHT if night else themes.get(key)
        # The theme choice is kept but can't be changed while night mode replaces it.
        self.theme_act.set_enabled(not night)
        widgets.PALETTE["night"] = night
        manager = Adw.StyleManager.get_default()
        if theme is None:
            manager.set_color_scheme(Adw.ColorScheme.DEFAULT)
            self.theme_provider.load_from_data(b"")
            widgets.PALETTE.update(moon=widgets.DEFAULT_MOON_RGB, chart=widgets.DEFAULT_CHART_RGB)
            self._sync_moon_palette()
        else:
            manager.set_color_scheme(Adw.ColorScheme.FORCE_DARK if theme.dark else Adw.ColorScheme.FORCE_LIGHT)
            # libadwaita 1.6+ (the snap's GNOME runtime) takes colours as CSS variables.
            variables = (Adw.get_major_version(), Adw.get_minor_version()) >= (1, 6)
            self.theme_provider.load_from_data(themes.css(theme, variables).encode())
            widgets.PALETTE.update(moon=themes.rgb(theme.moon), chart=themes.rgb(theme.accent),
                                   light=not theme.dark, glow=themes.moon_glow(theme.key, theme.dark))
        for icon in self.phase_icons:
            icon.queue_draw()
        for card in self.cards.values():
            card.icon.set_visible(bool(card.icon.get_label()) and not night)
        self.chart.queue_draw()
        self.moon_view.queue_draw()
        self._render()                  # the sky calendar's emoji come and go with night mode

    def _sync_moon_palette(self, *_):
        """With 'Follow System', the animated moon follows the desktop's light/dark style."""
        if not self.settings.night_mode and themes.get(self.settings.theme) is None:
            dark = Adw.StyleManager.get_default().get_dark()
            widgets.PALETTE.update(light=not dark, glow=themes.moon_glow(themes.SYSTEM, dark))
            self.moon_view.queue_draw()

    def _on_moon_style(self, btn):
        self.settings.moon_style = "ascii" if btn.get_active() else "drawn"
        self.moon_stack.set_visible_child_name(self.settings.moon_style)
        self.settings.save()

    def _show_prefs(self, *_):
        s = self.settings
        win = Adw.PreferencesWindow(transient_for=self, modal=True, title=t("u_preferences"))
        page = Adw.PreferencesPage()
        win.add(page)

        display = Adw.PreferencesGroup(title=t("u_display"))
        night = Adw.SwitchRow(title=t("u_night_mode"), subtitle=t("u_night_mode_sub"), active=s.night_mode)
        night.connect("notify::active",
                      lambda row, _p: self.night_act.change_state(GLib.Variant.new_boolean(row.get_active())))
        display.add(night)
        tours = Adw.SwitchRow(title=t("u_animations"), subtitle=t("u_animations_sub"), active=s.rocket_tours)

        def on_tours(row, _p):
            s.rocket_tours = row.get_active()
            self.moon_view.tours_enabled = s.rocket_tours   # a tour in progress still lands
            s.save()
        tours.connect("notify::active", on_tours)
        display.add(tours)

        # Language: the window's text is built once, so a change applies on the next start.
        codes = [i18n.SYSTEM, *i18n.LANGUAGES]
        lang = Adw.ComboRow(title=t("w_language"), subtitle=t("u_language_sub"),
                            model=Gtk.StringList.new([t("u_language_system")] + [i18n.NAMES[c] for c in i18n.LANGUAGES]))
        lang.set_selected(codes.index(s.language) if s.language in codes else 0)

        def on_language(row, _p):
            choice = codes[row.get_selected()]
            if choice != s.language:
                s.language = choice
                s.save()
                self.toast(t("u_language_restart"))
        lang.connect("notify::selected", on_language)
        display.add(lang)
        page.add(display)


        loc = Adw.PreferencesGroup(title=t("u_location"), description=t("u_location_sub"))
        lat = Adw.SpinRow.new_with_range(-90, 90, 0.0001)
        lat.set_title(t("u_latitude"))
        lat.set_subtitle(t("u_latitude_sub"))
        lat.set_digits(4)
        lat.set_value(s.latitude)
        lon = Adw.SpinRow.new_with_range(-180, 180, 0.0001)
        lon.set_title(t("u_longitude"))
        lon.set_subtitle(t("u_longitude_sub"))
        lon.set_digits(4)
        lon.set_value(s.longitude)
        loc.add(lat)
        loc.add(lon)
        page.add(loc)

        hist = Adw.PreferencesGroup(title=t("u_history"))
        h_on = Adw.SwitchRow(title=t("u_store_history"), active=s.history_enabled)
        backend = Adw.ComboRow(title=t("u_storage"), model=Gtk.StringList.new([t("u_local_sqlite"), "MongoDB"]))
        backend.set_selected(1 if s.history_backend == "mongodb" else 0)
        uri = Adw.EntryRow(title=t("u_mongo_uri"))
        uri.set_text(s.mongodb_uri)
        keep = Adw.SpinRow.new_with_range(0, 3650, 1)
        keep.set_title(t("u_retention"))
        keep.set_subtitle(t("u_retention_sub"))
        keep.set_value(s.history_retention_days)
        for r in (h_on, backend, uri, keep):
            hist.add(r)
        page.add(hist)

        other = Adw.PreferencesGroup(title=t("u_integrations"))
        notif = Adw.SwitchRow(title=t("u_notifications"), subtitle=t("u_notifications_sub"), active=s.notifications)
        aw_on = Adw.SwitchRow(title=t("u_awtrix"), active=s.awtrix_enabled)
        aw_host = Adw.EntryRow(title=t("u_awtrix_url"))
        aw_host.set_text(s.awtrix_host)
        for r in (notif, aw_on, aw_host):
            other.add(r)
        page.add(other)

        def on_close(*_):
            old_hist = (s.history_enabled, s.history_backend, s.mongodb_uri, s.history_retention_days)
            s.latitude, s.longitude = lat.get_value(), lon.get_value()
            s.history_enabled = h_on.get_active()
            s.history_backend = "mongodb" if backend.get_selected() == 1 else "sqlite"
            s.mongodb_uri = uri.get_text().strip()
            s.history_retention_days = int(keep.get_value())
            s.notifications = notif.get_active()
            s.awtrix_enabled = aw_on.get_active()
            s.awtrix_host = aw_host.get_text().strip()
            s.save()
            if old_hist != (s.history_enabled, s.history_backend, s.mongodb_uri, s.history_retention_days):
                self._open_history()
            self._recompute_local()
            return False

        win.connect("close-request", on_close)
        win.present()

    def _open_uri(self, uri: str):
        """Open a link in the browser, or a mailto: link in the mail app."""
        Gtk.UriLauncher.new(uri).launch(self, None, self._on_uri_opened)

    def _on_uri_opened(self, launcher, result):
        try:
            launcher.launch_finish(result)
        except GLib.Error as err:
            log.warning("Could not open %s: %s", launcher.get_uri(), err.message)
            self.toast(launcher.get_uri())

    def toast(self, msg: str):
        self.toasts.add_toast(Adw.Toast(title=msg, timeout=3))
