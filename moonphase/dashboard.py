"""The cards, compact strip, television page and layout controls added for the web dashboard.

Calculated pictures (tides, tonight, the orrery, the orbit rings) run on this computer.
Space weather, solar activity, launches, close approaches, comets, meteor showers and the
compact cards come from the public getorbitly.app JSON, the same routes the web app uses.
"""

from __future__ import annotations

import time
from datetime import datetime, timezone

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Gdk", "4.0")
from gi.repository import Gdk, GLib, Gtk  # noqa: E402

from . import astro, feeds, i18n, present, skypos, tides, tvlogic
from .i18n import t
from .views import ApproachSketch, GroundMap, OrbitRings, Orrery, RadiantSky, Series, TideCurve, ZenithCompass
from .window import Card

# Flow cards in the web dashboard's default order. History stays full width underneath.
FLOW = (
    "moon", "radiant", "tides", "tonight", "solar", "earth", "aurora", "solaract",
    "near", "passes", "deep", "events", "sky", "launches", "asteroids", "comets",
)
FEED_CARDS = ("aurora", "solaract", "launches", "asteroids", "comets", "radiant", "passes")
_SPEEDS = (1, 7, 30)
_PLANETS = {
    "Mercury": astro.MERCURY, "Venus": astro.VENUS, "Earth": astro.EARTH, "Mars": astro.MARS,
    "Jupiter": astro.JUPITER, "Saturn": astro.SATURN, "Uranus": astro.URANUS,
    "Neptune": astro.NEPTUNE, "Pluto": astro.PLUTO,
}


def _clear(box: Gtk.Widget):
    """Remove every child. A FlowBox's own children are wrappers around the cards."""
    child = box.get_first_child()
    while child is not None:
        nxt = child.get_next_sibling()
        inner = child.get_child() if isinstance(child, Gtk.FlowBoxChild) else None
        box.remove(inner if inner is not None else child)
        child = nxt


def _source_button(card: Card) -> Gtk.Label:
    label = Gtk.Label(xalign=0, wrap=True, max_width_chars=36, margin_top=4, margin_bottom=4,
                      margin_start=8, margin_end=8)
    pop = Gtk.Popover()
    pop.set_child(label)
    button = Gtk.MenuButton(icon_name="dialog-information-symbolic", popover=pop,
                            tooltip_text=t("src_title"), css_classes=["flat"])
    card.header.append(button)
    return label


def _max_button(card: Card, callback) -> Gtk.Button:
    button = Gtk.Button(icon_name="view-fullscreen-symbolic", tooltip_text=t("card_maximize"),
                        css_classes=["flat"])
    button.connect("clicked", lambda *_: callback())
    card.header.append(button)
    return button


class Board:
    def __init__(self, win):
        self.win = win
        self._max = None
        self._tour = False
        self._tour_i = 0
        self._tour_ids: list[str] = []
        self._empty: set[str] = set(FEED_CARDS)
        self._tide_pin = False
        self._tide_write = False
        self._report: tides.Report | None = None
        self._more = False
        self._approach_i = 0
        self._approach_hold = False
        self._approach_wait = 0
        self._micro_stamp = None
        self.tv_state = None
        self._tv_timer = 0
        self._inhibit = 0
        self._build_cards()
        self._build_compact()
        self._build_tv()
        self._pack()
        GLib.timeout_add_seconds(1, self._tick)
        win._syncing_compact = True
        win.compact_btn.set_active(bool(win.settings.compact))
        win._syncing_compact = False
        key = Gtk.EventControllerKey()
        key.connect("key-pressed", self._on_key)
        win.add_controller(key)

    # ── Building ─────────────────────────────────────────────────────────────

    def _new(self, title: str) -> Card:
        card = Card(title)
        card.set_size_request(340, -1)
        return card

    def _build_cards(self):
        win = self.win
        win.radiant_card = self._new(t("rad_card"))
        win.tides_card = self._new(t("card_tides"))
        win.tonight_card = self._new(t("card_tonight"))
        win.aurora_card = self._new(t("swx_title"))
        win.solaract_card = self._new(t("sol_title"))
        win.launches_card = self._new(t("card_launches"))
        win.asteroids_card = self._new(t("card_asteroids"))
        win.comets_card = self._new(t("card_comets"))
        win.passes_card = self._new(t("card_passes"))
        win.cards = {
            "moon": win.moon_card, "radiant": win.radiant_card, "tides": win.tides_card,
            "tonight": win.tonight_card, "solar": win.sol_card, "earth": win.earth_card,
            "aurora": win.aurora_card, "solaract": win.solaract_card, "near": win.near_card,
            "deep": win.deep_card, "events": win.events_card, "sky": win.sky_card,
            "launches": win.launches_card, "asteroids": win.asteroids_card,
            "comets": win.comets_card, "passes": win.passes_card, "history": win.hist_card,
        }
        self.sources = {cid: _source_button(card) for cid, card in win.cards.items()}
        self.max_btns = {cid: _max_button(card, lambda cid=cid: self.maximize(cid)) for cid, card in win.cards.items()}

        self.radiant = RadiantSky()
        win.radiant_card.append(self.radiant)
        win.radiant_card.use_grid()
        self.radiant_note = Gtk.Label(xalign=0, wrap=True, css_classes=["mp-note"])
        win.radiant_card.append(self.radiant_note)

        self.tide_curve = TideCurve()
        win.tides_card.append(self.tide_curve)
        self.tide_scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, tides.SAMPLE_COUNT - 1, 1)
        self.tide_scale.set_draw_value(False)
        self.tide_scale.connect("value-changed", self._on_tide_scale)
        win.tides_card.append(self.tide_scale)
        self.tide_play = Gtk.ToggleButton(label=t("tides_play"), css_classes=["flat"])
        self.tide_play.connect("toggled", lambda btn: btn.set_label(t("orrery_pause") if btn.get_active() else t("tides_play")))
        win.tides_card.append(self.tide_play)
        win.tides_card.use_grid()
        for key, label in (("index", t("tides_index")), ("regime", t("u_tide_regime")),
                           ("spring", t("tides_next_spring")), ("neap", t("tides_next_neap")),
                           ("high", t("u_eq_high")), ("low", t("u_eq_low"))):
            win.tides_card.row(key, label, "")
        for text in (t("u_eq_times"), t("tides_disclaimer")):
            win.tides_card.append(Gtk.Label(label=text, xalign=0, wrap=True, css_classes=["mp-note"]))

        win.tonight_card.use_grid()
        self.more_btn = Gtk.Button(label=t("tonight_more"), css_classes=["flat"], halign=Gtk.Align.START)
        self.more_btn.connect("clicked", self._toggle_more)
        win.tonight_card.append(self.more_btn)

        self.orrery = Orrery()
        solar_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        solar_box.append(self.orrery)
        self.orrery_label = Gtk.Label(xalign=0)
        solar_box.append(self.orrery_label)
        controls = Gtk.Box(spacing=6)
        self.orrery_play = Gtk.ToggleButton(label=t("orrery_play"), css_classes=["flat"])
        self.orrery_play.connect("toggled", lambda btn: btn.set_label(t("orrery_pause") if btn.get_active() else t("orrery_play")))
        self.speed = Gtk.DropDown.new_from_strings([t("orrery_day"), t("orrery_week"), t("orrery_month")])
        self.inner_btn = Gtk.ToggleButton(label=t("orrery_inner"), css_classes=["flat"])
        self.full_btn = Gtk.ToggleButton(label=t("orrery_full"), group=self.inner_btn, css_classes=["flat"])
        self.inner_btn.set_active(True)
        self.angled_btn = Gtk.ToggleButton(label=t("orrery_angled"), css_classes=["flat"])
        self.top_btn = Gtk.ToggleButton(label=t("orrery_top"), group=self.angled_btn, css_classes=["flat"])
        self.angled_btn.set_active(True)
        for btn in (self.orrery_play, self.inner_btn, self.full_btn, self.angled_btn, self.top_btn):
            controls.append(btn)
        controls.append(self.speed)
        solar_box.append(controls)
        self.inner_btn.connect("toggled", self._sync_orrery)
        self.angled_btn.connect("toggled", self._sync_orrery)
        win.sol_card.insert_child_after(solar_box, win.sol_card.header)

        self.kp = Series("kp")
        win.aurora_card.append(self.kp)
        win.aurora_card.use_grid()
        self.chance = Gtk.Label(xalign=0, css_classes=["mp-note"])
        win.aurora_card.append(self.chance)

        self.spark = Series("flux")
        win.solaract_card.append(self.spark)
        win.solaract_card.use_grid()

        self.rings = OrbitRings()
        win.near_card.insert_child_after(self.rings, win.near_card.header)
        self.crew_chip = Gtk.Label(xalign=0, css_classes=["mp-note"], visible=False)
        win.near_card.append(self.crew_chip)
        win.near_card.append(Gtk.Label(label=t("u_orbit_spread"), xalign=0, wrap=True, css_classes=["mp-note"]))

        win.launches_card.use_grid()
        win.asteroids_card.use_grid()
        self.approach = ApproachSketch()
        win.asteroids_card.insert_child_after(self.approach, win.asteroids_card.header)
        self.hold_btn = Gtk.ToggleButton(label=t("orrery_pause"), css_classes=["flat"], halign=Gtk.Align.START)
        self.hold_btn.connect("toggled", self._on_hold)
        win.asteroids_card.append(self.hold_btn)
        win.asteroids_card.append(Gtk.Label(label=t("u_schematic"), xalign=0, wrap=True, css_classes=["mp-note"]))
        win.comets_card.use_grid()

        self.ground = GroundMap()
        self.compass = ZenithCompass()
        sky_row = Gtk.Box(spacing=8)
        sky_row.append(self.ground)
        sky_row.append(self.compass)
        win.passes_card.append(sky_row)
        win.passes_card.use_grid()
        self.passes_note = Gtk.Label(label=t("passes_calculated"), xalign=0, wrap=True, css_classes=["mp-note"])
        win.passes_card.append(self.passes_note)

        for cid, text in (
            ("moon", "u_calc"), ("solar", "u_calc"), ("earth", "u_calc"), ("deep", "u_calc"),
            ("events", "u_calc"), ("tides", "u_calc"), ("tonight", "u_calc"), ("sky", "u_calc"),
            ("history", "u_calc"), ("near", "u_calc"),
        ):
            self.sources[cid].set_label(t(text))

    def _build_compact(self):
        self.compact_sw = Gtk.ScrolledWindow(vscrollbar_policy=Gtk.PolicyType.NEVER,
                                             hscrollbar_policy=Gtk.PolicyType.AUTOMATIC,
                                             visible=False, margin_top=12, margin_start=16, margin_end=16)
        self.compact_sw.set_min_content_height(210)
        self.compact_box = Gtk.Box(spacing=12)
        self.compact_sw.set_child(self.compact_box)
        self.win._outer.prepend(self.compact_sw)

    def _build_tv(self):
        self.tv_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=18, css_classes=["mp-tv"])
        self.tv_box.set_hexpand(True)
        self.tv_box.set_vexpand(True)
        bar = Gtk.Box(margin_start=28, margin_end=28, margin_top=18)
        brand = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, hexpand=True, halign=Gtk.Align.START)
        brand.append(Gtk.Label(label="Orbitly", xalign=0, css_classes=["title-1"]))
        brand.append(Gtk.Label(label=t("tv_almost"), xalign=0, css_classes=["dim-label"]))
        bar.append(brand)
        self.tv_clock = Gtk.Label(css_classes=["title-2"])
        bar.append(self.tv_clock)
        self.tv_box.append(bar)
        self.tv_kicker = Gtk.Label(css_classes=["mp-kicker"])
        self.tv_lines = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8, halign=Gtk.Align.CENTER,
                                valign=Gtk.Align.CENTER, vexpand=True)
        stage = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12, vexpand=True)
        stage.append(self.tv_kicker)
        stage.append(self.tv_lines)
        self.tv_box.append(stage)
        self.tv_upcoming = Gtk.Box(spacing=16, halign=Gtk.Align.CENTER)
        upcoming = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        upcoming.append(Gtk.Label(label=t("tv_upcoming"), css_classes=["dim-label"]))
        upcoming.append(self.tv_upcoming)
        self.tv_box.append(upcoming)
        controls = Gtk.Box(spacing=12, halign=Gtk.Align.CENTER, margin_bottom=12)
        self.tv_count = Gtk.Label()
        self.tv_pause = Gtk.Button(label=t("tv_pause"))
        self.tv_pause.connect("clicked", lambda *_: self._tv_command("pause"))
        controls.append(self.tv_count)
        controls.append(self.tv_pause)
        self.tv_box.append(controls)
        self.tv_prompt = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12, visible=False,
                                 halign=Gtk.Align.CENTER, valign=Gtk.Align.CENTER,
                                 css_classes=["card", "mp-card"])
        self.tv_prompt.append(Gtk.Label(label=t("tv_exit_title"), css_classes=["title-1"]))
        actions = Gtk.Box(spacing=12, halign=Gtk.Align.CENTER)
        stay = Gtk.Button(label=t("tv_exit_stay"))
        leave = Gtk.Button(label=t("tv_exit_leave"), css_classes=["destructive-action"])
        stay.connect("clicked", lambda *_: self._tv_command("enter"))
        leave.connect("clicked", lambda *_: self._tv_leave())
        actions.append(stay)
        actions.append(leave)
        self.tv_prompt.append(actions)
        self.tv_prompt.set_halign(Gtk.Align.CENTER)
        self.tv_prompt.set_valign(Gtk.Align.CENTER)
        self.tv_kicker.get_parent().prepend(self.tv_prompt)
        self.tv_box.add_css_class("mp-tv")
        self.tv_root = self.tv_box
        self._tv_on = False

    def mount(self, _overlay: Gtk.Overlay):
        """The window puts the television page on its own stack page."""
        return

    def _pack(self):
        flow = self.win._flow
        for cid in FLOW:
            card = self.win.cards[cid]
            card.card_id = cid
            if card.get_parent() is None:
                flow.append(card)
        self.win.hist_card.card_id = "history"
        self.reflow()

    # ── Layout ───────────────────────────────────────────────────────────────

    def order(self) -> list[str]:
        saved = [cid for cid in self.win.settings.card_order if cid in FLOW]
        if not self.win.settings.card_order:
            return list(FLOW)
        for cid in FLOW:
            if cid not in saved:
                saved.append(cid)
        return saved

    def reflow(self):
        flow = self.win._flow
        order = {cid: i for i, cid in enumerate(self.order())}

        def sort(a, b, _data):
            ia = order.get(getattr(a.get_child(), "card_id", ""), 99)
            ib = order.get(getattr(b.get_child(), "card_id", ""), 99)
            return (ia > ib) - (ia < ib)

        flow.set_sort_func(sort, None)
        for cid in FLOW:
            self.win.cards[cid].set_visible(self._shown(cid))
        self.win.hist_card.set_visible(self._shown("history"))
        compact = bool(self.win.settings.compact) and not self._max and not self._tour
        self.compact_sw.set_visible(compact)
        flow.set_visible(not compact)
        for cid, button in self.max_btns.items():
            on = self._max == cid
            button.set_icon_name("view-restore-symbolic" if on else "view-fullscreen-symbolic")
            button.set_tooltip_text(t("card_restore") if on else t("card_maximize"))

    def _shown(self, cid: str) -> bool:
        hidden = set(self.win.settings.card_hidden or [])
        if cid in hidden:
            return False
        if self._max:
            return cid == self._max
        if self._tour:
            return cid == (self._tour_ids[self._tour_i] if self._tour_ids else None)
        if self.win.settings.compact:
            return False
        if cid in self._empty:
            return False
        return True

    def maximize(self, cid: str | None):
        self._tour = False
        self._max = None if self._max == cid else cid
        self.reflow()

    def set_compact(self, on: bool):
        self.win.set_compact(on)

    # ── Tour ─────────────────────────────────────────────────────────────────

    def toggle_tour(self):
        if self._tour:
            self.stop_tour()
        else:
            self.start_tour()

    def start_tour(self):
        ids = [cid for cid in self.order() if cid not in set(self.win.settings.card_hidden or []) and cid not in self._empty]
        if "history" not in set(self.win.settings.card_hidden or []):
            ids.append("history")
        if not ids:
            return
        self._tour_ids = ids
        self._tour_i = 0
        self._tour = True
        self._max = None
        self._tour_wait = 0
        self.reflow()
        self.win.status_lbl.set_label(self._caption())

    def stop_tour(self):
        self._tour = False
        self.reflow()

    def _caption(self) -> str:
        cid = self._tour_ids[self._tour_i]
        card = self.win.cards[cid]
        # The visible title is the second label in the header's title box.
        title = card.header.get_first_child().get_last_child()
        return title.get_label() if isinstance(title, Gtk.Label) else cid

    def _step_tour(self, delta: int):
        if not self._tour_ids:
            return
        self._tour_i = (self._tour_i + delta) % len(self._tour_ids)
        if not self.win.settings.tour_loop and delta > 0 and self._tour_i == 0:
            self.stop_tour()
            return
        self.reflow()
        self.win.status_lbl.set_label(self._caption())

    # ── Television ───────────────────────────────────────────────────────────

    def toggle_tv(self):
        if self._tv_on:
            self.leave_tv()
        else:
            self.enter_tv()

    def enter_tv(self):
        cards = self.win.feeds.micro if self.win.feeds and self.win.feeds.micro else []
        ready = [c for c in cards if c.get("ready")]
        self.tv_state = tvlogic.create(len(ready) or len(tvlogic.CARD_ORDER), int(time.time() * 1000))
        self._tv_cards = ready
        self._tv_on = True
        self.win.stack.set_visible_child_name("tv")
        self.win.fullscreen()
        if not self._inhibit:
            self._inhibit = self.win.app.inhibit(self.win, Gtk.ApplicationInhibitFlags.IDLE, "Orbitly television")
        if not self._tv_timer:
            self._tv_timer = GLib.timeout_add(200, self._tv_tick)
        self._paint_tv()

    def leave_tv(self):
        self._tv_on = False
        self.tv_prompt.set_visible(False)
        if getattr(self.win, "stack", None) is not None:
            self.win.stack.set_visible_child_name("dash")
        if self.win.is_fullscreen():
            self.win.unfullscreen()
        if self._inhibit:
            self.win.app.uninhibit(self._inhibit)
            self._inhibit = 0
        if self._tv_timer:
            GLib.source_remove(self._tv_timer)
            self._tv_timer = 0

    def _tv_cards_now(self) -> list[dict]:
        cards = self.win.feeds.micro if self.win.feeds and self.win.feeds.micro else []
        by = tvlogic.by_card(cards)
        ordered = [by[cid] for cid in tvlogic.CARD_ORDER if cid in by and by[cid].get("ready")]
        return ordered or [c for c in cards if c.get("ready")]

    def _tv_command(self, command: str):
        if not self.tv_state:
            return
        now = int(time.time() * 1000)
        self.tv_state = tvlogic.apply(self.tv_state, command, now)
        if self.tv_state.get("exit"):
            self.win.app.quit()
            return
        self._paint_tv()

    def _tv_leave(self):
        """Confirming Exit closes Orbitly."""
        self.win.app.quit()

    def _tv_tick(self):
        if not self._tv_on or not self.tv_state:
            self._tv_timer = 0
            return False
        now = int(time.time() * 1000)
        cards = self._tv_cards_now()
        if cards and (not self._tv_cards or len(cards) != self.tv_state["count"]):
            self._tv_cards = cards
            self.tv_state["count"] = len(cards)
            self.tv_state["index"] %= len(cards)
        self.tv_state = tvlogic.apply(self.tv_state, "tick", now)
        if self.tv_state.get("exit"):
            self.win.app.quit()
            return False
        self._paint_tv()
        return True

    def _paint_tv(self):
        cards = getattr(self, "_tv_cards", None) or self._tv_cards_now()
        self._tv_cards = cards
        state = self.tv_state
        if not state or not cards:
            self.tv_kicker.set_label(t("w_waiting"))
            _clear(self.tv_lines)
            self.tv_prompt.set_visible(bool(state and state.get("prompt")))
            return
        index = state["index"] % len(cards)
        card = cards[index]
        self.tv_kicker.set_label(card.get("kicker") or "")
        lines = present.micro_lines(card)
        if state.get("detail"):
            data = card.get("data") or {}
            for key, value in data.items():
                if key == "moonset" or isinstance(value, (dict, list)):
                    continue
                lines.append(f"{key} {value}")
        _clear(self.tv_lines)
        for line in lines:
            self.tv_lines.append(Gtk.Label(label=line, css_classes=["title-2"], wrap=True))
        _clear(self.tv_upcoming)
        for at in tvlogic.upcoming(len(cards), index):
            nxt = cards[at]
            self.tv_upcoming.append(Gtk.Label(label=nxt.get("title") or nxt.get("card") or ""))
        self.tv_count.set_label(f"{index + 1} / {len(cards)}")
        self.tv_pause.set_label(t("tv_resume") if state.get("paused") else t("tv_pause"))
        self.tv_clock.set_label(datetime.now().astimezone().strftime("%H:%M"))
        self.tv_prompt.set_visible(bool(state.get("prompt")))

    # ── Data ─────────────────────────────────────────────────────────────────

    def refresh(self):
        snap = self.win.snapshot
        if not snap:
            return
        self._fill_tides(snap)
        self._fill_tonight(snap)
        self._fill_solar(snap)
        self._fill_rings(snap)
        self._fill_overhead(snap)
        self._fill_feeds(snap)
        self._rebuild_compact()
        self.reflow()

    def _fill_tides(self, snap):
        report = tides.report(snap.timestamp)
        self._report = report
        self.tide_curve.samples = [sample.amplitude for sample in report.samples]
        if not self._tide_pin:
            self._tide_write = True
            self.tide_scale.set_value(report.now_index)
            self._tide_write = False
        self._show_tide(snap)

    def _on_tide_scale(self, _scale):
        if self._tide_write:
            return
        self._tide_pin = True
        if self.win.snapshot:
            self._show_tide(self.win.snapshot)

    def _show_tide(self, snap):
        report = self._report
        if not report:
            return
        index = int(self.tide_scale.get_value())
        index = max(0, min(index, len(report.samples) - 1))
        sample = report.samples[index]
        self.tide_curve.index = index
        self.tide_curve.queue_draw()
        card = self.win.tides_card
        card.set("index", i18n.number(sample.amplitude, 2))
        card.set("regime", t({"spring": "u_tide_spring", "neap": "u_tide_neap"}.get(sample.regime, "u_tide_moderate")))
        card.set("spring", present.day_clock(report.next_spring))
        card.set("neap", present.day_clock(report.next_neap))
        when = sample.when if self._tide_pin else snap.timestamp
        high, low = tides.equilibrium_at(when, snap.longitude)
        card.set("high", present.clock(high))
        card.set("low", present.clock(low))

    def _toggle_more(self, *_):
        self._more = not self._more
        self.more_btn.set_label(t("tonight_less") if self._more else t("tonight_more"))
        if self.win.snapshot:
            self._fill_tonight(self.win.snapshot)

    def _fill_tonight(self, snap):
        card = self.win.tonight_card
        card.clear_rows()
        sun = skypos.sun_altitude_deg(snap.timestamp, snap.latitude, snap.longitude)
        card.row("sky", present.sky_line(sun), f"{i18n.number(sun, 0)}°")
        card.row("_h", t("u_altitude_now"), "", header=True)
        for name, alt in skypos.planet_altitudes(snap.timestamp, snap.latitude, snap.longitude, self._more):
            card.row(name, t("planet_" + name.lower()), f"{i18n.number(alt, 0)}°")

    def _sync_orrery(self, *_):
        self.orrery.inner = self.inner_btn.get_active()
        self.orrery.angled = self.angled_btn.get_active()
        self.orrery.queue_draw()

    def _fill_solar(self, snap):
        if not self.orrery_play.get_active():
            self.orrery.when = snap.timestamp
        self._sync_orrery()
        name = self.orrery.selected
        planet = _PLANETS.get(name)
        if not planet:
            return
        when = self.orrery.when
        sun = astro.sun_distance_au(when) if name == "Earth" else planet.heliocentric_au(when)
        self.orrery_label.set_label(
            f"{t('planet_' + name.lower())} · {t('orrery_from_sun')} {i18n.number(sun, 2)} AU")

    def _fill_rings(self, snap):
        bodies = []
        for name, alt in (("ISS", snap.issAltitudeKm), ("Tiangong", snap.tiangongAltitudeKm),
                          ("Hubble", snap.hubbleAltitudeKm), ("Starlink", orbits_alt("starlink")),
                          ("Kuiper", orbits_alt("kuiper"))):
            bodies.append((name, alt))
        self.rings.bodies = bodies
        self.rings.queue_draw()

    def _fill_feeds(self, snap):
        bundle = self.win.feeds
        empty = set()
        now = snap.timestamp
        if not bundle or not present.kp_points(bundle.weather):
            empty.add("aurora")
        else:
            self._rows(self.win.aurora_card, present.weather_lines(bundle.weather))
            self.kp.kp = present.kp_points(bundle.weather)
            self.kp.queue_draw()
            points = ((bundle.oval or {}).get("data") or {}).get("points")
            chance = feeds.chance_at(points, snap.latitude, snap.longitude) if points else None
            self.chance.set_label("" if chance is None else t("swx_chance", int(round(chance))))
            self.sources["aurora"].set_label((bundle.weather or {}).get("attribution") or "")
        if not bundle or not present.solar_lines(bundle.solar):
            empty.add("solaract")
        else:
            self._rows(self.win.solaract_card, present.solar_lines(bundle.solar))
            self.spark.flux = present.solar_series(bundle.solar)
            self.spark.queue_draw()
            self.sources["solaract"].set_label((bundle.solar or {}).get("attribution") or "")
        upcoming = feeds.future_launches(bundle.launches, now) if bundle else []
        if not upcoming:
            empty.add("launches")
        else:
            self._list(self.win.launches_card, [
                (item.get("missionName") or item.get("name") or "", present.day_clock(present._iso(item["net"]))
                 if present._iso(item.get("net")) else "")
                for item in upcoming[:6]
            ])
            self.sources["launches"].set_label((bundle.launches or {}).get("attribution") or "")
        crew = feeds.next_crewed(bundle.launches, now) if bundle else None
        self.crew_chip.set_visible(bool(crew))
        if crew:
            when = present._iso(crew.get("net"))
            self.crew_chip.set_label("★ " + (crew.get("missionName") or crew.get("name") or "")
                                     + (" · " + present.day_clock(when) if when else ""))
        approaches = ((bundle.asteroids or {}).get("data") or {}).get("approaches") if bundle else None
        if not approaches:
            empty.add("asteroids")
        else:
            self._approach_rows = approaches
            self._show_approach()
            self.sources["asteroids"].set_label((bundle.asteroids or {}).get("attribution") or "")
        comets = ((bundle.comets or {}).get("data") or {}).get("comets") if bundle else None
        if not comets:
            empty.add("comets")
        else:
            self._list(self.win.comets_card, [
                (item.get("fullname") or "", t("comet_mag", i18n.number(item.get("eventMag") or 0, 1))
                 + " · " + str(item.get("eventDate") or ""))
                for item in comets[:5]
            ])
            self.sources["comets"].set_label((bundle.comets or {}).get("attribution") or "")
        overhead = getattr(self.win, "overhead", None)
        if not overhead or not overhead.tracks:
            empty.add("passes")
        showers = present.shower_rows(bundle.showers) if bundle else []
        if not showers:
            empty.add("radiant")
        else:
            self._show_radiant(showers, present.highlight_id(bundle.showers))
            self.sources["radiant"].set_label((bundle.showers or {}).get("attribution") or "")
        self._empty = empty

    def _rows(self, card: Card, rows: list[tuple[str, str]]):
        card.clear_rows()
        for i, (label, value) in enumerate(rows):
            card.row(f"r{i}", label, value)

    def _list(self, card: Card, rows: list[tuple[str, str]]):
        card.clear_rows()
        for i, (label, value) in enumerate(rows):
            card.row(f"r{i}", label, value)

    def _fill_overhead(self, snap):
        overhead = getattr(self.win, "overhead", None)
        if not overhead:
            return
        self.ground.tracks = overhead.tracks
        self.ground.now = overhead.now
        self.ground.observer = (snap.latitude, snap.longitude)
        self.ground.queue_draw()
        self.compass.look = overhead.look
        self.compass.arc = overhead.arc
        self.compass.queue_draw()
        card = self.win.passes_card
        if not overhead.passes:
            card.clear_rows()
            card.row("empty", t("passes_empty"), "")
        else:
            self._list(card, [
                (t("sat_" + item.key) + (" · " + t("passes_visible") if item.visible else ""),
                 present.day_clock(item.start) + " · " + t("passes_max", item.max_el) + " · "
                 + t("passes_rise_set", t(item.rise_key), t(item.set_key)))
                for item in overhead.passes[:8]
            ])
        if overhead.attribution:
            self.passes_note.set_label(t("passes_calculated") + " " + overhead.attribution)

    def _show_radiant(self, showers: list[dict], highlight: str):
        chosen = next((s for s in showers if s.get("id") == highlight), showers[0])
        self.radiant.stars = chosen.get("guideStars") or []
        self.radiant.ra = float(chosen.get("radiantRaDeg") or 0)
        self.radiant.dec = float(chosen.get("radiantDecDeg") or 0)
        self.radiant.zhr = int(chosen.get("zhr") or 0)
        self.radiant.queue_draw()
        bits = [chosen.get("name") or "", present.rating_word(chosen.get("peakMoonRating") or "")]
        self.radiant_note.set_label(" · ".join(bit for bit in bits if bit))
        self._list(self.win.radiant_card, [
            (item.get("name") or "", f"ZHR {i18n.number(item.get('zhr') or 0)} · {present._days(item.get('daysToPeak'))}")
            for item in showers
        ])

    def _on_hold(self, btn):
        self._approach_hold = btn.get_active()
        btn.set_label(t("orrery_play") if btn.get_active() else t("orrery_pause"))

    def _show_approach(self):
        rows = getattr(self, "_approach_rows", None) or []
        if not rows:
            return
        self._approach_i %= len(rows)
        item = rows[self._approach_i]
        try:
            distance = float(item.get("distanceLd") or 0)
        except (TypeError, ValueError):
            distance = 0
        self.approach.distance_ld = distance
        self.approach.queue_draw()
        self._list(self.win.asteroids_card, [
            (("● " if i == self._approach_i else "") + (row.get("name") or ""),
             t("ast_distance", row.get("distanceLd") or 0)
             + (" · " + present.day_clock(present._iso(row["time"])) if present._iso(row.get("time")) else ""))
            for i, row in enumerate(rows)
        ])

    def _rebuild_compact(self):
        bundle = self.win.feeds
        cards = bundle.micro if bundle and bundle.micro else None
        stamp = None if not cards else tuple(card.get("version") for card in cards)
        if stamp == self._micro_stamp and self.compact_box.get_first_child() is not None:
            return
        self._micro_stamp = stamp
        _clear(self.compact_box)
        if not cards:
            self.compact_box.append(Gtk.Label(label=t("w_waiting"), css_classes=["dim-label"]))
            return
        by = tvlogic.by_card(cards)
        for cid in tvlogic.CARD_ORDER:
            card = by.get(cid)
            if not card or not card.get("ready"):
                continue
            lines = present.micro_lines(card)
            if not lines:
                continue
            face = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4, css_classes=["card", "mp-card"])
            face.set_size_request(180, 190)
            face.append(Gtk.Label(label=card.get("kicker") or "", xalign=0, css_classes=["mp-kicker"]))
            for line in lines:
                face.append(Gtk.Label(label=line, xalign=0, wrap=True, max_width_chars=18))
            face.append(Gtk.Label(label="Orbitly", xalign=0, css_classes=["dim-label"]))
            self.compact_box.append(face)

    def _tick(self):
        if self.orrery_play.get_active():
            days = _SPEEDS[self.speed.get_selected()] if self.speed.get_selected() != Gtk.INVALID_LIST_POSITION else 1
            self.orrery.advance(days)
            if self.win.snapshot:
                self._fill_solar(self.win.snapshot)
        if self.tide_play.get_active() and self._report:
            nxt = (int(self.tide_scale.get_value()) + 1) % len(self._report.samples)
            self._tide_pin = True
            self._tide_write = True
            self.tide_scale.set_value(nxt)
            self._tide_write = False
            if self.win.snapshot:
                self._show_tide(self.win.snapshot)
        rows = getattr(self, "_approach_rows", None)
        if rows and not self._approach_hold and not self.hold_btn.get_active():
            self._approach_wait += 1
            if self._approach_wait >= 8:
                self._approach_wait = 0
                self._approach_i = (self._approach_i + 1) % len(rows)
                self._show_approach()
        if self._tour:
            self._tour_wait = getattr(self, "_tour_wait", 0) + 1
            seconds = self.win.settings.tour_seconds or 15
            if self._tour_wait >= seconds:
                self._tour_wait = 0
                self._step_tour(1)
        return True

    # ── Keys and the layout dialog ───────────────────────────────────────────

    def _on_key(self, _controller, keyval, _keycode, state):
        name = Gdk.keyval_name(keyval) or ""
        win = self.win
        if self._tv_on:
            command = tvlogic.key_action(name)
            if command:
                self._tv_command(command)
            return True
        focus = win.get_focus()
        if isinstance(focus, (Gtk.Entry, Gtk.Text)):
            return False
        if name == "Escape" and self._max:
            self.maximize(self._max)
            return True
        if self._tour and name == "Escape":
            self.stop_tour()
            return True
        if self._tour and name in ("Left", "Right"):
            self._tour_wait = 0
            self._step_tour(-1 if name == "Left" else 1)
            return True
        ctrl = bool(state & Gdk.ModifierType.CONTROL_MASK)
        if name in ("t", "T") and not ctrl:
            self.toggle_tour()
            return True
        if name == "F11":
            self.toggle_tv()
            return True
        return False

    def show_layout(self):
        window = Gtk.Window(transient_for=self.win, modal=True, title=t("layout_title"), default_width=440, default_height=560)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8, margin_top=12, margin_bottom=12,
                      margin_start=12, margin_end=12)
        box.append(Gtk.Label(label=t("layout_hint"), xalign=0, wrap=True, css_classes=["dim-label"]))
        scroller = Gtk.ScrolledWindow(vexpand=True, hscrollbar_policy=Gtk.PolicyType.NEVER)
        rows = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        scroller.set_child(rows)
        box.append(scroller)
        order = self.order()
        hidden = set(self.win.settings.card_hidden or [])
        switches = {}

        def title_of(cid):
            card = self.win.cards[cid]
            label = card.header.get_first_child().get_last_child()
            icon = card.header.get_first_child().get_first_child()
            text = label.get_label() if isinstance(label, Gtk.Label) else cid
            mark = icon.get_label() if isinstance(icon, Gtk.Label) else ""
            return f"{mark} {text}".strip()

        def rebuild():
            _clear(rows)
            for cid in order:
                row = Gtk.Box(spacing=6)
                name = Gtk.Label(label=title_of(cid), xalign=0, hexpand=True)
                up = Gtk.Button(icon_name="go-up-symbolic", css_classes=["flat"])
                down = Gtk.Button(icon_name="go-down-symbolic", css_classes=["flat"])
                sw = Gtk.Switch(active=cid not in hidden, valign=Gtk.Align.CENTER)
                up.connect("clicked", lambda _b, cid=cid: move(cid, -1))
                down.connect("clicked", lambda _b, cid=cid: move(cid, 1))
                sw.connect("notify::active", lambda s, _p, cid=cid: hidden.discard(cid) if s.get_active() else hidden.add(cid))
                row.append(name)
                row.append(up)
                row.append(down)
                row.append(sw)
                rows.append(row)
                switches[cid] = sw

        def move(cid, delta):
            index = order.index(cid)
            nxt = index + delta
            if nxt < 0 or nxt >= len(order):
                return
            order[index], order[nxt] = order[nxt], order[index]
            rebuild()

        rebuild()
        reset = Gtk.Button(label=t("layout_reset"))
        history_sw = Gtk.CheckButton(label=self.win.cards["history"].header.get_first_child().get_last_child().get_label(),
                                     active="history" not in hidden)
        box.append(history_sw)
        seconds = Gtk.SpinButton.new_with_range(10, 20, 1)
        seconds.set_value(self.win.settings.tour_seconds or 15)
        loop = Gtk.CheckButton(label=t("tour_loop"), active=bool(self.win.settings.tour_loop))

        def on_reset(*_):
            order[:] = list(FLOW)
            hidden.clear()
            history_sw.set_active(True)
            rebuild()

        def on_close(*_):
            self.win.settings.card_order = list(order)
            if not history_sw.get_active():
                hidden.add("history")
            else:
                hidden.discard("history")
            self.win.settings.card_hidden = sorted(hidden)
            self.win.settings.tour_seconds = int(seconds.get_value())
            self.win.settings.tour_loop = loop.get_active()
            self.win.settings.save()
            self.reflow()
            window.close()

        reset.connect("clicked", on_reset)
        close = Gtk.Button(label=t("u_apply"), css_classes=["suggested-action"])
        close.connect("clicked", on_close)
        actions = Gtk.Box(spacing=8)
        actions.append(reset)
        actions.append(seconds)
        actions.append(loop)
        actions.append(close)
        box.append(actions)
        window.set_child(box)
        window.present()


def orbits_alt(name: str) -> float:
    from . import orbits
    return orbits.STARLINK_KM if name == "starlink" else orbits.KUIPER_KM


def install(win) -> Board:
    board = Board(win)
    win.board = board
    return board
