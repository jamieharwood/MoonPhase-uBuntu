"""GTK4 and libadwaita window that shows the bundled Orbitly website."""

from __future__ import annotations

import json
import logging
import os
from urllib.parse import urlsplit

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
gi.require_version("WebKit", "6.0")
from gi.repository import Adw, Gdk, Gio, GLib, Gtk, WebKit  # noqa: E402

from . import i18n
from .shellbridge import (
    chrome_css,
    color_scheme_for,
    decoration_layout,
    external_url,
    parse_bridge_message,
    parse_chrome,
    request_blocked,
    user_script,
)
from .webserver import OrbitlyServer, data_directories

log = logging.getLogger(__name__)

CHROME = "#030a1a"
DEFAULT_WIDTH = 1280
DEFAULT_HEIGHT = 860
# The window behind the page. The title bar's colours follow the page's theme
# (shellbridge.chrome_css), as the 1.10 window's header did.
CSS = b"""
window {
  background: #030a1a;
  color: #c8dff0;
}
headerbar button {
  min-width: 36px;
  min-height: 36px;
}
headerbar .mp-text-button {
  padding: 0 12px;
}
"""


def fit_size(monitor_width: int, monitor_height: int) -> tuple[int, int]:
    """A window that fits the monitor and never grows past 1280 by 860."""
    width = min(DEFAULT_WIDTH, max(640, int(monitor_width) - 48))
    height = min(DEFAULT_HEIGHT, max(480, int(monitor_height) - 64))
    return width, height


class _Page(Gtk.Widget):
    """Holds the web view without adopting the page's tall natural size.

    GTK otherwise opens the window at the full dashboard height, which on a
    scaled display overflows the monitor.
    """

    def __init__(self, child: Gtk.Widget):
        super().__init__()
        self._child = child
        child.set_parent(self)

    def do_measure(self, _orientation, _for_size):
        return (0, 0, -1, -1)

    def do_size_allocate(self, width, height, baseline):
        if self._child is not None:
            self._child.allocate(width, height, baseline, None)

    def do_dispose(self):
        if self._child is not None:
            self._child.unparent()
            self._child = None
        Gtk.Widget.do_dispose(self)


class OrbitlyWindow(Adw.ApplicationWindow):
    """The website, in a window the same colour as the page."""

    def __init__(self, app: Adw.Application, server: OrbitlyServer):
        super().__init__(application=app, title="Orbitly")
        self._fit_to_monitor()
        self.app = app
        self.server = server
        self._home = server.origin + "/"
        self._applying_theme = False

        provider = Gtk.CssProvider()
        provider.load_from_data(CSS)
        Gtk.StyleContext.add_provider_for_display(
            self.get_display(), provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        self._chrome_provider = Gtk.CssProvider()
        self._chrome_provider.load_from_data(chrome_css("classic").encode())
        Gtk.StyleContext.add_provider_for_display(
            self.get_display(), self._chrome_provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 1)
        self._chrome_key = ("classic", False)
        self._syncing = False
        colour = Gdk.RGBA()
        colour.parse(CHROME)
        Adw.StyleManager.get_default().set_color_scheme(Adw.ColorScheme.FORCE_DARK)

        data_dir, cache_dir = data_directories()
        session = WebKit.NetworkSession.new(data_dir, cache_dir)
        session.set_itp_enabled(True)
        # The page only talks to the loopback server. Python fetches the public
        # feeds, so the web view cannot reach Google, Open-Meteo or anyone else.
        proxy = WebKit.NetworkProxySettings.new("http://127.0.0.1:9", ["127.0.0.1", "localhost"])
        session.set_proxy_settings(WebKit.NetworkProxyMode.CUSTOM, proxy)
        cookies = session.get_cookie_manager()
        if hasattr(cookies, "set_accept_policy"):
            cookies.set_accept_policy(WebKit.CookieAcceptPolicy.NO_THIRD_PARTY)

        settings = WebKit.Settings()
        settings.set_enable_javascript(True)
        settings.set_enable_webrtc(False)
        settings.set_enable_media(False)
        settings.set_enable_mediasource(False)
        settings.set_enable_encrypted_media(False)
        settings.set_enable_media_stream(False)
        settings.set_javascript_can_open_windows_automatically(False)
        if os.environ.get("WEBKIT_DISABLE_COMPOSITING_MODE") or os.environ.get("ORBITLY_SOFTWARE_WEBKIT"):
            settings.set_hardware_acceleration_policy(WebKit.HardwareAccelerationPolicy.NEVER)

        manager = WebKit.UserContentManager()
        manager.register_script_message_handler("orbitly")
        manager.connect("script-message-received::orbitly", self._on_bridge)
        script = WebKit.UserScript.new(
            user_script(),
            WebKit.UserContentInjectedFrames.TOP_FRAME,
            WebKit.UserScriptInjectionTime.START,
            None,
            None,
        )
        manager.add_script(script)

        self.webview = WebKit.WebView(user_content_manager=manager, network_session=session, settings=settings)
        self.webview.set_background_color(colour)
        self.webview.connect("decide-policy", self._on_policy)
        self.webview.connect("load-changed", self._on_load_changed)
        self._header = Adw.HeaderBar()
        self._header.set_show_back_button(False)
        self._header.set_show_start_title_buttons(True)
        self._header.set_show_end_title_buttons(True)
        settings_gtk = Gtk.Settings.get_default()
        layout = settings_gtk.get_property("gtk-decoration-layout") if settings_gtk is not None else None
        self._header.set_decoration_layout(decoration_layout(layout))
        self._header.set_title_widget(Gtk.Label(label="Orbitly", css_classes=["title"]))
        self._build_header_buttons()
        toolbar = Adw.ToolbarView()
        toolbar.add_top_bar(self._header)
        toolbar.set_content(_Page(self.webview))
        self._toolbar = toolbar
        self.set_content(toolbar)
        self.connect("notify::fullscreened", self._on_fullscreen)

        keys = Gtk.EventControllerKey()
        keys.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
        keys.connect("key-pressed", self._on_key)
        self.add_controller(keys)
        self.webview.load_uri(self._home)

    def _build_header_buttons(self) -> None:
        """The 1.10 title bar: refresh and a spinner on the left; Compact, Tour,
        the update time and the main menu on the right. The page header that
        held Compact, Tour and the menu is hidden by desktop.css."""
        self.refresh_btn = Gtk.Button(icon_name="view-refresh-symbolic", tooltip_text=i18n.t("u_refresh_tip"))
        self.refresh_btn.connect("clicked", lambda *_: self.refresh())
        self._header.pack_start(self.refresh_btn)
        self.spinner = Gtk.Spinner()
        self._header.pack_start(self.spinner)

        self.menu_btn = Gtk.ToggleButton(icon_name="open-menu-symbolic", tooltip_text=i18n.t("u_main_menu"))
        self.menu_btn.connect("toggled", self._on_shell_toggle, "menu-btn")
        self._header.pack_end(self.menu_btn)
        self.status_lbl = Gtk.Label(css_classes=["dim-label", "caption"])
        self._header.pack_end(self.status_lbl)
        self.tour_btn = Gtk.ToggleButton(label="Tour", css_classes=["flat", "mp-text-button"])
        self.tour_btn.connect("toggled", self._on_shell_toggle, "tour-btn")
        self.compact_btn = Gtk.ToggleButton(label="Compact", css_classes=["flat", "mp-text-button"])
        self.compact_btn.connect("toggled", self._on_shell_toggle, "compact-btn")
        self._header.pack_end(self.tour_btn)
        self._header.pack_end(self.compact_btn)
        self._page_buttons = (self.menu_btn, self.tour_btn, self.compact_btn)

    def refresh(self) -> None:
        """Reload the page: it fetches the latest snapshot and feeds again."""
        self.webview.reload()

    def _on_load_changed(self, _webview, event) -> None:
        busy = event != WebKit.LoadEvent.FINISHED
        self.spinner.set_spinning(busy)
        self.refresh_btn.set_sensitive(not busy)

    def _on_shell_toggle(self, button: Gtk.ToggleButton, element_id: str) -> None:
        if self._syncing:
            return
        script = f"window.__orbitlyShell && window.__orbitlyShell.click({json.dumps(element_id)})"
        self.webview.evaluate_javascript(script, -1, None, None, None, None, None)

    def _apply_chrome(self, state: dict) -> bool:
        key = (state["theme"], state["night"])
        if key != self._chrome_key:
            self._chrome_key = key
            self._chrome_provider.load_from_data(chrome_css(*key).encode())
        if i18n.language() != state["lang"]:
            i18n.set_language(state["lang"])
            self.refresh_btn.set_tooltip_text(i18n.t("u_refresh_tip"))
            self.menu_btn.set_tooltip_text(i18n.t("u_main_menu"))
        updated = state["updated"]
        self.status_lbl.set_label(i18n.t("u_updated", updated.astimezone().strftime("%H:%M")) if updated else "")
        self.compact_btn.set_label(state["compact_label"])
        self.compact_btn.set_tooltip_text(state["compact_title"] or None)
        self.tour_btn.set_label(state["tour_label"])
        self.tour_btn.set_tooltip_text(state["tour_title"] or None)
        for button in self._page_buttons:
            button.set_visible(state["dashboard"])
        self.status_lbl.set_visible(state["dashboard"])
        self._syncing = True
        try:
            self.menu_btn.set_active(state["menu"])
            self.compact_btn.set_active(state["compact"])
            self.tour_btn.set_active(state["tour"])
        finally:
            self._syncing = False
        return False

    def _fit_to_monitor(self) -> None:
        width, height = DEFAULT_WIDTH, DEFAULT_HEIGHT
        display = self.get_display()
        if display is not None:
            monitors = display.get_monitors()
            if monitors is not None and monitors.get_n_items():
                geo = monitors.get_item(0).get_geometry()
                width, height = fit_size(geo.width, geo.height)
        self.set_default_size(width, height)

    def _on_key(self, _controller, keyval, _keycode, state) -> bool:
        name = Gdk.keyval_name(keyval)
        ctrl = bool(state & Gdk.ModifierType.CONTROL_MASK)
        if name == "F5" or (ctrl and name in ("r", "R")):
            self.refresh()
            return True
        if name == "F10" and self.menu_btn.get_visible():
            self.menu_btn.set_active(not self.menu_btn.get_active())
            return True
        if name != "F11":
            return False
        uri = self.webview.get_uri() or ""
        if "/tv.html" in uri:
            if self.is_fullscreen():
                self.unfullscreen()
            self.webview.load_uri(self._home)
        else:
            if not self.is_fullscreen():
                self.fullscreen()
            self.webview.load_uri(self.server.origin + "/tv.html")
        return True

    def _on_fullscreen(self, *_args) -> None:
        """The titlebar is hidden only while the window is fullscreen."""
        self._toolbar.set_reveal_top_bars(not self.is_fullscreen())

    def _apply_scheme(self, scheme: str) -> bool:
        choice = Adw.ColorScheme.FORCE_LIGHT if scheme == "light" else Adw.ColorScheme.FORCE_DARK
        Adw.StyleManager.get_default().set_color_scheme(choice)
        return False

    def _on_policy(self, _webview, decision, decision_type) -> bool:
        if decision_type not in (
            WebKit.PolicyDecisionType.NAVIGATION_ACTION,
            WebKit.PolicyDecisionType.NEW_WINDOW_ACTION,
        ):
            if decision_type == WebKit.PolicyDecisionType.RESPONSE:
                response = decision.get_response() if hasattr(decision, "get_response") else None
                uri = response.get_uri() if response is not None and hasattr(response, "get_uri") else ""
                if uri and request_blocked(uri):
                    decision.ignore()
                    return True
            return False
        action = decision.get_navigation_action()
        uri = action.get_request().get_uri() if action is not None else ""
        if _local(uri):
            return False
        # Only a click leaves the window. An automatic navigation, including a
        # codec-license page, is dropped so it cannot open another browser.
        if external_url(uri) and action is not None and action.is_user_gesture():
            self._open_external(uri)
        decision.ignore()
        return True

    def _on_bridge(self, _manager, value) -> None:
        raw = _message_text(value)
        if _log_page_message(raw):
            return
        payload = _page_payload(raw)
        if payload and payload.get("type") == "chrome":
            GLib.idle_add(self._apply_chrome, parse_chrome(payload))
            return
        if payload and payload.get("type") == "scheme":
            GLib.idle_add(self._apply_scheme, color_scheme_for(str(payload.get("value") or "")))
            return
        message = parse_bridge_message(json.dumps(payload) if payload else raw)
        if not message:
            return
        kind = message["type"]
        if kind == "quit":
            GLib.idle_add(self.app.quit)
        elif kind == "notify":
            GLib.idle_add(self._notify, message["title"], message["body"], message["tag"])
        elif kind == "open":
            GLib.idle_add(self._open_external, message["url"])

    def _notify(self, title: str, body: str, tag: str) -> bool:
        note = Gio.Notification.new(title)
        if body:
            note.set_body(body)
        self.app.send_notification(tag, note)
        return False

    def _open_external(self, url: str) -> bool:
        if external_url(url):
            Gio.AppInfo.launch_default_for_uri(url, None)
        return False


def _page_payload(raw: str) -> dict | None:
    """A bridge object. WebKit may hand the JSON string back wrapped once more."""
    try:
        data = json.loads(raw)
    except (TypeError, ValueError):
        return None
    if isinstance(data, str):
        try:
            data = json.loads(data)
        except (TypeError, ValueError):
            return None
    return data if isinstance(data, dict) else None


def _log_page_message(raw: str) -> bool:
    """Page errors are logged and not turned into notifications."""
    data = _page_payload(raw)
    if not data or data.get("type") != "console":
        return False
    log.warning("page %s: %s", data.get("level") or "log", data.get("text") or "")
    return True


def _local(uri: str) -> bool:
    if not uri or uri.startswith("about:"):
        return True
    host = (urlsplit(uri).hostname or "").lower()
    return host in ("127.0.0.1", "localhost")


def _message_text(value) -> str:
    if isinstance(value, str):
        return value
    for name in ("to_json", "to_string"):
        method = getattr(value, name, None)
        if method is None:
            continue
        try:
            text = method(0) if name == "to_json" else method()
        except TypeError:
            try:
                text = method()
            except Exception:  # noqa: BLE001
                continue
        except Exception:  # noqa: BLE001
            continue
        if isinstance(text, str) and text:
            return text
    return str(value)
