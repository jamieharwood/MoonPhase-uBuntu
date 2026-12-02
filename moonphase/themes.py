"""Colour themes, ported from the MoonPhase web dashboard's theme menu.

Each palette overrides libadwaita's named colours, so every standard widget
follows it, plus a few app-specific ones (the Moon colour and the chart line).
"System" applies nothing and follows the desktop's light/dark preference.

The web app names several palettes after space organisations. Orbitly is
published in the Snap Store, so here they have neutral names and make no
reference to any organisation.

Pure Python with no GTK dependency, so it can be unit tested.
"""

from __future__ import annotations

from dataclasses import dataclass

SYSTEM = "system"


@dataclass(frozen=True)
class Theme:
    key: str
    label: str
    dark: bool
    bg: str            # window background
    card: str          # card background
    border: str
    fg: str            # primary text
    fg_dim: str        # secondary text
    accent: str        # accent / highlight
    moon: str          # illumination figure, phase name and phase strip
    red: str           # errors, storm warnings
    header_bg: str
    header_fg: str
    rule: str          # header bottom border, e.g. "3px solid #ff2e97"
    radius: int        # card corner radius (px)
    font: str          # CSS font-family list
    accent_fg: str = ""  # text on the accent colour; picked automatically when empty


MONO = '"Courier New", Courier, monospace'
SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif'

THEMES: list[Theme] = [
    Theme("classic", "Classic", True, "#030a1a", "#071526", "#0d2a4a", "#c8dff0", "#7aa8cc",
          "#00d4ff", "#f0e68c", "#ff4444", "#030a1a", "#00d4ff", "1px solid #0d2a4a", 8, MONO),
    Theme("light", "Light", False, "#f0f4f8", "#ffffff", "#c0d4eb", "#1a2e45", "#3a6a9a",
          "#005fa3", "#000000", "#bb2222", "#f0f4f8", "#005fa3", "1px solid #c0d4eb", 8, MONO),
    Theme("monochrome", "Monochrome", True, "#000000", "#0a0a0a", "#2a2a2a", "#ffffff", "#9a9a9a",
          "#ffffff", "#ffffff", "#ff5a5a", "#000000", "#ffffff", "1px solid #ffffff", 0, SANS),
    Theme("mission", "Mission Blue", False, "#eef2f7", "#ffffff", "#d3dce8", "#1b1b1b", "#3e4c63",
          "#0b3d91", "#0b3d91", "#fc3d21", "#0b3d91", "#ffffff", "4px solid #fc3d21", 2, SANS),
    Theme("sky", "Sky", True, "#061525", "#0c243c", "#1d4e78", "#e7f4fb", "#8eb8d0",
          "#5ec8ef", "#d7f1fb", "#ff6b6b", "#00205b", "#ffffff", "3px solid #7ed0f2", 6, SANS),
    Theme("neon", "Neon", True, "#050505", "#111111", "#2c2c2c", "#ffffff", "#b3b3b3",
          "#ff2e97", "#ffd0ea", "#ff4d6a", "#000000", "#ffffff", "3px solid #ff2e97", 0, SANS),
    Theme("daylight", "Daylight", False, "#f3f5f7", "#ffffff", "#d5dde6", "#1c2430", "#4d5d70",
          "#004b87", "#004b87", "#c0392b", "#004b87", "#ffffff", "4px solid #e87722", 2, SANS),
    Theme("indigo", "Indigo", True, "#07101c", "#0e1c30", "#1e3d66", "#e8f2ff", "#9bb4d4",
          "#3ec6ff", "#d6ebff", "#ef4135", "#001e60", "#ffffff", "3px solid #3ec6ff", 4, SANS),
    Theme("copper", "Copper", True, "#161210", "#221c19", "#3d322b", "#f6eee8", "#c2aea0",
          "#e07a3d", "#f0c7a8", "#e05a4f", "#100e0c", "#f6eee8", "3px solid #e07a3d", 2, SANS),
    Theme("gold", "Gold", True, "#070b16", "#12182b", "#2a3658", "#f8f3e4", "#cbb98a",
          "#f5c518", "#ffe27a", "#ff6b5a", "#070b16", "#ffe27a", "3px solid #f5c518", 10, SANS),
]
BY_KEY = {t.key: t for t in THEMES}

# Night mode: red on black for stargazing, from the Android app's NightColorScheme. No blue
# or green light, so dark-adapted eyes keep their sensitivity. It replaces any chosen theme.
NIGHT = Theme("night", "Night", True, "#000000", "#1a0000", "#450a0a", "#e04040", "#b03030",
              "#ff5252", "#ff5252", "#ff8a80", "#000000", "#e04040", "1px solid #450a0a", 8, SANS,
              accent_fg="#200000")

# Menu order: follow the desktop first, then the palettes.
CHOICES: list[tuple[str, str]] = [(SYSTEM, "Follow System")] + [(t.key, t.label) for t in THEMES]


# Halo colour around the animated moon (the web dashboard's --moon-glow). Themes not
# listed have none there and use the plain light or dark fallback.
MOON_GLOW: dict[str, tuple[int, int, int, float]] = {
    "classic": (240, 230, 140, 0.5),
    "sky": (94, 200, 239, 0.35),
    "neon": (255, 46, 151, 0.35),
    "indigo": (62, 198, 255, 0.3),
    "copper": (224, 122, 61, 0.35),
    "gold": (245, 197, 24, 0.45),
}
_GLOW_LIGHT = (90, 110, 140, 0.28)
_GLOW_DARK = (240, 230, 140, 0.4)


def moon_glow(key: str, dark: bool) -> tuple[float, float, float, float]:
    """RGBA (0-1) for the animated moon's halo. 'system' uses the Classic glow when dark."""
    if key not in BY_KEY:
        key = "classic" if dark else ""
    r, g, b, a = MOON_GLOW.get(key) or (_GLOW_DARK if dark else _GLOW_LIGHT)
    return r / 255, g / 255, b / 255, a


def get(key: str) -> Theme | None:
    """The palette for a key, or None for 'system' and unknown keys."""
    return BY_KEY.get(key)


def rgb(hex_colour: str) -> tuple[float, float, float]:
    h = hex_colour.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))  # type: ignore[return-value]


def _luminance(hex_colour: str) -> float:
    def lin(c):
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (lin(c) for c in rgb(hex_colour))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def on_colour(hex_colour: str) -> str:
    """Black or white, whichever reads better on the given background."""
    return "#000000" if _luminance(hex_colour) > 0.4 else "#ffffff"


def named_colours(theme: Theme) -> dict[str, str]:
    """libadwaita's named colours for a palette, by their libadwaita 1.5 names."""
    t = theme
    colours = {
        "accent_color": t.accent,
        "accent_bg_color": t.accent,
        "accent_fg_color": t.accent_fg or on_colour(t.accent),
        "destructive_color": t.red,
        "destructive_bg_color": t.red,
        "error_color": t.red,
        "window_bg_color": t.bg,
        "window_fg_color": t.fg,
        "view_bg_color": t.bg,
        "view_fg_color": t.fg,
        "headerbar_bg_color": t.header_bg,
        "headerbar_fg_color": t.header_fg,
        "headerbar_backdrop_color": t.header_bg,
        "headerbar_border_color": t.border,
        "card_bg_color": t.card,
        "card_fg_color": t.fg,
        "card_shade_color": t.border,
        "dialog_bg_color": t.card,
        "dialog_fg_color": t.fg,
        "popover_bg_color": t.card,
        "popover_fg_color": t.fg,
    }
    if t is NIGHT:
        colours.update(headerbar_shade_color=t.border, shade_color="rgba(0, 0, 0, 0.6)",
                       success_color=t.accent, warning_color=t.accent)
    return colours


def css(theme: Theme, variables: bool = False) -> str:
    """GTK CSS that applies a palette over libadwaita's colours.

    libadwaita 1.5 takes them as named colours (``@define-color window_fg_color``); 1.6 and
    later take CSS variables (``--window-fg-color``) and mostly ignore the named colours.
    ``variables`` adds the variables too; pass it for libadwaita 1.6+ only, since GTK before
    4.16 doesn't parse them. (The snap's GNOME runtime has a newer libadwaita than the
    desktop it runs on, so both are needed.)"""
    t = theme
    colours = named_colours(t)
    named = "\n".join(f"@define-color {name} {value};" for name, value in colours.items())
    custom = ""
    if variables:
        custom = ":root {\n" + "\n".join(
            f"  --{name.replace('_', '-')}: {value};" for name, value in colours.items()) + "\n}\n"
    return named + "\n" + custom + f"""
window, window * {{ font-family: {t.font}; }}
toolbarview > .top-bar, toolbarview > .top-bar headerbar, headerbar {{
  background-color: {t.header_bg}; color: {t.header_fg}; box-shadow: none; }}
toolbarview > .top-bar {{ border-bottom: {t.rule}; }}
toolbarview > .top-bar headerbar .dim-label {{ color: {t.header_fg}; opacity: 0.8; }}
.mp-card {{ border-radius: {t.radius}px; border: 1px solid {t.border}; box-shadow: none; }}
.mp-key, .mp-stat-key, .mp-hero-label, .mp-note, .dim-label {{ color: {t.fg_dim}; opacity: 1; }}
.mp-moon {{ color: {t.moon}; }}
.mp-card-title {{ color: {t.accent}; }}
progressbar.mp-cycle progress {{ background-color: {t.moon}; }}
""" + (NIGHT_CSS if t is NIGHT else "")


# libadwaita draws a few things in white or grey whatever the palette says; keep them red.
NIGHT_CSS = f"""
switch > slider, scale > trough > slider {{ background-color: {NIGHT.fg}; }}
switch:checked {{ background-color: {NIGHT.border}; }}
progressbar > trough, scale > trough, switch {{ background-color: {NIGHT.card}; }}
selection, text selection {{ background-color: {NIGHT.border}; color: {NIGHT.fg}; }}
*:focus-visible {{ outline-color: {NIGHT.border}; }}
window.csd {{ outline-color: {NIGHT.border}; }}
"""
