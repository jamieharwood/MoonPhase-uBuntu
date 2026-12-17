"""Television-mode state, ported from the web dashboard's ``tv.js``.

The page rotates the compact card order. These functions are the part that does not
touch the DOM, so the desktop app can follow the same keys and timings.
"""

from __future__ import annotations

ROTATE_MS = 15000
HOLD_MS = 60000
REFRESH_MS = 60000
UPCOMING = 4

# One micro-card id per dashboard card, in the web app's default order.
CARD_ORDER = (
    "moon", "radiant", "tides", "tonight", "system", "earth", "aurora", "solar",
    "near", "passes", "deep", "seasons", "sky", "launches", "asteroids", "comets", "history",
)


def step_index(index: int, delta: int, count: int) -> int:
    if not count or count < 1:
        return 0
    return ((index + delta) % count + count) % count


def tv_wanted(search: str = "", user_agent: str = "", session: str | None = None) -> bool:
    """True for ``?tv=1``, a user agent containing ``OrbitlyTV``, or a remembered session."""
    if session == "1":
        return True
    if _has_tv_flag(search or ""):
        return True
    return "OrbitlyTV" in (user_agent or "")


def _has_tv_flag(search: str) -> bool:
    query = search[1:] if search.startswith("?") else search
    for part in query.split("&"):
        if part == "tv=1":
            return True
    return False


def card_order() -> list[str]:
    return list(CARD_ORDER)


def upcoming(count: int, index: int, window: int = UPCOMING) -> list[int]:
    take = min(window or 0, max(0, (count or 0) - 1))
    return [step_index(index, i, count) for i in range(1, take + 1)]


def create(count: int, now: int) -> dict:
    n = count if count > 0 else 1
    return {
        "count": n,
        "index": 0,
        "focus": "stage",
        "detail": False,
        "prompt": False,
        "paused": False,
        "holdUntil": 0,
        "rotateAt": (now or 0) + ROTATE_MS,
        "exit": False,
    }


def _clone(state: dict) -> dict:
    return dict(state)


def key_action(event) -> str:
    """Map a key code, a key name, or a ``{key, keyCode}`` dict onto a command."""
    if isinstance(event, dict):
        code = event.get("keyCode") or event.get("which") or 0
        key = event.get("key") or ""
    elif isinstance(event, str):
        code, key = 0, event
    else:
        code, key = int(event or 0), ""
    if code == 37 or key == "ArrowLeft" or key == "Left":
        return "left"
    if code == 39 or key == "ArrowRight" or key == "Right":
        return "right"
    if code == 38 or key == "ArrowUp" or key == "Up":
        return "up"
    if code == 40 or key == "ArrowDown" or key == "Down":
        return "down"
    if code in (13, 23) or key in ("Enter", "Select", "Return", "KP_Enter"):
        return "enter"
    if code in (32, 179) or key in (" ", "space", "MediaPlayPause"):
        return "pause"
    if code in (4, 8, 27) or key in ("Escape", "Backspace", "GoBack", "BrowserBack"):
        return "back"
    return ""


def apply(state: dict, command: str, now: int) -> dict:
    if command == "tick":
        if state["paused"] or state["detail"] or state["prompt"]:
            return state
        if now < state["holdUntil"] or now < state["rotateAt"]:
            return state
        stepped = _clone(state)
        stepped["index"] = step_index(state["index"], 1, state["count"])
        stepped["rotateAt"] = now + ROTATE_MS
        return stepped
    next_state = _clone(state)
    if command in ("left", "right", "up", "down") and next_state["prompt"]:
        next_state["focus"] = "stay" if command in ("left", "up") else "leave"
        return next_state
    if command in ("left", "right"):
        next_state["index"] = step_index(next_state["index"], -1 if command == "left" else 1, next_state["count"])
        next_state["holdUntil"] = now + HOLD_MS
        next_state["rotateAt"] = now + HOLD_MS
        return next_state
    if command in ("up", "down"):
        next_state["focus"] = "stage" if command == "up" else "pause"
        return next_state
    if command == "enter":
        if next_state["prompt"]:
            if next_state["focus"] == "leave":
                next_state["exit"] = True
            else:
                next_state["prompt"] = False
                next_state["focus"] = "stage"
            return next_state
        next_state["detail"] = not next_state["detail"]
        if not next_state["detail"]:
            next_state["rotateAt"] = max(next_state["rotateAt"], now + ROTATE_MS)
        return next_state
    if command == "pause":
        if next_state["paused"] or now < next_state["holdUntil"]:
            next_state["paused"] = False
            next_state["holdUntil"] = 0
            next_state["rotateAt"] = now + ROTATE_MS
        else:
            next_state["paused"] = True
        return next_state
    if command == "back":
        if next_state["prompt"]:
            next_state["prompt"] = False
            next_state["focus"] = "stage"
            return next_state
        if next_state["detail"]:
            next_state["detail"] = False
            next_state["rotateAt"] = max(next_state["rotateAt"], now + ROTATE_MS)
            return next_state
        next_state["prompt"] = True
        next_state["focus"] = "stay"
        return next_state
    return state


def handle(state: dict, key, now: int) -> dict:
    command = key_action(key)
    if not command:
        return state
    return apply(state, command, now)


def retry_delay_ms(attempt: int, retry_after, now: int) -> int:
    if retry_after is not None and retry_after != "":
        text = str(retry_after).strip()
        try:
            if text.replace(".", "", 1).isdigit():
                return min(int(float(text) * 1000), 120000)
        except ValueError:
            pass
        try:
            when = _parse_http_date_ms(text)
        except ValueError:
            when = None
        if when is not None:
            return min(max(0, when - (now or 0)), 120000)
    exp = 1000 * (2 ** (attempt or 0))
    if exp < 0:
        exp = 1000
    return min(exp, 30000)


def _parse_http_date_ms(text: str):
    """ISO-8601 instants only. HTTP dates fall through to the exponential delay."""
    from datetime import datetime
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        return int(datetime.fromisoformat(text).timestamp() * 1000)
    except ValueError:
        return None


def schedule_after(outcome: dict | None, now: int) -> dict:
    outcome = outcome or {}
    if outcome.get("ok"):
        return {"attempt": 0, "delay": REFRESH_MS}
    attempt = outcome.get("attempt") or 0
    delay = retry_delay_ms(attempt, outcome.get("retryAfter"), now)
    if delay < 1000:
        delay = 1000
    return {"attempt": attempt + 1, "delay": delay}


def by_card(items) -> dict:
    out = {}
    if not isinstance(items, list):
        return out
    for item in items:
        if isinstance(item, dict) and isinstance(item.get("card"), str):
            out[item["card"]] = item
    return out
