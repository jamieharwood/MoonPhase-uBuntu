"""GTK4 and libadwaita window that shows the bundled Orbitly website."""

from __future__ import annotations

import logging
import os
from urllib.parse import urlsplit

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
gi.require_version("WebKit", "6.0")
from gi.repository import Adw, Gdk, Gio, GLib, Gtk, WebKit  # noqa: E402

from .shellbridge import external_url, parse_bridge_message, request_blocked, user_script
from .webserver import OrbitlyServer, data_directories

log = logging.getLogger(__name__)

CHROME = "#030a1a"
CSS = b"""
window { background: #030a1a; }
"""


class OrbitlyWindow(Adw.ApplicationWindow):
    """The website, in a window the same colour as the page."""

    def __init__(self, app: Adw.Application, server: OrbitlyServer):
        super().__init__(application=app, title="Orbitly")
        self.set_default_size(1280, 840)
        self.app = app
        self.server = server
        self._home = server.origin + "/"
        self._applying_theme = False

        provider = Gtk.CssProvider()
        provider.load_from_data(CSS)
        Gtk.StyleContext.add_provider_for_display(
            self.get_display(), provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        colour = Gdk.RGBA()
        colour.parse(CHROME)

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
        self.set_content(self.webview)

        keys = Gtk.EventControllerKey()
        keys.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
        keys.connect("key-pressed", self._on_key)
        self.add_controller(keys)
        self.webview.load_uri(self._home)

    def _on_key(self, _controller, keyval, _keycode, _state) -> bool:
        if Gdk.keyval_name(keyval) != "F11":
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
        message = parse_bridge_message(raw)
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
