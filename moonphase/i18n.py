"""Translations: English, German, Spanish, French and Portuguese (Brazil).

Most strings are shared with the web dashboard and the Android app (``strings_shared.json``,
copied from the web dashboard's i18n.js by ``tools/sync_strings.py``); the desktop app's own
strings are in ``strings_desktop.json``. Formats follow Android, like the web dashboard:
``%1$s`` / ``%1$d`` / ``%1$.1f`` / ``%d`` / ``%s`` / ``%%``, and plural entries are
``{"one": …, "other": …}``.

The language is picked once at start-up (``set_language``): the one chosen in Preferences, or
else the desktop's (``LANGUAGE`` / ``LC_ALL`` / ``LC_MESSAGES`` / ``LANG``), or else English.
Pure Python, so it can be unit tested.
"""

from __future__ import annotations

import json
import os
import re

LANGUAGES = ("en", "de", "es", "fr", "pt")
#: Each language's own name, for the Preferences list
NAMES = {"en": "English", "de": "Deutsch", "es": "Español", "fr": "Français", "pt": "Português"}
SYSTEM = "system"

_HERE = os.path.dirname(__file__)


def _load() -> dict[str, dict]:
    with open(os.path.join(_HERE, "strings_shared.json"), encoding="utf-8") as fh:
        table = json.load(fh)
    with open(os.path.join(_HERE, "strings_desktop.json"), encoding="utf-8") as fh:
        desktop = json.load(fh)
    for lang in LANGUAGES:
        table.setdefault(lang, {}).update(desktop.get(lang, {}))
    return table


STRINGS = _load()
_lang = "en"

# Decimal point and thousands separator (French uses a narrow no-break space).
_SEPARATORS = {"en": (".", ","), "de": (",", "."), "es": (",", "."), "fr": (",", " "),
               "pt": (",", ".")}


def detect(env=None) -> str:
    """The desktop's language, if it is one we have, else English."""
    env = os.environ if env is None else env
    candidates = []
    if env.get("LANGUAGE"):
        candidates += env["LANGUAGE"].split(":")
    candidates += [env.get("LC_ALL", ""), env.get("LC_MESSAGES", ""), env.get("LANG", "")]
    for c in candidates:
        code = c.split(".")[0].split("@")[0].split("_")[0].lower()
        if code in LANGUAGES:
            return code
        if code and code not in ("c", "posix"):
            break                       # the first real preference wins, even if unsupported
    return "en"


def set_language(choice: str | None = SYSTEM, env=None) -> str:
    """Use ``choice`` (a code from LANGUAGES, or "system" for the desktop's language)."""
    global _lang
    _lang = choice if choice in LANGUAGES else detect(env)
    return _lang


def language() -> str:
    return _lang


def _raw(key: str):
    value = STRINGS.get(_lang, {}).get(key)
    if value is None:
        value = STRINGS["en"].get(key)
    if value is None:
        raise KeyError(key)
    return value


_FORMAT = re.compile(r"%%|%(?:(\d+)\$)?(\.\d+)?([dsf])")


def number(value: float, decimals: int = 0, grouping: bool = True) -> str:
    """``value`` with the current language's decimal point and thousands separator."""
    text = f"{value:,.{decimals}f}" if grouping else f"{value:.{decimals}f}"
    point, thousands = _SEPARATORS.get(_lang, (".", ","))
    if (point, thousands) == (".", ","):
        return text
    return text.replace(",", "\0").replace(".", point).replace("\0", thousands)


def _format(text: str, args) -> str:
    position = 0

    def sub(m):
        nonlocal position
        if m.group(0) == "%%":
            return "%"
        index = int(m.group(1)) - 1 if m.group(1) else position
        position += 1
        v = args[index]
        kind, precision = m.group(3), m.group(2)
        if kind == "d":
            return number(v, 0)
        if kind == "f":
            return number(v, int(precision[1:]) if precision else 6)
        return str(v)

    return _FORMAT.sub(sub, text)


def t(key: str, *args) -> str:
    """The translation of ``key``, with ``args`` filled in."""
    value = _raw(key)
    if isinstance(value, dict):
        value = value.get("other", next(iter(value.values())))
    return _format(value, args) if args or "%" in value else value


def _category(n: float) -> str:
    """CLDR plural category for the languages we have: French and Portuguese (Brazil) treat 0
    and 1 as singular; English, German and Spanish only 1."""
    if _lang in ("fr", "pt"):
        return "one" if 0 <= n < 2 and float(n).is_integer() else "other"
    return "one" if n == 1 else "other"


def plural(key: str, n: float, *args) -> str:
    """The form of ``key`` for the count ``n``; ``args`` default to ``n`` itself."""
    value = _raw(key)
    if isinstance(value, dict):
        value = value.get(_category(n), value.get("other"))
    return _format(value, args or (n,))


def months() -> list[str]:
    """Short month names, January first."""
    return t("u_months_short").split(",")


def short_date(d, year: bool = False) -> str:
    """``d`` as "14 Dec" (with ``year``, "14 Dec 2026"), in the current language."""
    text = t("u_date_short", d.day, months()[d.month - 1])
    return t("u_date_year", text, d.year) if year else text
