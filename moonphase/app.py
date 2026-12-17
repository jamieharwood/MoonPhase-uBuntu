"""Application entry point."""

from __future__ import annotations

import logging
import os
import sys

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
from gi.repository import Adw, Gdk, Gio, Gtk  # noqa: E402

from . import __version__, i18n  # noqa: E402
from .config import APP_ID, Settings  # noqa: E402


def _add_icon_path():
    """Let the icon theme find the app icon where it isn't installed into one: the snap
    (``app/icons``, see snapcraft.yaml) and a run from source (``data/``). Without it the
    About window shows the missing-icon image."""
    theme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default())
    if theme.has_icon(APP_ID):
        return
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for folder in (os.path.join(root, "icons"), os.path.join(root, "data")):
        if os.path.isfile(os.path.join(folder, APP_ID + ".svg")):
            theme.add_search_path(folder)
            return


class MoonPhaseApp(Adw.Application):
    def __init__(self):
        flags = Gio.ApplicationFlags.DEFAULT_FLAGS
        if os.environ.get("SNAP"):
            # A strict snap may only own a session bus name it declares as a dbus slot, and
            # declaring one sends every upload to manual store review. Run without claiming
            # the application ID instead (each launch opens its own window).
            flags = Gio.ApplicationFlags.NON_UNIQUE
        super().__init__(application_id=APP_ID, flags=flags)
        i18n.set_language(Settings.load().language)
        self.window = None
        about = Gio.SimpleAction.new("about", None)
        about.connect("activate", self._about)
        self.add_action(about)
        quit_ = Gio.SimpleAction.new("quit", None)
        quit_.connect("activate", lambda *_: self.quit())
        self.add_action(quit_)
        self.set_accels_for_action("app.quit", ["<Ctrl>q"])
        self.server = None

    def do_activate(self):
        if not self.window:
            from .webserver import OrbitlyServer
            from .webshell import OrbitlyWindow

            self.server = OrbitlyServer()
            self.server.start()
            self.window = OrbitlyWindow(self, self.server)
            self.connect("shutdown", lambda *_: self.server and self.server.stop())
        self.window.present()

    def _about(self, *_):
        _add_icon_path()
        dlg = Adw.AboutWindow(
            transient_for=self.window,
            application_name="Orbitly",
            application_icon=APP_ID,
            developer_name="Jamie Harwood",
            version=__version__,
            website="https://getorbitly.app",
            issue_url="https://github.com/jamieharwood/MoonPhase-uBuntu/issues",
            license_type=Gtk.License.MIT_X11,
            comments=i18n.t("u_about_comments"),
        )
        dlg.present()


def main(argv=None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    return MoonPhaseApp().run(argv if argv is not None else sys.argv)
