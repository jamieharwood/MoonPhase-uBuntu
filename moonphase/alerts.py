"""Meteor-peak and satellite-pass notifications.

The decisions match the web dashboard's ``alerts.js``: a shower is announced on its
peak night, once, and not when that night is a cloud no-go; a pass is announced
once, about 15 minutes before it rises, when it is visible and climbs at least 30°.
This module does not call the network.
"""

from __future__ import annotations

import math
from datetime import datetime

PASS_LEAD_MIN = 15
PASS_MIN_EL = 30
PASS_MEMORY_MS = 6 * 60 * 60 * 1000


def meteor_alert(outlook: dict | None, notified_id: str) -> dict | None:
    """The shower night to announce, or None."""
    if not outlook or not outlook.get("shower"):
        return None
    shower = outlook["shower"]
    if shower.get("daysFromToday") != 0:
        return None
    if outlook.get("cloud") == "nogo":
        return None
    ident = f"{shower.get('key') or shower.get('name') or ''}:{shower.get('date') or ''}"
    if ident == notified_id:
        return None
    moon = shower.get("moonLitPercent")
    try:
        moon_lit = float(moon) if moon is not None else None
    except (TypeError, ValueError):
        moon_lit = None
    cloud = outlook.get("cloud")
    return {
        "id": ident,
        "name": outlook.get("name") or shower.get("name") or "",
        "zhr": int(shower.get("zhr") or 0),
        "moonLit": moon_lit,
        "cloud": cloud if cloud in ("go", "maybe") else None,
    }


def js_round(value: float) -> int:
    """``Math.round``: a fraction of a half rounds towards positive infinity."""
    return math.floor(float(value) + 0.5)


def pass_id(start: datetime, key: str) -> str:
    minute = js_round(start.timestamp() * 1000 / 60000)
    return f"{key}:{minute}"


def pass_alerts(passes: list | None, now_ms: float, notified_ids: list | None) -> list[dict]:
    """Visible passes at least 30° high that rise within the next 15 minutes."""
    seen = {item: True for item in (notified_ids or [])}
    out = []
    for item in passes or []:
        if not item or not item.get("visible") or not (item.get("maxEl", 0) >= PASS_MIN_EL):
            continue
        start = item.get("start")
        if not isinstance(start, datetime):
            continue
        start_ms = start.timestamp() * 1000
        ahead = start_ms - now_ms
        if ahead <= 0 or ahead > PASS_LEAD_MIN * 60000:
            continue
        ident = pass_id(start, str(item.get("key")))
        if seen.get(ident):
            continue
        seen[ident] = True
        out.append({"id": ident, "pass": item, "minutes": max(1, js_round(ahead / 60000))})
    out.sort(key=lambda row: row["pass"]["start"])
    return out


def prune_pass_ids(ids: list | None, now_ms: float) -> list[str]:
    """Ids whose rise is still inside the last six hours."""
    kept = []
    for ident in ids or []:
        try:
            minute = float(str(ident).split(":")[-1])
        except ValueError:
            continue
        if minute * 60000 > now_ms - PASS_MEMORY_MS:
            kept.append(ident)
    return kept


def normalize_prefs(value: dict | None) -> dict:
    prefs = {"meteors": True, "passes": True}
    if isinstance(value, dict):
        if isinstance(value.get("meteors"), bool):
            prefs["meteors"] = value["meteors"]
        if isinstance(value.get("passes"), bool):
            prefs["passes"] = value["passes"]
    return prefs
