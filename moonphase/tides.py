"""Equilibrium Earth–Moon tide.

A port of the web dashboard's ``TidalMechanics``: the radial tide scales as mass over
distance cubed, the solar tide is 0.46 of the mean lunar tide, and the two bulges add at
new and full moon and subtract at the quarters. Distance and elongation come from the same
lunar elements as the rest of Orbitly. This is an open-ocean equilibrium amplitude, not a
harbour prediction, and it carries no sunrise or sunset time.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timezone

from . import astro

MEAN_MOON_DISTANCE_KM = 384_400.0
SOLAR_TO_LUNAR = 0.460
SIDEREAL_MONTH_DAYS = 27.321661
SAMPLE_COUNT = 121
REGIME_THRESHOLD = 0.5
# The web dashboard's bands for the Moon card's badges (km).
NEAR_PERIGEE_KM = 370_400.0
NEAR_APOGEE_KM = 404_000.0
HOUR_ANGLE_DEG_PER_HOUR = (360.98564736629 - 360.0 / SIDEREAL_MONTH_DAYS) / 24.0
JD_UNIX = 2440587.5
ATTRIBUTION = (
    "Calculated from Paul Schlyter's lunar and solar elements "
    "(equilibrium tide, force scales as distance cubed)."
)


def lunar_force(moon_distance_km: float) -> float:
    ratio = MEAN_MOON_DISTANCE_KM / moon_distance_km
    return ratio * ratio * ratio


def solar_force(sun_distance_km: float) -> float:
    ratio = astro.KM_PER_AU / sun_distance_km
    return SOLAR_TO_LUNAR * ratio * ratio * ratio


def alignment_score(elongation_deg: float) -> float:
    return math.cos(math.radians(2.0 * elongation_deg))


def amplitude(lunar: float, solar: float, elongation_deg: float) -> float:
    return max(0.0, lunar + solar * alignment_score(elongation_deg))


def regime(score: float) -> str:
    if score > REGIME_THRESHOLD:
        return "spring"
    if score < -REGIME_THRESHOLD:
        return "neap"
    return "moderate"


def index_at(when: datetime) -> float:
    """Tidal index at ``when``. 1 is the Moon at its mean distance, before the solar term."""
    pos = astro.moon_sun_position(astro.julian_date(when))
    return amplitude(lunar_force(pos.moon_distance_km), solar_force(pos.sun_distance_km),
                     pos.elongation_longitude)


def tide_label(when: datetime) -> str:
    """Awtrix text, matching the web app: ``Spring 1.72``, ``Neap 0.49`` or ``Tide 1.05``."""
    pos = astro.moon_sun_position(astro.julian_date(when))
    score = alignment_score(pos.elongation_longitude)
    name = {"spring": "Spring", "neap": "Neap"}.get(regime(score), "Tide")
    amp = amplitude(lunar_force(pos.moon_distance_km), solar_force(pos.sun_distance_km),
                    pos.elongation_longitude)
    return f"{name} {amp:.2f}"


def moon_badges(phase_name: str, distance_km: float) -> list[str]:
    """``supermoon`` (a full moon inside the perigee band), then ``perigee`` or ``apogee``."""
    if not distance_km or distance_km <= 0:
        return []
    near_perigee = distance_km <= NEAR_PERIGEE_KM
    near_apogee = distance_km >= NEAR_APOGEE_KM
    badges = []
    if phase_name.lower() == "full moon" and near_perigee:
        badges.append("supermoon")
    if near_perigee:
        badges.append("perigee")
    elif near_apogee:
        badges.append("apogee")
    return badges


def greenwich_sidereal_deg(jd: float) -> float:
    t = (jd - 2451545.0) / 36525.0
    gmst = (280.46061837 + 360.98564736629 * (jd - 2451545.0)
            + 0.000387933 * t * t - t * t * t / 38_710_000.0)
    return astro.normalize_angle(gmst)


def lunar_hour_angle_deg(longitude_deg: float, moon_lon_deg: float, jd: float) -> float:
    sublunar = astro.normalize_angle(moon_lon_deg - greenwich_sidereal_deg(jd))
    return astro.normalize_angle(longitude_deg - sublunar)


def _hours_until(hour_angle: float, target: float) -> float:
    delta = astro.normalize_angle(target - hour_angle)
    if delta < 1e-4:
        delta = 360.0
    return delta / HOUR_ANGLE_DEG_PER_HOUR


def next_high_low_hours(hour_angle: float) -> tuple[float, float]:
    """Hours until the next equilibrium high and the next equilibrium low."""
    high = min(_hours_until(hour_angle, 0.0), _hours_until(hour_angle, 180.0))
    low = min(_hours_until(hour_angle, 90.0), _hours_until(hour_angle, 270.0))
    return high, low


def _from_jd(jd: float) -> datetime:
    ms = round((jd - JD_UNIX) * 86_400_000.0)
    return datetime.fromtimestamp(ms / 1000.0, timezone.utc)


@dataclass(frozen=True)
class Sample:
    when: datetime
    amplitude: float
    regime: str
    elongation_deg: float
    moon_distance_km: float
    moon_lon_deg: float


@dataclass(frozen=True)
class Report:
    current: Sample
    next_spring: datetime
    next_neap: datetime
    samples: list[Sample]
    now_index: int
    attribution: str


def _sample(jd: float) -> Sample:
    pos = astro.moon_sun_position(jd)
    elong = pos.elongation_longitude
    lunar = lunar_force(pos.moon_distance_km)
    solar = solar_force(pos.sun_distance_km)
    score = alignment_score(elong)
    return Sample(_from_jd(jd), amplitude(lunar, solar, elong), regime(score), elong,
                  pos.moon_distance_km, pos.moon_lon)


def report(when: datetime) -> Report:
    """One synodic month, from the previous new moon to the next, with ``when`` marked."""
    when = when.astimezone(timezone.utc)
    jd = astro.julian_date(when)
    start = astro.previous_phase_jd(jd, 0.0)
    end = astro.next_phase_jd(jd, 0.0)
    if not end > start + 1.0:
        end = astro.next_phase_jd(start + 1.0, 0.0)
    span = end - start
    samples = []
    now_index = 0
    best = float("inf")
    for i in range(SAMPLE_COUNT):
        t = start + span * i / (SAMPLE_COUNT - 1)
        samples.append(_sample(t))
        miss = abs(t - jd)
        if miss < best:
            best = miss
            now_index = i
    next_spring = min(astro.next_phase_jd(jd, 0.0), astro.next_phase_jd(jd, 180.0))
    next_neap = min(astro.next_phase_jd(jd, 90.0), astro.next_phase_jd(jd, 270.0))
    return Report(_sample(jd), _from_jd(next_spring), _from_jd(next_neap), samples, now_index, ATTRIBUTION)


def equilibrium_at(when: datetime, longitude_deg: float) -> tuple[datetime, datetime]:
    """Next equilibrium high and low at an east-positive longitude, as UTC instants.

    Latitude does not move these times. They are not a coastal tide table.
    """
    when = when.astimezone(timezone.utc)
    jd = astro.julian_date(when)
    pos = astro.moon_sun_position(jd)
    hour = lunar_hour_angle_deg(longitude_deg, pos.moon_lon, jd)
    high_h, low_h = next_high_low_hours(hour)
    epoch = when.timestamp()
    return (datetime.fromtimestamp(epoch + high_h * 3600.0, timezone.utc),
            datetime.fromtimestamp(epoch + low_h * 3600.0, timezone.utc))
