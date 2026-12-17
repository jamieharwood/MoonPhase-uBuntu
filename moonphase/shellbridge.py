"""Desktop bridge for the bundled Orbitly page.

The page keeps its own notification decisions. This module only accepts the
four kinds the desktop app is allowed to show, and it is what the WebKit
policy and the injected script both follow.
"""

from __future__ import annotations

import json
from urllib.parse import urlparse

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
