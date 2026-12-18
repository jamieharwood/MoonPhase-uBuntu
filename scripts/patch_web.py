#!/usr/bin/env python3
"""Strip tracking from a bundled Orbitly frontend.

The desktop app keeps the website's pages and client-side calculations.
Visit analytics and the Open-Meteo cloud request are removed here, and again
at runtime, so a saved location is never sent to a third party. The Devices
link stays hidden. Run by scripts/sync-web.sh after each update.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

REPORT_VISIT_START = "  // ── Visit analytics"
REPORT_VISIT_END = "  })();\n"
REPORT_VISIT_REPLACEMENT = (
    "  // Visit analytics are omitted from the desktop app. Nothing is reported.\n"
    "  (function reportVisit() {})();\n"
)

LOAD_CLOUD_START = "  function loadCloud("
LOAD_CLOUD_END = "\n  function render()"
LOAD_CLOUD_REPLACEMENT = """  function loadCloud(gen, loc, shower, startMs, endMs) {
    // The desktop app does not send coordinates to Open-Meteo. No cloud verdict.
    paintCloud(null);
    announce(shower, null);
  }

  function render()"""

SW_OLD = """  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/service-worker.js')
      .then(function () { console.log('[SW] Registered.'); })
      .catch(function (err) { console.warn('[SW] Registration failed:', err.message); });
  }"""

SW_NEW = """  if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      regs.forEach(function (reg) { reg.unregister(); });
    }).catch(function () {});
  }"""


def _replace_once(text: str, start: str, end: str, replacement: str, label: str) -> str:
    if replacement.strip() in text and start not in text:
        return text
    begin = text.find(start)
    if begin < 0:
        if replacement.strip() in text:
            return text
        raise SystemExit(f"bundled frontend is missing {label}")
    finish = text.find(end, begin + len(start))
    if finish < 0:
        raise SystemExit(f"bundled frontend has a broken {label} block")
    return text[:begin] + replacement + text[finish + len(end):]


def patch_app_js(text: str) -> str:
    text = _replace_once(text, REPORT_VISIT_START, REPORT_VISIT_END, REPORT_VISIT_REPLACEMENT, "visit analytics")
    text = text.replace(SW_OLD, SW_NEW)
    # Chart.js is loaded first. If it is missing, new Chart() used to abort the
    # rest of this file: the Moon drawing, Earth fields, History and Compact.
    unguarded = "    var ctx = document.getElementById('history-chart');\n    if (!ctx) return;\n"
    guarded = (
        "    var ctx = document.getElementById('history-chart');\n"
        "    if (!ctx || typeof Chart !== 'function') return;\n"
    )
    if unguarded in text:
        text = text.replace(unguarded, guarded, 1)
    if "history-chart" in text and "typeof Chart !== 'function'" not in text:
        raise SystemExit("history chart is not guarded")
    if "serviceWorker.register" in text:
        raise SystemExit("service worker registration is still in app.js")
    if "/api/hello" in text:
        raise SystemExit("visit analytics still call /api/hello")
    return text


def patch_meteors_js(text: str) -> str:
    if "api.open-meteo.com" not in text and "does not send coordinates to Open-Meteo" in text:
        return text
    return _replace_once(text, LOAD_CLOUD_START, LOAD_CLOUD_END, LOAD_CLOUD_REPLACEMENT, "Open-Meteo request")


_KOFI = re.compile(
    r"<a href='(https://ko-fi.com/[^']+)'[^>]*class='footer-kofi'>.*?</a>",
    re.S,
)
_SPONSOR = re.compile(
    r"""<iframe src="(https://github.com/sponsors/[^"]+)"[^>]*>\s*</iframe>(?:\s*<!-- pragma: allowlist secret -->)?""",
    re.S,
)
_SNAP = re.compile(
    r'<a href="(https://snapcraft.io/orbitly)"[^>]*class="footer-snap">.*?</a>',
    re.S,
)

_CUP = (
    "<svg viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'>"
    "<path fill='currentColor' d='M5 7h11v6.2a3.8 3.8 0 0 1-3.8 3.8H8.8A3.8 3.8 0 0 1 5 13.2V7z'/>"
    "<path fill='none' stroke='currentColor' stroke-width='1.8' d='M16 9h2.2a2.4 2.4 0 0 1 0 4.8H16'/>"
    "</svg>"
)
_HEART = (
    "<svg viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'>"
    "<path fill='currentColor' d='M12 20s-7-4.5-7-9.1A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.9C19 15.5 12 20 12 20z'/>"
    "</svg>"
)
_SNAP_MARK = (
    "<svg viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'>"
    "<circle cx='12' cy='12' r='8' fill='none' stroke='currentColor' stroke-width='2'/>"
    "<circle cx='12' cy='12' r='3' fill='currentColor'/>"
    "</svg>"
)
# A house, drawn here. Nothing is fetched for the Home Assistant mark.
_HOUSE = (
    "<svg viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'>"
    "<path fill='none' stroke='currentColor' stroke-width='2' stroke-linejoin='round' stroke-linecap='round' "
    "d='M4 11.2 12 4.5 20 11.2'/>"
    "<path fill='none' stroke='currentColor' stroke-width='2' stroke-linejoin='round' "
    "d='M6.5 10.2V19.5h11V10.2'/>"
    "<path fill='currentColor' d='M10.5 19.5v-4.2h3v4.2z'/>"
    "</svg>"
)
HACS_URL = "https://github.com/jamieharwood/orbitly-ha-integration"  # pragma: allowlist secret
HACS_LABEL = "Home Assistant"
HACS_ARIA = "Home Assistant (HACS)"

_LOCAL_SNAP = re.compile(
    r"<a class='footer-badge footer-snap' href='https://snapcraft.io/orbitly'[^>]*>.*?</a>",
    re.S,
)


def _badge(css: str, href: str, label: str, icon: str, aria: str | None = None, title: str | None = None) -> str:
    name = aria or label
    title_attr = f" title='{title}'" if title else ""
    return (
        f"<a class='footer-badge {css}' href='{href}' target='_blank' rel='noopener' "
        f"aria-label='{name}'{title_attr}>"
        f"{icon}<span>{label}</span></a>"
    )


def _hacs_badge() -> str:
    # The public repository name matches a configured secret scanner value.
    return _badge("footer-hacs", HACS_URL, HACS_LABEL, _HOUSE, HACS_ARIA, HACS_ARIA) + " <!-- pragma: allowlist secret -->"


def _ensure_hacs(text: str) -> str:
    """Put the local HACS badge immediately after the Snap badge. Offline, and idempotent."""
    if "footer-badge footer-hacs" in text and HACS_URL in text:
        return text
    match = _LOCAL_SNAP.search(text)
    if not match:
        return text
    return text[:match.end()] + "\n        " + _hacs_badge() + text[match.end():]


def patch_footer(text: str) -> str:
    """Replace remote footer images and the sponsor frame with inline artwork."""
    remote = "storage.ko-fi.com" in text or "snapcraft.io/en/" in text or "<iframe" in text
    if remote:
        kofi = _KOFI.search(text)
        sponsor = _SPONSOR.search(text)
        snap = _SNAP.search(text)
        if not (kofi and sponsor and snap):
            raise SystemExit("footer graphics changed and could not be rewritten locally")
        sponsor_page = sponsor.group(1)
        if sponsor_page.endswith("/button"):
            sponsor_page = sponsor_page[: -len("/button")]
        replacement = "\n        ".join((
            _badge("footer-kofi", kofi.group(1), "Ko-fi", _CUP),
            _badge("footer-sponsor", sponsor_page, "Sponsor", _HEART) + " <!-- pragma: allowlist secret -->",
            _badge("footer-snap", snap.group(1), "Snap Store", _SNAP_MARK),
        ))
        text = _KOFI.sub(lambda _m: "", text, count=1)
        text = _SPONSOR.sub(lambda _m: "", text, count=1)
        text = _SNAP.sub(lambda _m: replacement, text, count=1)
        if "storage.ko-fi.com" in text or "snapcraft.io/en/" in text or "<iframe" in text:
            raise SystemExit("remote footer graphics are still in the page")
    return _ensure_hacs(text)


def patch_index_html(text: str) -> str:
    # Chart.js is the only script the site loads from a CDN. The desktop window
    # cannot fetch that host, so the copy in vendor/ is used instead.
    text = text.replace(
        "https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js",
        "vendor/chart.umd.min.js",
    )
    if "cdn.jsdelivr.net" in text:
        raise SystemExit("a jsDelivr script is still in index.html")
    text = text.replace("var SHOW_DEVICES_LINK = true;", "var SHOW_DEVICES_LINK = false;")
    if "var SHOW_DEVICES_LINK = false;" not in text:
        raise SystemExit("Devices link flag is missing")
    link = '<link rel="stylesheet" href="desktop.css">'
    if link not in text:
        anchors = (
            '<link rel="stylesheet" href="tour.css?v=3">',
            '<link rel="stylesheet" href="style.css?v=27">',
        )
        placed = False
        for anchor in anchors:
            if anchor in text:
                text = text.replace(anchor, anchor + "\n  " + link, 1)
                placed = True
                break
        if not placed and "<head>" in text:
            text = text.replace("<head>", "<head>\n  " + link, 1)
            placed = True
        if not placed and "<html" in text.lower():
            raise SystemExit("cannot find the stylesheet list to attach desktop.css")
    lines = []
    for line in text.splitlines(keepends=True):
        if "github.com/sponsors/" in line and "pragma: allowlist secret" not in line:
            newline = "\n" if line.endswith("\n") else ""
            line = line.rstrip("\n") + " <!-- pragma: allowlist secret -->" + newline
        lines.append(line)
    return patch_footer("".join(lines))


def install_desktop_css(root: Path) -> None:
    """Keep the desktop form stylesheet after sync-web.sh replaces web/static."""
    source = Path(__file__).resolve().parents[1] / "web" / "desktop.css"
    if not source.is_file():
        raise SystemExit("web/desktop.css is missing")
    target = root / "desktop.css"
    if source.resolve() != target.resolve():
        target.write_text(source.read_text(encoding="utf-8"), encoding="utf-8")


def patch_tree(root: Path) -> None:
    install_desktop_css(root)
    app = root / "app.js"
    meteors = root / "meteors.js"
    index = root / "index.html"
    app.write_text(patch_app_js(app.read_text(encoding="utf-8")), encoding="utf-8")
    meteors.write_text(patch_meteors_js(meteors.read_text(encoding="utf-8")), encoding="utf-8")
    index.write_text(patch_index_html(index.read_text(encoding="utf-8")), encoding="utf-8")
    if "api.open-meteo.com" in meteors.read_text(encoding="utf-8"):
        raise SystemExit("Open-Meteo URL is still in meteors.js")


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: patch_web.py WEB_STATIC_DIR", file=sys.stderr)
        return 2
    patch_tree(Path(argv[1]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
