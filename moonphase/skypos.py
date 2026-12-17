"""Altitudes of the Sun and planets at a saved place.

Built from the same JPL elements as the solar-system card, turned from the ecliptic into
the sky with the Greenwich sidereal time the tides card uses. Altitude is a position in
the sky now. It is not a sunrise or sunset time.
"""

from __future__ import annotations

import math
from datetime import datetime

from . import astro, tides

# Mercury through Saturn are the Tonight card's first list. More adds the two ice giants.
PRIMARY = ("Mercury", "Venus", "Mars", "Jupiter", "Saturn")
MORE = ("Uranus", "Neptune")
_BODIES = {
    "Mercury": astro.MERCURY, "Venus": astro.VENUS, "Mars": astro.MARS,
    "Jupiter": astro.JUPITER, "Saturn": astro.SATURN, "Uranus": astro.URANUS,
    "Neptune": astro.NEPTUNE,
}


def _equatorial(x: float, y: float, z: float, obliquity_deg: float) -> tuple[float, float]:
    eps = math.radians(obliquity_deg)
    y2 = y * math.cos(eps) - z * math.sin(eps)
    z2 = y * math.sin(eps) + z * math.cos(eps)
    ra = math.degrees(math.atan2(y2, x)) % 360.0
    dec = math.degrees(math.atan2(z2, math.hypot(x, y2)))
    return ra, dec


def altitude_deg(ra_deg: float, dec_deg: float, latitude: float, longitude: float, jd: float) -> float:
    lst = astro.normalize_angle(tides.greenwich_sidereal_deg(jd) + longitude)
    ha = math.radians(astro.normalize_angle(lst - ra_deg))
    dec = math.radians(dec_deg)
    lat = math.radians(latitude)
    sin_alt = (math.sin(lat) * math.sin(dec) + math.cos(lat) * math.cos(dec) * math.cos(ha))
    sin_alt = max(-1.0, min(1.0, sin_alt))
    return math.degrees(math.asin(sin_alt))


def sun_altitude_deg(when: datetime, latitude: float, longitude: float) -> float:
    jd = astro.julian_date(when)
    pos = astro.moon_sun_position(jd)
    lon = math.radians(pos.sun_lon)
    ra, dec = _equatorial(math.cos(lon), math.sin(lon), 0.0, astro.axial_tilt_deg(when))
    return altitude_deg(ra, dec, latitude, longitude, jd)


def sky_state(sun_alt: float) -> str:
    """``dark``, ``twilight`` or ``daylight`` from the Sun's altitude. No clock time."""
    if sun_alt < -6.0:
        return "dark"
    if sun_alt < 0.0:
        return "twilight"
    return "daylight"


def planet_altitudes(when: datetime, latitude: float, longitude: float, more: bool = False) -> list[tuple[str, float]]:
    """``(name, altitude degrees)`` for the planets, highest-interest list first."""
    jd = astro.julian_date(when)
    eps = astro.axial_tilt_deg(when)
    earth = astro.EARTH.heliocentric_position(when)
    names = PRIMARY + (MORE if more else ())
    out = []
    for name in names:
        x, y, z = _BODIES[name].heliocentric_position(when)
        ra, dec = _equatorial(x - earth[0], y - earth[1], z - earth[2], eps)
        out.append((name, altitude_deg(ra, dec, latitude, longitude, jd)))
    return out
