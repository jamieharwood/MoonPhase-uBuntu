"""Desktop bridge for the bundled Orbitly page.

The page keeps its own notification decisions. This module only accepts the
four kinds the desktop app is allowed to show, and it is what the WebKit
policy and the injected script both follow.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from urllib.parse import urlparse

from . import themes

# Substrings that are never requested. Open-Meteo would carry the saved coordinates.
TRACKING_NEEDLES = (
    "open-meteo.com",
    "open-meteo.",
    "/api/hello",
    "/api/analytics",
    "/api/collect",
    "/api/beacon",
    "/api/track",
    "/api/visit",
    "grafana.com",
    "grafana.net",
    "plausible.io",
    "google-analytics.com",
    "googletagmanager.com",
    "doubleclick.net",
    "facebook.net",
    "segment.io",
    "mixpanel.com",
    "sentry.io",
    "umami",
)

NOTIFY_TAGS = frozenset({"kp-storm", "full-moon-tonight", "full-moon-tomorrow"})
LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost"})
# Themes whose pages are light. Native menus follow the same choice.
LIGHT_THEMES = frozenset({"light", "mission", "daylight"})


# Buttons in the page header that the title bar stands in for.
SHELL_BUTTONS = ("menu-btn", "compact-btn", "tour-btn")
LANGUAGES = ("en", "de", "es", "fr", "pt")
_STAMP = re.compile(r"^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)Z?$")


def _text(value, limit: int = 60) -> str:
    return " ".join(str(value or "").split())[:limit]


def parse_chrome(payload: dict) -> dict:
    """The page's state for the title bar, from a 'chrome' bridge message.

    The page's 'dark' theme is the desktop's 'classic'. Unknown themes fall back
    to classic and unknown languages to English. ``updated`` is the snapshot's
    time in UTC, or None.
    """
    theme = str(payload.get("theme") or "dark")
    theme = "classic" if theme == "dark" else theme
    if themes.get(theme) is None:
        theme = "classic"
    lang = str(payload.get("lang") or "en").split("-")[0].lower()
    if lang not in LANGUAGES:
        lang = "en"
    updated = None
    match = _STAMP.match(str(payload.get("updated") or ""))
    if match:
        clock = match.group(2) if match.group(2).count(":") == 2 else match.group(2) + ":00"
        try:
            updated = datetime.fromisoformat(f"{match.group(1)}T{clock}").replace(tzinfo=timezone.utc)
        except ValueError:
            updated = None
    return {
        "theme": theme,
        "night": payload.get("night") is True,
        "lang": lang,
        "updated": updated,
        "dashboard": payload.get("dashboard") is True,
        "menu": payload.get("menu") is True,
        "compact": payload.get("compact") is True,
        "tour": payload.get("tour") is True,
        "compact_label": _text(payload.get("compactLabel")) or "Compact",
        "compact_title": _text(payload.get("compactTitle"), 120),
        "tour_label": _text(payload.get("tourLabel")) or "Tour",
        "tour_title": _text(payload.get("tourTitle"), 120),
    }


def chrome_css(theme_key: str, night: bool = False) -> str:
    """GTK CSS for the title bar in a page theme, as the 1.10 window drew it:
    the theme's header colours and its rule under the bar. Night mode uses the
    red night palette."""
    t = themes.NIGHT if night else (themes.get(theme_key) or themes.get("classic"))
    return f"""
toolbarview > .top-bar, toolbarview > .top-bar headerbar, headerbar {{
  background-color: {t.header_bg}; color: {t.header_fg}; box-shadow: none; }}
toolbarview > .top-bar {{ border-bottom: {t.rule}; }}
headerbar {{ min-height: 46px; border-bottom: none; }}
headerbar .title, headerbar label {{ color: {t.header_fg}; }}
headerbar .dim-label {{ color: {t.header_fg}; opacity: 0.8; }}
headerbar button {{ color: {t.header_fg}; }}
headerbar button:checked {{ background-color: alpha({t.header_fg}, 0.18); }}
headerbar spinner {{ color: {t.header_fg}; }}
"""


def color_scheme_for(theme: str | None) -> str:
    """``light`` or ``dark`` for the active Orbitly theme."""
    return "light" if (theme or "") in LIGHT_THEMES else "dark"


_WINDOW_BUTTONS = ("minimize", "maximize", "close")


def decoration_layout(user_layout: str | None) -> str:
    """The desktop's button side, with minimize, maximize and close all present."""
    text = (user_layout or "").strip() or ":close"
    if ":" not in text:
        text = ":" + text
    start, _, end = text.partition(":")

    def pieces(side: str) -> list[str]:
        return [part for part in side.split(",") if part]

    def with_window_buttons(side: str) -> str:
        items = pieces(side)
        extras = [part for part in items if part not in _WINDOW_BUTTONS]
        return ",".join(extras + list(_WINDOW_BUTTONS))

    start_buttons = [part for part in pieces(start) if part in _WINDOW_BUTTONS]
    end_buttons = [part for part in pieces(end) if part in _WINDOW_BUTTONS]
    if start_buttons and not end_buttons:
        start = with_window_buttons(start)
    elif end_buttons or not start_buttons:
        end = with_window_buttons(end)
    return f"{start}:{end}"


def request_blocked(url: str) -> bool:
    """True when a page request must not leave the machine."""
    text = (url or "").strip()
    lower = text.lower()
    if any(needle in lower for needle in TRACKING_NEEDLES):
        return True
    if lower.startswith("http://") or lower.startswith("https://") or lower.startswith("ws://") or lower.startswith("wss://"):
        host = (urlparse(text).hostname or "").lower()
        if host not in LOCAL_HOSTS:
            return True
    return False


def notification_allowed(tag: str) -> bool:
    """Storms, full moons, meteor peaks and bright passes. Nothing else."""
    text = tag or ""
    if text in NOTIFY_TAGS:
        return True
    return text.startswith("meteor-") or text.startswith("pass-")


def external_url(url: str) -> bool:
    """A link the desktop browser should open. Local pages stay in the window."""
    text = (url or "").strip()
    parsed = urlparse(text)
    if parsed.scheme == "mailto":
        return bool(parsed.path)
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    return bool(host) and host not in LOCAL_HOSTS


def parse_bridge_message(raw: str) -> dict | None:
    """A quit, an allowed notification, or an external link. Anything else is ignored."""
    try:
        data = json.loads(raw)
    except (TypeError, ValueError):
        return None
    if not isinstance(data, dict):
        return None
    kind = data.get("type")
    if kind == "quit":
        return {"type": "quit"}
    if kind == "notify":
        tag = str(data.get("tag") or "")
        if not notification_allowed(tag):
            return None
        title = str(data.get("title") or "").replace("\n", " ").strip()[:180]
        body = str(data.get("body") or "").replace("\n", " ").strip()[:500]
        if not title:
            return None
        return {"type": "notify", "title": title, "body": body, "tag": tag[:120]}
    if kind == "open":
        url = str(data.get("url") or "")
        if external_url(url):
            return {"type": "open", "url": url}
    return None


def user_script() -> str:
    """Runs before the page. Blocks foreign requests and bridges notifications and quit."""
    needles = json.dumps(list(TRACKING_NEEDLES))
    buttons = json.dumps(list(SHELL_BUTTONS))
    return f"""
(function () {{
  if (window.__orbitlyDesktop) return;
  window.__orbitlyDesktop = true;
  var NEEDLES = {needles};
  function post(message) {{
    try {{
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orbitly)
        window.webkit.messageHandlers.orbitly.postMessage(JSON.stringify(message));
    }} catch (e) {{}}
  }}
  function blocked(url) {{
    var text = '';
    try {{ text = String(url || ''); }} catch (e) {{ return false; }}
    var lower = text.toLowerCase();
    for (var i = 0; i < NEEDLES.length; i++) {{
      if (lower.indexOf(NEEDLES[i]) !== -1) return true;
    }}
    if (/^(https?:|wss?:)/i.test(text)) {{
      try {{
        var host = new URL(text, location.href).hostname;
        if (host !== '127.0.0.1' && host !== 'localhost') return true;
      }} catch (e) {{ return true; }}
    }}
    return false;
  }}
  if (window.fetch) {{
    var origFetch = window.fetch;
    window.fetch = function (input, init) {{
      var url = typeof input === 'string' ? input : (input && input.url);
      if (blocked(url)) return Promise.resolve(new Response(null, {{ status: 204 }}));
      return origFetch.apply(this, arguments);
    }};
  }}
  if (window.XMLHttpRequest) {{
    var origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {{
      if (blocked(url)) {{
        this.__orbitlyBlocked = true;
        return origOpen.call(this, method, 'data:,');
      }}
      return origOpen.apply(this, arguments);
    }};
  }}
  if (navigator.sendBeacon) {{
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {{
      if (blocked(url)) return true;
      return origBeacon(url, data);
    }};
  }}
  if (window.EventSource) {{
    var OrigSource = window.EventSource;
    window.EventSource = function (url, config) {{
      if (blocked(url)) return new OrigSource('data:,');
      return new OrigSource(url, config);
    }};
  }}
  window.OrbitlyTV = window.OrbitlyTV || {{}};
  window.OrbitlyTV.exit = function () {{ post({{ type: 'quit' }}); }};
  window.OrbitlyTV.keepAwake = true;
  function DesktopNotification(title, options) {{
    options = options || {{}};
    post({{ type: 'notify', title: String(title || ''), body: String(options.body || ''), tag: String(options.tag || '') }});
  }}
  DesktopNotification.permission = 'granted';
  DesktopNotification.requestPermission = function () {{ return Promise.resolve('granted'); }};
  window.Notification = DesktopNotification;
  // Greenwich until the reader saves a place. Tonight's chart, passes and
  // moonrise need an observer, and the coordinates never leave this computer.
  try {{
    if (!localStorage.getItem('orbitly.location')) {{
      localStorage.setItem('orbitly.location', JSON.stringify({{
        lat: 51.4769, lon: 0, source: 'manual', name: 'Greenwich',
        savedAt: new Date().toISOString()
      }}));
    }}
  }} catch (e) {{}}
  function stamp() {{
    var el = document.getElementById('last-updated');
    var m = el && /(\\d{{4}}-\\d{{2}}-\\d{{2}})T(\\d{{2}}:\\d{{2}}(?::\\d{{2}})?)/.exec(el.textContent || '');
    return m ? m[1] + 'T' + m[2] : '';
  }}
  function button(id) {{ return document.getElementById(id); }}
  function pressed(id) {{
    var b = button(id);
    return !!(b && b.getAttribute('aria-pressed') === 'true');
  }}
  function label(id) {{ var b = button(id); return b ? (b.textContent || '').trim() : ''; }}
  function title(id) {{ var b = button(id); return b ? (b.getAttribute('title') || '') : ''; }}
  var chromeQueued = false;
  function reportChrome() {{
    if (chromeQueued) return;
    chromeQueued = true;
    setTimeout(function () {{
      chromeQueued = false;
      var root = document.documentElement;
      var theme = root.getAttribute('data-theme') || 'dark';
      var light = theme === 'light' || theme === 'mission' || theme === 'daylight';
      var menu = button('menu-dropdown');
      post({{ type: 'scheme', value: light ? 'light' : 'dark' }});
      post({{
        type: 'chrome', theme: theme, night: root.getAttribute('data-night') === 'on',
        lang: root.getAttribute('lang') || '', updated: stamp(),
        dashboard: !!button('menu-btn'), menu: !!(menu && !menu.hidden),
        compact: pressed('compact-btn'), tour: pressed('tour-btn'),
        compactLabel: label('compact-btn'), compactTitle: title('compact-btn'),
        tourLabel: label('tour-btn'), tourTitle: title('tour-btn')
      }});
    }}, 0);
  }}
  // The title bar stands in for the page header's buttons (see desktop.css).
  window.__orbitlyShell = {{
    click: function (id) {{
      if ({buttons}.indexOf(id) === -1) return false;
      var b = button(id);
      if (!b) return false;
      b.click();
      return true;
    }}
  }};
  if (window.MutationObserver) {{
    new MutationObserver(reportChrome).observe(document.documentElement, {{
      attributes: true, attributeFilter: ['data-theme', 'data-night', 'lang']
    }});
  }}
  document.addEventListener('DOMContentLoaded', function () {{
    if (window.MutationObserver) {{
      var watch = new MutationObserver(reportChrome);
      var updated = button('last-updated');
      if (updated) watch.observe(updated, {{ childList: true, characterData: true, subtree: true }});
      ['compact-btn', 'tour-btn'].forEach(function (id) {{
        var b = button(id);
        if (b) watch.observe(b, {{ attributes: true, attributeFilter: ['aria-pressed', 'title'], childList: true, characterData: true, subtree: true }});
      }});
      var menu = button('menu-dropdown');
      if (menu) watch.observe(menu, {{ attributes: true, attributeFilter: ['hidden'] }});
    }}
    reportChrome();
  }});
  reportChrome();
  window.addEventListener('error', function (event) {{
    post({{ type: 'console', level: 'error', text: String(event.message || 'error') }});
  }});
  if (window.console && console.error) {{
    var origError = console.error.bind(console);
    console.error = function () {{
      try {{ post({{ type: 'console', level: 'error', text: Array.prototype.join.call(arguments, ' ') }}); }} catch (e) {{}}
      return origError.apply(console, arguments);
    }};
  }}
  document.addEventListener('click', function (event) {{
    var node = event.target;
    while (node && node.tagName !== 'A') node = node.parentNode;
    if (!node || !node.href) return;
    if (!blocked(node.href)) return;
    event.preventDefault();
    event.stopPropagation();
    post({{ type: 'open', url: node.href }});
  }}, true);
}})();
"""
