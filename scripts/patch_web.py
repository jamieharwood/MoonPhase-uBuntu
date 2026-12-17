#!/usr/bin/env python3
"""Strip tracking from a bundled Orbitly frontend.

The desktop app keeps the website's pages and client-side calculations.
Visit analytics and the Open-Meteo cloud request are removed here, and again
at runtime, so a saved location is never sent to a third party. The Devices
link stays hidden. Run by scripts/sync-web.sh after each update.
"""

from __future__ import annotations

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
    return "".join(lines)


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
