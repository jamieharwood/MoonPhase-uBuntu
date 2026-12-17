"""User settings, stored as JSON in ``$XDG_CONFIG_HOME/moonphase/config.json``.

Environment variables with the same names as the original app
(``LATITUDE``, ``LONGITUDE``, ``AWTRIXHOSTNAME``, ``SPRING_DATA_MONGODB_URI``)
override the stored values when set.
"""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass, field

from . import astro

APP_ID = "io.github.jamieharwood.MoonPhase"


def _xdg(var: str, fallback: str) -> str:
    return os.path.join(os.environ.get(var) or os.path.expanduser(fallback), "moonphase")


CONFIG_DIR = _xdg("XDG_CONFIG_HOME", "~/.config")
DATA_DIR = _xdg("XDG_DATA_HOME", "~/.local/share")
CONFIG_FILE = os.path.join(CONFIG_DIR, "config.json")


@dataclass
class Settings:
    latitude: float = astro.DEFAULT_LATITUDE
    longitude: float = astro.DEFAULT_LONGITUDE
    units: str = "au"                     # au | km | mi
    moon_style: str = "drawn"             # drawn | ascii
    theme: str = "system"                 # system or a key from themes.THEMES
    night_mode: bool = False              # red night-vision palette; overrides the theme
    rocket_tours: bool = True             # the rocket now and then flies around the window
    flyby_planets: bool = True            # its trips to the planets, Pluto and the probes
    flyby_satellites: bool = True         # near-Earth spacecraft passing across the window
    flyby_sky: bool = True                # meteor showers and eclipses on their days
    language: str = "system"              # system or a code from i18n.LANGUAGES
    history_enabled: bool = True
    history_backend: str = "sqlite"       # sqlite | mongodb
    mongodb_uri: str = "mongodb://localhost:27017/moonphase"
    history_retention_days: int = 0
    notifications: bool = True
    notify_meteors: bool = True       # meteor-peak alerts, on with the main switch
    notify_passes: bool = True        # bright satellite passes, on with the main switch
    notified_meteor: str = ""
    notified_passes: list = field(default_factory=list)
    awtrix_enabled: bool = False
    awtrix_host: str = "http://moonclock.local"
    card_order: list = field(default_factory=list)
    card_hidden: list = field(default_factory=list)
    compact: bool = False
    tour_seconds: int = 15
    tour_loop: bool = False

    @classmethod
    def load(cls) -> "Settings":
        s = cls()
        try:
            with open(CONFIG_FILE, encoding="utf-8") as fh:
                for k, v in json.load(fh).items():
                    if hasattr(s, k):
                        setattr(s, k, v)
        except (OSError, ValueError):
            pass
        env = os.environ
        try:
            if env.get("LATITUDE"):
                s.latitude = float(env["LATITUDE"])
            if env.get("LONGITUDE"):
                s.longitude = float(env["LONGITUDE"])
        except ValueError:
            pass
        if env.get("AWTRIXHOSTNAME"):
            s.awtrix_host = env["AWTRIXHOSTNAME"]
        if env.get("SPRING_DATA_MONGODB_URI"):
            s.mongodb_uri = env["SPRING_DATA_MONGODB_URI"]
        s.latitude = astro.validate_lat(float(s.latitude))
        s.longitude = astro.validate_lon(float(s.longitude))
        s.card_order = [str(item) for item in s.card_order] if isinstance(s.card_order, list) else []
        s.card_hidden = [str(item) for item in s.card_hidden] if isinstance(s.card_hidden, list) else []
        s.compact = bool(s.compact)
        s.notify_meteors = bool(s.notify_meteors)
        s.notify_passes = bool(s.notify_passes)
        s.notified_meteor = str(s.notified_meteor or "")
        s.notified_passes = [str(item) for item in s.notified_passes] if isinstance(s.notified_passes, list) else []
        s.tour_loop = bool(s.tour_loop)
        try:
            s.tour_seconds = min(20, max(10, int(s.tour_seconds)))
        except (TypeError, ValueError):
            s.tour_seconds = 15
        return s

    def save(self) -> None:
        os.makedirs(CONFIG_DIR, exist_ok=True)
        tmp = CONFIG_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(asdict(self), fh, indent=2)
        os.replace(tmp, CONFIG_FILE)
