"""The sky calendar: meteor shower peaks and eclipses (port of the Android app's SkyEvents).

Meteor showers are annual peaks from the IMO calendar, each with how bright the Moon is that
night (a bright Moon washes out all but the brightest meteors). Eclipses come from NASA's
catalogue for 2026–2030. Pure Python, so it can be unit tested.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timezone

from . import astro, i18n

METEOR_SHOWER, SOLAR_ECLIPSE, LUNAR_ECLIPSE = "meteor_shower", "solar_eclipse", "lunar_eclipse"
ICONS = {METEOR_SHOWER: "🌠", SOLAR_ECLIPSE: "🌑", LUNAR_ECLIPSE: "🌕"}


@dataclass(frozen=True)
class SkyEvent:
    kind: str
    name: str
    date: date            # UTC date of the peak, or of greatest eclipse
    detail: str
    key: str = ""         # shower id (e.g. "perseids") or eclipse type (e.g. "solar_total")
    zhr: int = 0          # a shower's peak rate per hour, in ideal conditions
    moon_lit: int = 0     # the Moon's illumination on a shower's peak night, %

    @property
    def icon(self) -> str:
        return ICONS[self.kind]

    def days_from(self, today: date) -> int:
        return (self.date - today).days


# id, name, peak month and day, zenithal hourly rate
SHOWERS = (
    ("quadrantids", "Quadrantids", 1, 3, 110),
    ("lyrids", "Lyrids", 4, 22, 18),
    ("eta_aquariids", "Eta Aquariids", 5, 6, 50),
    ("delta_aquariids", "Southern Delta Aquariids", 7, 30, 25),
    ("perseids", "Perseids", 8, 12, 100),
    ("draconids", "Draconids", 10, 8, 10),
    ("orionids", "Orionids", 10, 21, 20),
    ("s_taurids", "Southern Taurids", 11, 5, 5),
    ("n_taurids", "Northern Taurids", 11, 12, 5),
    ("leonids", "Leonids", 11, 17, 15),
    ("geminids", "Geminids", 12, 14, 150),
    ("ursids", "Ursids", 12, 22, 10),
)


def _eclipse(kind, y, m, d, name, where):
    prefix = "solar" if kind == SOLAR_ECLIPSE else "lunar"
    return SkyEvent(kind, name, date(y, m, d), where, f"{prefix}_{name.split(' ')[0].lower()}")


_S, _L = SOLAR_ECLIPSE, LUNAR_ECLIPSE

ECLIPSES = sorted((
    _eclipse(_S, 2026, 2, 17, "Annular solar eclipse", "Antarctica, southern Africa (partial)"),
    _eclipse(_L, 2026, 3, 3, "Total lunar eclipse", "Pacific, Americas, East Asia, Australia"),
    _eclipse(_S, 2026, 8, 12, "Total solar eclipse", "Greenland, Iceland, Spain; partial in Europe"),
    _eclipse(_L, 2026, 8, 28, "Partial lunar eclipse", "Americas, Europe, Africa"),
    _eclipse(_S, 2027, 2, 6, "Annular solar eclipse", "South America, Atlantic, Africa (partial)"),
    _eclipse(_L, 2027, 2, 20, "Penumbral lunar eclipse", "Americas, Europe, Africa, Asia"),
    _eclipse(_L, 2027, 7, 18, "Penumbral lunar eclipse", "Asia, Australia, Pacific"),
    _eclipse(_S, 2027, 8, 2, "Total solar eclipse", "Spain, North Africa, Middle East"),
    _eclipse(_L, 2027, 8, 17, "Penumbral lunar eclipse", "Americas, Atlantic"),
    _eclipse(_L, 2028, 1, 12, "Partial lunar eclipse", "Americas, Europe, Africa"),
    _eclipse(_S, 2028, 1, 26, "Annular solar eclipse", "South America, Spain, Portugal"),
    _eclipse(_L, 2028, 7, 6, "Partial lunar eclipse", "Europe, Africa, Asia, Australia"),
    _eclipse(_S, 2028, 7, 22, "Total solar eclipse", "Australia, New Zealand"),
    _eclipse(_L, 2028, 12, 31, "Total lunar eclipse", "Europe, Africa, Asia, Australia"),
    _eclipse(_S, 2029, 1, 14, "Partial solar eclipse", "North America"),
    _eclipse(_L, 2029, 6, 26, "Total lunar eclipse", "Americas, Europe, Africa"),
    _eclipse(_S, 2029, 6, 12, "Partial solar eclipse", "Arctic, Scandinavia, Russia"),
    _eclipse(_S, 2029, 7, 11, "Partial solar eclipse", "Southern Chile and Argentina"),
    _eclipse(_S, 2029, 12, 5, "Partial solar eclipse", "Antarctica, southern Argentina"),
    _eclipse(_L, 2029, 12, 20, "Total lunar eclipse", "Americas, Europe, Africa, Asia"),
    _eclipse(_S, 2030, 6, 1, "Annular solar eclipse", "Europe, North Africa, Asia"),
    _eclipse(_L, 2030, 6, 15, "Partial lunar eclipse", "Africa, Asia, Australia"),
    _eclipse(_L, 2030, 12, 9, "Penumbral lunar eclipse", "Asia, Australia, Americas"),
    _eclipse(_S, 2030, 11, 25, "Total solar eclipse", "Southern Africa, Australia"),
), key=lambda e: e.date)


def _next_annual(from_date: date, month: int, day: int) -> date:
    d = date(from_date.year, month, day)
    return d if d >= from_date else date(from_date.year + 1, month, day)


def moon_lit_percent(d: date) -> int:
    """The Moon's illumination at midnight UTC starting ``d``, %."""
    return astro.MoonPhase.at(datetime(d.year, d.month, d.day, tzinfo=timezone.utc)).illumination_percent


def sky_text(lit: int) -> str:
    if lit <= 25:
        return "dark skies"
    if lit <= 60:
        return "some moonlight"
    return "bright Moon"


def meteor_showers(from_date: date) -> list[SkyEvent]:
    """The next peak of every shower on or after ``from_date``, with the Moon's brightness."""
    out = []
    for key, name, month, day, zhr in SHOWERS:
        d = _next_annual(from_date, month, day)
        lit = moon_lit_percent(d)
        out.append(SkyEvent(METEOR_SHOWER, name, d, f"up to ~{zhr}/hr · Moon {lit}% lit ({sky_text(lit)})",
                            key, zhr, lit))
    return out


_CLOCK_NAMES = {
    "delta_aquariids": "Delta Aquariids",
    "s_taurids": "S Taurids",
    "n_taurids": "N Taurids",
}


def meteor_clock(today: date) -> str | None:
    """Awtrix text for the soonest shower peak: ``Geminids peak`` or ``Geminids 3d``."""
    showers = meteor_showers(today)
    if not showers:
        return None
    showers.sort(key=lambda event: (event.days_from(today), -event.zhr))
    event = showers[0]
    name = _CLOCK_NAMES.get(event.key, event.name)
    days = event.days_from(today)
    return f"{name} peak" if days == 0 else f"{name} {days}d"


def upcoming(from_date: date, count: int = 8) -> list[SkyEvent]:
    """The next ``count`` events (showers and eclipses) from ``from_date``, soonest first."""
    events = meteor_showers(from_date) + [e for e in ECLIPSES if e.date >= from_date]
    return sorted(events, key=lambda e: e.date)[:count]


def days_text(days: int) -> str:
    if days == 0:
        return i18n.t("days_today")
    if days == 1:
        return i18n.t("days_tomorrow")
    return i18n.t("days_in", days)


def sky_key(lit: int) -> str:
    """The translation key for how dark a shower's peak night is."""
    return "sky_dark" if lit <= 25 else "sky_some_moon" if lit <= 60 else "sky_bright_moon"


def name_text(e: SkyEvent) -> str:
    """The event's name in the current language."""
    return i18n.t(("shower_" if e.kind == METEOR_SHOWER else "ecl_") + e.key)


def detail_text(e: SkyEvent) -> str:
    """A shower's rate and moonlight, or where an eclipse is seen, in the current language."""
    if e.kind == METEOR_SHOWER:
        return i18n.t("shower_detail", e.zhr, e.moon_lit, i18n.t(sky_key(e.moon_lit)))
    return i18n.t(f"ecl_{e.date:%Y_%m_%d}")
