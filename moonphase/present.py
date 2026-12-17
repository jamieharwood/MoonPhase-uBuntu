"""Text for the cards that the web dashboard added after the desktop app last caught up.

Numbers follow the desktop's language. Sun rise and set times are not produced here.
The Tonight micro-card's moonset is left off: the public payload times it for the
server's coordinates, and a time with no place would read as a local one.
"""

from __future__ import annotations

from datetime import datetime, timezone

from . import i18n, skypos
from .i18n import t

_LEVEL = {
    "quiet": "kp_quiet", "unsettled": "kp_unsettled", "active": "kp_active",
    "storm": "kp_storm", "strong": "kp_storm",
}
_SOLAR = {"very_low": "Very low", "low": "Low", "moderate": "Moderate", "high": "High", "very_high": "Very high"}
_RATING = {"excellent": "Excellent", "good": "Good", "fair": "Fair", "poor": "Poor"}


def phase_label(name: str) -> str:
    key = "phase_" + (name or "").lower().replace(" ", "_")
    try:
        return t(key)
    except KeyError:
        return name or ""


def clock(when: datetime) -> str:
    when = when.astimezone(timezone.utc)
    return when.strftime("%H:%M") + " UTC"


def day_clock(when: datetime) -> str:
    when = when.astimezone(timezone.utc)
    month = i18n.months()[when.month - 1]
    return f"{when.day} {month} {clock(when)}"


def _iso(text) -> datetime | None:
    if not isinstance(text, str) or not text:
        return None
    raw = text[:-1] + "+00:00" if text.endswith("Z") else text
    try:
        when = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    return when.astimezone(timezone.utc)


def micro_lines(card: dict) -> list[str]:
    """The lines of one compact card. Empty when the feed has nothing to show."""
    if not card or card.get("ready") is False:
        return []
    data = card.get("data") or {}
    kind = card.get("card")
    if kind == "moon":
        return [phase_label(str(data.get("phase") or "")),
                f"{i18n.number(data.get('illumination') or 0)}%",
                f"{i18n.number(data.get('distanceKm') or 0)} km"]
    if kind == "radiant":
        return [str(data.get("name") or ""),
                f"ZHR {i18n.number(data.get('zhr') or 0)}",
                _days(data.get("daysToPeak"))]
    if kind == "tides":
        lines = [str(data.get("regime") or "").capitalize(), str(data.get("place") or "")]
        high = _iso(data.get("nextHigh"))
        if high:
            lines.append(clock(high))
        return [line for line in lines if line]
    if kind == "tonight":
        # Moonset is the server's clock and is left off on purpose.
        return [phase_label(str(data.get("phase") or "")),
                f"{i18n.number(data.get('illumination') or 0)}%",
                _days(data.get("daysUntilFullMoon"))]
    if kind == "system":
        return [f"{t('planet_earth')} {i18n.number(data.get('sunAu') or 0, 2)} AU",
                f"{t('planet_mars')} {i18n.number(data.get('marsAu') or 0, 2)} AU"]
    if kind == "earth":
        return [f"{i18n.number(data.get('speed') or 0, 1)} km/s",
                f"{i18n.number(data.get('tilt') or 0, 2)}°"]
    if kind == "aurora":
        return [f"Kp {i18n.number(data.get('kp') or 0, 2)}",
                _level(data.get("level")),
                f"G{data.get('gScale') or '0'}"]
    if kind == "solar":
        lines = [str(data.get("currentClass") or "")]
        if data.get("sunspots") is not None:
            lines.append(f"SSN {i18n.number(data.get('sunspots') or 0)}")
        if data.get("cme"):
            lines.append(t("sol_cme"))
        return lines
    if kind == "near":
        return [f"{t('near_people')} {i18n.number(data.get('people') or 0)}",
                f"ISS {i18n.number(data.get('issKm') or 0)} km"]
    if kind == "passes":
        return [f"ISS {i18n.number(data.get('issKm') or 0)} km",
                f"Tiangong {i18n.number(data.get('tiangongKm') or 0)} km",
                f"Hubble {i18n.number(data.get('hubbleKm') or 0)} km"]
    if kind == "deep":
        lines = []
        if data.get("jwstKm"):
            lines.append(f"JWST {i18n.number(data.get('jwstKm') or 0)} km")
        if data.get("voyager1Au"):
            lines.append(f"V1 {i18n.number(data.get('voyager1Au') or 0, 1)} AU")
        return lines
    if kind == "seasons":
        pairs = (("ev_summer_solstice", data.get("summer")), ("ev_winter_solstice", data.get("winter")),
                 ("ev_perihelion", data.get("perihelion")), ("ev_aphelion", data.get("aphelion")))
        ready = []
        for key, value in pairs:
            if isinstance(value, (int, float)):
                ready.append((key, int(value)))
        ready.sort(key=lambda item: item[1])
        return [f"{t(key)} {i18n.number(days)}" for key, days in ready[:2]]
    if kind == "sky":
        lines = [str(data.get("name") or ""), _days(data.get("daysToPeak"))]
        if data.get("eclipseName"):
            lines.append(str(data["eclipseName"]))
        return [line for line in lines if line]
    if kind == "launches":
        return [str(data.get("mission") or ""), str(data.get("rocket") or ""),
                _when(data.get("net"))]
    if kind == "asteroids":
        return [str(data.get("name") or ""), t("ast_distance", data.get("distanceLd") or 0)]
    if kind == "comets":
        return [str(data.get("name") or ""), str(data.get("date") or "")]
    if kind == "history":
        lines = []
        if data.get("tidal") is not None:
            lines.append(f"{t('tides_index')} {i18n.number(data.get('tidal') or 0, 2)}")
        if data.get("moonLit") is not None:
            lines.append(f"{i18n.number(data.get('moonLit') or 0)}%")
        return lines
    return []


def _days(value) -> str:
    if value is None:
        return ""
    try:
        days = int(value)
    except (TypeError, ValueError):
        return ""
    if days == 0:
        return t("days_today")
    if days == 1:
        return t("days_tomorrow")
    if days > 1:
        return t("days_in", days)
    return str(days)


def _level(key) -> str:
    try:
        return t(_LEVEL.get(key, "kp_quiet"))
    except KeyError:
        return str(key or "")


def _when(text) -> str:
    when = _iso(text)
    return day_clock(when) if when else ""


def weather_lines(body: dict | None) -> list[tuple[str, str]]:
    data = (body or {}).get("data") or {}
    if not data:
        return []
    points = data.get("kp") or []
    current = next((p for p in points if p.get("current")), points[-1] if points else None)
    rows = []
    if current and current.get("kp") is not None:
        rows.append(("Kp", i18n.number(current["kp"], 2)))
    g = (data.get("gScale") or {}).get("current")
    if g is not None:
        rows.append(("G", f"G{g}"))
    wind = data.get("solarWind") or {}
    if wind.get("bzGsm") is not None:
        rows.append((t("swx_bz"), f"{i18n.number(wind['bzGsm'], 1)} nT"))
    if wind.get("speed") is not None:
        rows.append((t("swx_speed"), f"{i18n.number(wind['speed'], 0)} km/s"))
    if wind.get("density") is not None:
        rows.append((t("swx_density"), f"{i18n.number(wind['density'], 1)} /cm³"))
    return rows


def kp_points(body: dict | None) -> list[dict]:
    return ((body or {}).get("data") or {}).get("kp") or []


def solar_lines(body: dict | None) -> list[tuple[str, str]]:
    data = (body or {}).get("data") or {}
    xray = data.get("xray") or {}
    if not xray:
        return []
    rows = [(t("sol_title"), str(xray.get("currentClass") or "—"))]
    if xray.get("peak24hClass"):
        rows.append(("24h", str(xray["peak24hClass"])))
    spots = data.get("sunspots") or {}
    if spots.get("ssn") is not None:
        rows.append(("SSN", f"{i18n.number(spots['ssn'], 0)} ({spots.get('period') or ''})".rstrip()))
    cme = data.get("cme")
    if isinstance(cme, dict) and cme.get("estimatedArrival"):
        rows.append((t("sol_cme"), _when(cme["estimatedArrival"])))
    elif cme:
        rows.append((t("sol_cme"), ""))
    return rows


def solar_series(body: dict | None) -> list[float]:
    xray = ((body or {}).get("data") or {}).get("xray") or {}
    out = []
    for point in xray.get("series") or []:
        try:
            out.append(float(point["flux"]))
        except (KeyError, TypeError, ValueError):
            continue
    return out


def shower_rows(body: dict | None) -> list[dict]:
    return ((body or {}).get("data") or {}).get("showers") or []


def highlight_id(body: dict | None) -> str:
    return ((body or {}).get("data") or {}).get("highlightId") or ""


def rating_word(key: str) -> str:
    return _RATING.get(key, key or "")


def solar_level_word(key: str) -> str:
    return _SOLAR.get(key, key or "")


def sky_line(sun_alt: float) -> str:
    state = skypos.sky_state(sun_alt)
    return t({"dark": "u_sky_dark", "twilight": "u_sky_twilight", "daylight": "u_sky_daylight"}[state])
