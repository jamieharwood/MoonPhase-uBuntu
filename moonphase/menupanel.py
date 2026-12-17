"""The main menu: a panel laid out like the web dashboard's settings menu.

Theme swatches, night mode, distance units, language, the Flybys switches and
notifications, then the links (Ko-fi, GitHub Sponsors, feedback), Preferences, Keyboard
Shortcuts and About, and an Advanced section whose history actions (Populate Past, Reset
History) unlock only with the admin key (see adminkey). Settings apply at once and leave the panel open;
an action, a click outside or Escape closes it.
"""

from __future__ import annotations

import math
import threading

import gi

gi.require_version("Gtk", "4.0")
from gi.repository import GLib, Gtk  # noqa: E402

from . import i18n, themes  # noqa: E402
from .widgets import PALETTE, CairoWidget  # noqa: E402
from .i18n import t  # noqa: E402

UNITS = (("au", "AU"), ("km", "km"), ("mi", "mi"))
FLYBYS = ("planets", "satellites", "sky")

CSS = """
popover.mp-menu > contents { padding: 0; border-radius: 16px; }
.mp-menu-body { padding: 18px 18px 10px 18px; }
.mp-menu-heading { font-size: 0.78em; font-weight: 700; letter-spacing: 0.14em; opacity: 0.75; }
.mp-menu-current { font-size: 0.9em; }
.mp-theme-btn { border: 1px solid alpha(currentColor, 0.22); border-radius: 10px; padding: 7px 10px;
  background: none; box-shadow: none; font-weight: normal; }
.mp-theme-btn:hover { background: alpha(currentColor, 0.06); }
.mp-theme-btn.mp-selected { border: 2px solid @accent_color; padding: 6px 9px; }
.mp-menu-title { font-weight: 700; font-size: 1.05em; }
.mp-menu-hint { font-size: 0.88em; opacity: 0.72; }
.mp-segmented { border: 1px solid alpha(currentColor, 0.22); border-radius: 10px; padding: 3px;
  background: alpha(black, 0.18); }
.mp-segmented > button { border-radius: 8px; background: none; box-shadow: none; font-weight: 700;
  padding: 6px 0; }
.mp-segmented > button:checked { background: alpha(currentColor, 0.08);
  border: 1px solid alpha(currentColor, 0.3); }
.mp-menu-items { padding: 6px 8px 8px 8px; }
.mp-menu-item { border-radius: 8px; padding: 8px 10px; font-weight: normal; }
.mp-menu-glyph { min-width: 26px; opacity: 0.85; }
.mp-chevron { transition: -gtk-icon-transform 150ms; }
.mp-chevron.mp-open { -gtk-icon-transform: rotate(90deg); }
"""


class Swatch(CairoWidget):
    """A round swatch split on the diagonal: the theme's background and its accent."""

    def __init__(self, a: str, b: str, size: int = 22):
        super().__init__(size, size)
        self.set_valign(Gtk.Align.CENTER)
        self.a, self.b = themes.rgb(a), themes.rgb(b)

    def draw(self, cr, w, h):
        # Night mode draws every swatch in its reds: no blue or green light for dark-adapted eyes.
        a, b = (themes.rgb(themes.NIGHT.card), themes.rgb(themes.NIGHT.fg_dim)) if PALETTE["night"] \
            else (self.a, self.b)
        r = min(w, h) / 2 - 1
        cx, cy = w / 2, h / 2
        cr.arc(cx, cy, r, 0, 2 * math.pi)
        cr.clip()
        cr.set_source_rgb(*a)
        cr.paint()
        cr.set_source_rgb(*b)                 # bottom-right half
        cr.move_to(cx + r, cy - r)
        cr.line_to(cx + r, cy + r)
        cr.line_to(cx - r, cy + r)
        cr.close_path()
        cr.fill()
        cr.reset_clip()
        cr.arc(cx, cy, r, 0, 2 * math.pi)
        cr.set_source_rgba(0.5, 0.5, 0.5, 0.7)   # shows on light and dark panels alike
        cr.set_line_width(1.5)
        cr.stroke()


def _heading(text: str) -> Gtk.Label:
    return Gtk.Label(label=text.upper(), xalign=0, hexpand=True, css_classes=["mp-menu-heading"])


class MenuPanel(Gtk.Popover):
    """The main menu's panel. ``win`` is the MainWindow: the panel reads and changes its
    settings through it, so the keyboard shortcuts and Preferences stay in step."""

    def __init__(self, win):
        super().__init__(has_arrow=False, css_classes=["mp-menu"])
        self.win = win
        self._syncing = False
        self.set_size_request(380, -1)

        scroller = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER,
                                      propagate_natural_height=True, max_content_height=760)
        outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        scroller.set_child(outer)
        self.set_child(scroller)

        body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10, css_classes=["mp-menu-body"])
        outer.append(body)

        # Theme
        head = Gtk.Box()
        head.append(_heading(t("theme_title")))
        self.theme_name = Gtk.Label(css_classes=["mp-menu-current"])
        head.append(self.theme_name)
        body.append(head)
        self.theme_grid = Gtk.Grid(column_spacing=10, row_spacing=10, column_homogeneous=True)
        self.theme_btns: dict[str, Gtk.Button] = {}
        for i, th in enumerate(themes.THEMES):
            self.theme_grid.attach(self._theme_button(th.key, t("theme_" + th.key), th.bg, th.accent),
                                   i % 2, i // 2, 1, 1)
        n = len(themes.THEMES)
        self.theme_grid.attach(self._theme_button(themes.SYSTEM, t("u_theme_system"), "#ffffff", "#242424"),
                               0, (n + 1) // 2, 2, 1)
        body.append(self.theme_grid)

        self.night = self._switch_row(body, t("menu_night"), t("menu_night_hint"), self._on_night)

        # Distance units
        body.append(self._spaced(_heading(t("menu_units"))))
        seg = Gtk.Box(homogeneous=True, css_classes=["mp-segmented"], tooltip_text=t("w_units_title"))
        self.unit_btns: dict[str, Gtk.ToggleButton] = {}
        first = None
        for key, label in UNITS:
            b = Gtk.ToggleButton(label=label, group=first)
            first = first or b
            b.connect("toggled", self._on_unit, key)
            seg.append(b)
            self.unit_btns[key] = b
        body.append(seg)

        # Language (applies the next time Orbitly starts)
        body.append(self._spaced(_heading(t("w_language"))))
        self.lang_codes = [i18n.SYSTEM, *i18n.LANGUAGES]
        names = [t("u_language_system")] + [f"{c.upper()} · {i18n.NAMES[c]}" for c in i18n.LANGUAGES]
        self.lang = Gtk.DropDown.new_from_strings(names)
        self.lang.connect("notify::selected", self._on_language)
        body.append(self.lang)

        # Flybys
        body.append(self._spaced(_heading(t("menu_flybys"))))
        self.flyby_switches = {}
        for key in FLYBYS:
            self.flyby_switches[key] = self._switch_row(body, t("menu_" + key), t(f"menu_{key}_hint"),
                                                        self._on_flyby, key)

        self.notify_sw = self._switch_row(body, t("menu_notifications"), t("u_notifications_sub"),
                                          self._on_notifications, spaced=True)
        self.meteor_sw = self._switch_row(body, t("menu_notify_meteors"), t("menu_notify_meteors_hint"),
                                          self._on_notify, "notify_meteors")
        self.pass_sw = self._switch_row(body, t("menu_notify_passes"), t("menu_notify_passes_hint"),
                                        self._on_notify, "notify_passes")
        self.compact_sw = self._switch_row(body, t("dev_compact"), t("dev_compact_title"), self._on_compact)

        outer.append(Gtk.Separator())

        # Links and actions
        items = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, css_classes=["mp-menu-items"])
        outer.append(items)
        # Text glyphs (U+FE0E asks for the plain form) so night mode stays free of colour emoji.
        items.append(self._item("▶︎", t("tour_button"), "win.tour"))
        items.append(self._item("▣︎", t("u_television"), "win.tv"))
        items.append(self._item("↕︎", t("layout_title"), "win.layout"))
        items.append(self._item("☕︎", t("w_support_kofi"), "win.kofi"))
        items.append(self._item("♥︎", t("w_sponsor_github"), "win.sponsor"))
        items.append(self._item("✉︎", t("menu_feedback"), "win.feedback"))

        items.append(self._item("⚙︎", t("u_preferences"), "win.preferences"))
        items.append(self._item("⌨︎", t("u_shortcuts"), "win.show-help-overlay"))
        items.append(self._item("ℹ︎", t("u_about"), "app.about"))

        # Advanced: the history actions, behind the admin key (see adminkey)
        adv = Gtk.Button(css_classes=["flat", "mp-menu-item"])
        row = Gtk.Box(spacing=10)
        self.lock_icon = Gtk.Image(icon_name="changes-prevent-symbolic", css_classes=["mp-menu-glyph"])
        row.append(self.lock_icon)
        row.append(Gtk.Label(label=t("menu_advanced"), xalign=0, hexpand=True))
        self.chevron = Gtk.Image(icon_name="go-next-symbolic", css_classes=["mp-chevron"])
        row.append(self.chevron)
        adv.set_child(row)
        adv.connect("clicked", self._toggle_advanced)
        items.append(adv)
        self.advanced = Gtk.Revealer(transition_type=Gtk.RevealerTransitionType.SLIDE_DOWN)
        # One of three pages shows at a time (a Gtk.Stack asked for a far wider panel here).
        adv_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, margin_start=24, margin_end=8)
        self.advanced.set_child(adv_box)
        self.adv_pages: dict[str, Gtk.Widget] = {}
        items.append(self.advanced)

        # Locked: enter the key
        unlock = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6, margin_top=4, margin_bottom=6)
        self.key_entry = Gtk.PasswordEntry(show_peek_icon=True, placeholder_text=t("menu_key_placeholder"),
                                           activates_default=False)
        self.key_entry.connect("activate", self._on_unlock)
        self.unlock_btn = Gtk.Button(label=t("menu_unlock"), css_classes=["suggested-action"])
        self.unlock_btn.connect("clicked", self._on_unlock)
        r = Gtk.Box(spacing=6)
        self.key_entry.set_hexpand(True)
        r.append(self.key_entry)
        r.append(self.unlock_btn)
        unlock.append(r)
        self.unlock_msg = Gtk.Label(xalign=0, wrap=True, max_width_chars=34, css_classes=["mp-menu-hint"])
        unlock.append(self.unlock_msg)
        self._adv_page(adv_box, "locked", unlock)

        # No key anywhere yet: choose one
        new = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6, margin_top=4, margin_bottom=6)
        new.append(Gtk.Label(label=t("u_key_new_hint"), xalign=0, wrap=True, max_width_chars=34,
                             css_classes=["mp-menu-hint"]))
        self.new_key = Gtk.PasswordEntry(show_peek_icon=True, placeholder_text=t("menu_key_placeholder"))
        self.new_key2 = Gtk.PasswordEntry(show_peek_icon=True, placeholder_text=t("u_key_repeat"))
        self.new_key.connect("activate", lambda *_: self.new_key2.grab_focus())
        self.new_key2.connect("activate", self._on_set_key)
        new.append(self.new_key)
        new.append(self.new_key2)
        set_btn = Gtk.Button(label=t("u_key_set"), css_classes=["suggested-action"], halign=Gtk.Align.END)
        set_btn.connect("clicked", self._on_set_key)
        new.append(set_btn)
        self.new_msg = Gtk.Label(xalign=0, wrap=True, max_width_chars=34, css_classes=["mp-menu-hint"])
        new.append(self.new_msg)
        self._adv_page(adv_box, "new", new)

        # Unlocked: the actions
        acts = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        acts.append(self._item("", t("u_populate_menu"), "win.populate"))
        acts.append(self._item("", t("u_reset_menu"), "win.reset"))
        lock_btn = Gtk.Button(label=t("menu_lock"), halign=Gtk.Align.START, margin_start=10, margin_top=4,
                              margin_bottom=6)
        lock_btn.connect("clicked", lambda *_: self._lock())
        acts.append(lock_btn)
        self._adv_page(adv_box, "unlocked", acts)

        self.connect("show", lambda *_: self.sync())

    # ── Building blocks ──────────────────────────────────────────────────────

    @staticmethod
    def _spaced(widget: Gtk.Widget) -> Gtk.Widget:
        widget.set_margin_top(10)
        return widget

    def _theme_button(self, key: str, label: str, a: str, b: str) -> Gtk.Button:
        btn = Gtk.Button(css_classes=["mp-theme-btn"])
        box = Gtk.Box(spacing=10)
        box.append(Swatch(a, b))
        box.append(Gtk.Label(label=label, xalign=0, ellipsize=3))
        btn.set_child(box)
        def pick(*_):
            self.win.theme_act.change_state(GLib.Variant.new_string(key))
            self.sync()
        btn.connect("clicked", pick)
        self.theme_btns[key] = btn
        return btn

    def _switch_row(self, parent: Gtk.Box, title: str, hint: str, cb, *args, spaced: bool = False) -> Gtk.Switch:
        row = Gtk.Box(spacing=12)
        text = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, hexpand=True)
        text.append(Gtk.Label(label=title, xalign=0, css_classes=["mp-menu-title"]))
        text.append(Gtk.Label(label=hint, xalign=0, wrap=True, max_width_chars=34, css_classes=["mp-menu-hint"]))
        row.append(text)
        sw = Gtk.Switch(valign=Gtk.Align.CENTER)
        sw.connect("notify::active", lambda s, _p: None if self._syncing else cb(s.get_active(), *args))
        row.append(sw)
        row.set_margin_top(12 if spaced else 4)
        parent.append(row)
        sw.row = row
        return sw

    def _item(self, glyph: str, label: str, action: str) -> Gtk.Button:
        btn = Gtk.Button(css_classes=["flat", "mp-menu-item"], action_name=action)
        row = Gtk.Box(spacing=10)
        if glyph:
            row.append(Gtk.Label(label=glyph, css_classes=["mp-menu-glyph"]))
        row.append(Gtk.Label(label=label, xalign=0, hexpand=True))
        btn.set_child(row)
        btn.connect("clicked", lambda *_: self.popdown())
        return btn

    # ── State ────────────────────────────────────────────────────────────────

    def sync(self):
        """Show the current settings (they can also change by shortcut or in Preferences)."""
        s = self.win.settings
        self._syncing = True
        try:
            current = s.theme if s.theme in themes.BY_KEY else themes.SYSTEM
            for key, btn in self.theme_btns.items():
                (btn.add_css_class if key == current else btn.remove_css_class)("mp-selected")
                btn.get_child().get_first_child().queue_draw()   # swatches follow night mode
            self.theme_name.set_label(t("u_theme_system") if current == themes.SYSTEM else t("theme_" + current))
            self.theme_grid.set_sensitive(not s.night_mode)      # night mode replaces the theme
            self.night.set_active(s.night_mode)
            self.unit_btns.get(s.units, self.unit_btns["au"]).set_active(True)
            self.lang.set_selected(self.lang_codes.index(s.language) if s.language in self.lang_codes else 0)
            for key, sw in self.flyby_switches.items():
                sw.set_active(getattr(s, "flyby_" + key))
                sw.row.set_sensitive(s.rocket_tours)            # they only matter with animations on
            self.notify_sw.set_active(s.notifications)
            self.meteor_sw.set_active(bool(s.notify_meteors))
            self.pass_sw.set_active(bool(s.notify_passes))
            self.compact_sw.set_active(bool(s.compact))
        finally:
            self._syncing = False

    def _on_notify(self, on: bool, key: str):
        setattr(self.win.settings, key, bool(on))
        self.win.settings.save()

    def _on_compact(self, on: bool):
        self.win.set_compact(on)

    def _on_night(self, on: bool):
        self.win.night_act.change_state(GLib.Variant.new_boolean(on))
        self.sync()

    def _on_unit(self, btn: Gtk.ToggleButton, key: str):
        if btn.get_active() and not self._syncing:
            self.win.set_units(key)

    def _on_language(self, dd, _p):
        if self._syncing:
            return
        choice = self.lang_codes[dd.get_selected()]
        s = self.win.settings
        if choice != s.language:
            s.language = choice
            s.save()
            self.win.toast(t("u_language_restart"))

    def _on_flyby(self, on: bool, key: str):
        self.win.set_flyby(key, on)

    def _on_notifications(self, on: bool):
        self.win.settings.notifications = on
        self.win.settings.save()

    def _toggle_advanced(self, *_):
        open_ = not self.advanced.get_reveal_child()
        if open_:
            self._show_advanced()
        self.advanced.set_reveal_child(open_)
        (self.chevron.add_css_class if open_ else self.chevron.remove_css_class)("mp-open")
        if open_:
            focus = {"locked": self.key_entry, "new": self.new_key}.get(self.adv_page)
            if focus:
                GLib.idle_add(lambda: focus.grab_focus() and False)

    # ── Advanced: admin key ──────────────────────────────────────────────────

    def _adv_page(self, box: Gtk.Box, name: str, page: Gtk.Widget):
        page.set_visible(False)
        box.append(page)
        self.adv_pages[name] = page

    def _show_advanced(self):
        if self.win.admin_unlocked:
            page = "unlocked"
        else:
            page = "locked" if self.win.admin.is_set() else "new"
        self.adv_page = page
        for name, w in self.adv_pages.items():
            w.set_visible(name == page)
        self.lock_icon.set_from_icon_name("changes-allow-symbolic" if self.win.admin_unlocked
                                          else "changes-prevent-symbolic")

    def _on_unlock(self, *_):
        key = self.key_entry.get_text().strip()
        if not key:
            self.key_entry.grab_focus()
            return
        self.unlock_btn.set_sensitive(False)
        self.unlock_msg.set_label("")
        admin = self.win.admin

        def work():
            ok = admin.verify(key)
            GLib.idle_add(done, ok, admin.paused())

        def done(ok, paused):
            self.unlock_btn.set_sensitive(True)
            if ok:
                self.key_entry.set_text("")
                self.win.set_admin_unlocked(True)
                self._show_advanced()
            else:
                self.unlock_msg.set_label(t("menu_key_wait") if paused else t("menu_key_wrong"))
                self.key_entry.grab_focus()
            return False

        threading.Thread(target=work, daemon=True).start()

    def _on_set_key(self, *_):
        a, b = self.new_key.get_text().strip(), self.new_key2.get_text().strip()
        if len(a) < 8:
            self.new_msg.set_label(t("u_key_short"))
            return
        if a != b:
            self.new_msg.set_label(t("u_key_mismatch"))
            return
        try:
            if self.win.admin.is_set():      # set meanwhile (by the web app): ask for it instead
                self._show_advanced()
                return
            self.win.admin.set_key(a)
        except Exception as exc:  # noqa: BLE001
            self.new_msg.set_label(t("u_key_failed", exc))
            return
        self.new_key.set_text("")
        self.new_key2.set_text("")
        self.new_msg.set_label("")
        self.win.set_admin_unlocked(True)
        self._show_advanced()

    def _lock(self):
        self.win.set_admin_unlocked(False)
        self._show_advanced()
