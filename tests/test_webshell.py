"""The WebKit shell's server, tracking block, notification bridge and Snap metadata."""

import json
import math
import os
import re
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from moonphase import shellbridge, snapcheck, webserver  # noqa: E402
from scripts.patch_web import patch_app_js, patch_footer, patch_index_html, patch_meteors_js  # noqa: E402


def _footer_anchor(page: str, css: str) -> str:
    match = re.search(rf"<a class='footer-badge {re.escape(css)}'[\s\S]*?</a>", page)
    if match is None:
        raise AssertionError(f"missing footer badge {css}")
    return match.group(0)


class Routes(unittest.TestCase):
    def test_public_reads_are_proxied(self):
        for path in (
            "/api/micro-cards",
            "/api/micro-cards/moon",
            "/api/space-weather",
            "/api/aurora/oval",
            "/api/solar-activity",
            "/api/launches",
            "/api/meteor-showers",
            "/api/asteroids",
            "/api/comets",
            "/api/satellites/elements",
            "/api/sky-events",
            "/api/tides",
            "/api/data",
            "/api/history",
            "/api/history/monthly",
            "/api/history/export",
            "/api/events",
        ):
            self.assertEqual(webserver.route("GET", path), "proxy", path)

    def test_tracking_and_devices_are_not_forwarded(self):
        for path in ("/api/hello", "/api/devices", "/api/devices/pair/start", "/api/admin/status", "/api/analytics"):
            self.assertEqual(webserver.route("POST", path), "block", path)
            self.assertEqual(webserver.route("GET", path), "block", path)

    def test_unknown_api_and_mutations_are_refused(self):
        self.assertEqual(webserver.route("GET", "/api/somewhere-else"), "block")
        self.assertEqual(webserver.route("POST", "/api/space-weather"), "deny")
        self.assertEqual(webserver.route("GET", "/index.html"), "static")


class Tracking(unittest.TestCase):
    def test_open_meteo_and_foreign_hosts_are_blocked(self):
        self.assertTrue(shellbridge.request_blocked(
            "https://api.open-meteo.com/v1/forecast?latitude=51.5&longitude=0.1"))
        self.assertTrue(shellbridge.request_blocked("https://getorbitly.app/api/hello"))
        self.assertTrue(shellbridge.request_blocked("/api/hello"))
        self.assertTrue(shellbridge.request_blocked("https://plausible.io/api/event"))
        self.assertFalse(shellbridge.request_blocked("/api/space-weather"))
        self.assertFalse(shellbridge.request_blocked("http://127.0.0.1:9/tv.html"))

    def test_user_script_carries_the_same_blocks_and_the_quit_bridge(self):
        script = shellbridge.user_script()
        for needle in ("open-meteo.com", "/api/hello", "OrbitlyTV.exit", "DesktopNotification", "postMessage"):
            self.assertIn(needle, script)
        self.assertIn(json.dumps("open-meteo.com"), script)
        self.assertIn("orbitly.location", script)
        self.assertTrue(shellbridge.request_blocked("https://cdn.jsdelivr.net/npm/chart.js"))


class Bridge(unittest.TestCase):
    def test_only_the_four_notification_kinds_pass(self):
        for tag in ("kp-storm", "full-moon-tonight", "full-moon-tomorrow", "meteor-geminids:2026-12-14", "pass-iss:123"):
            message = shellbridge.parse_bridge_message(json.dumps({
                "type": "notify", "title": "Orbitly", "body": "Look up", "tag": tag}))
            self.assertEqual(message["tag"], tag)
        self.assertIsNone(shellbridge.parse_bridge_message(json.dumps({
            "type": "notify", "title": "Other", "body": "no", "tag": "marketing"})))
        self.assertIsNone(shellbridge.parse_bridge_message("not json"))

    def test_quit_and_external_links(self):
        self.assertEqual(shellbridge.parse_bridge_message('{"type":"quit"}'), {"type": "quit"})
        opened = shellbridge.parse_bridge_message(json.dumps({
            "type": "open", "url": "https://getorbitly.app/"}))
        self.assertEqual(opened["url"], "https://getorbitly.app/")
        self.assertIsNone(shellbridge.parse_bridge_message(json.dumps({
            "type": "open", "url": "http://127.0.0.1:9/"})))
        self.assertIsNone(shellbridge.parse_bridge_message(json.dumps({
            "type": "open", "url": "file:///etc/passwd"})))
        self.assertTrue(shellbridge.external_url("mailto:feedback@greenlarma.com"))
        hacs = "https://github.com/jamieharwood/orbitly-ha-integration"  # pragma: allowlist secret
        snap = "https://snapcraft.io/orbitly"
        # Same path as the Snap badge: the page must not fetch it, and the bridge may open it.
        self.assertEqual(shellbridge.external_url(hacs), shellbridge.external_url(snap))
        self.assertEqual(shellbridge.request_blocked(hacs), shellbridge.request_blocked(snap))
        self.assertTrue(shellbridge.request_blocked(hacs))
        opened = shellbridge.parse_bridge_message(json.dumps({"type": "open", "url": hacs}))
        self.assertEqual(opened["url"], hacs)


class FrontendPatch(unittest.TestCase):
    def test_analytics_open_meteo_and_devices_are_stripped(self):
        app = "prelude\n" + (
            "  // ── Visit analytics ───────────────────────────────────────────────────────\n"
            "  (function reportVisit() {\n"
            "    fetch('/api/hello', { method: 'POST' }).catch(function () {});\n"
            "  })();\n"
            "after\n"
            "  if ('serviceWorker' in navigator) {\n"
            "    navigator.serviceWorker.register('/service-worker.js')\n"
            "      .then(function () { console.log('[SW] Registered.'); })\n"
            "      .catch(function (err) { console.warn('[SW] Registration failed:', err.message); });\n"
            "  }\n"
        )
        patched = patch_app_js(app)
        self.assertNotIn("/api/hello", patched)
        self.assertNotIn("serviceWorker.register", patched)

        meteors = (
            "  function loadCloud(gen, loc, shower, startMs, endMs) {\n"
            "    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + la;\n"
            "    fetch(url);\n"
            "  }\n"
            "\n  function render() {}\n"
        )
        patched_meteors = patch_meteors_js(meteors)
        self.assertNotIn("open-meteo.com", patched_meteors)
        self.assertIn("does not send coordinates", patched_meteors)

        page = '<a id="devices-link" href="/devices" hidden>Devices</a>\n<script>var SHOW_DEVICES_LINK = true;</script>\n'
        page += '<a href="https://github.com/sponsors/example">Sponsor</a>\n'
        html = patch_index_html(page)
        self.assertIn("SHOW_DEVICES_LINK = false", html)
        self.assertIn("hidden", html)
        self.assertIn("pragma: allowlist secret", html)
        footer = (
            "<div class=\"footer-aside\">\n"
            "<a href='https://ko-fi.com/example' class='footer-kofi'><img src='https://storage.ko-fi.com/cdn/kofi3.png'></a>\n"
            "<iframe src=\"https://github.com/sponsors/example/button\"></iframe>\n"
            "<a href=\"https://snapcraft.io/orbitly\" class=\"footer-snap\">"
            "<img src=\"https://snapcraft.io/en/dark/install.svg\"></a>\n"
            "</div>"
        )
        rewritten = patch_footer(footer)
        self.assertNotIn("storage.ko-fi.com", rewritten)
        self.assertNotIn("snapcraft.io/en/", rewritten)
        self.assertNotIn("<iframe", rewritten)
        self.assertIn("footer-badge footer-kofi", rewritten)
        self.assertIn("footer-badge footer-sponsor", rewritten)
        self.assertIn("https://github.com/sponsors/example'", rewritten)
        self.assertIn("footer-badge footer-snap", rewritten)
        self.assertLess(rewritten.index("footer-badge footer-snap"), rewritten.index("footer-badge footer-hacs"))
        self.assertIn("https://github.com/jamieharwood/orbitly-ha-integration", rewritten)  # pragma: allowlist secret
        self.assertIn("aria-label='Home Assistant (HACS)'", rewritten)
        self.assertIn("<span>Home Assistant</span>", rewritten)
        self.assertNotIn("<img", rewritten)
        self.assertEqual(patch_footer(rewritten), rewritten)


class _Upstream(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        body = json.dumps({"path": self.path, "agent": self.headers.get("User-Agent")}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):  # noqa: N802
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, fmt, *args):
        return


class Server(unittest.TestCase):
    def setUp(self):
        self.upstream = ThreadingHTTPServer(("127.0.0.1", 0), _Upstream)
        self.upstream_port = self.upstream.server_address[1]
        threading.Thread(target=self.upstream.serve_forever, daemon=True).start()
        import tempfile
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        (self.root / "index.html").write_text("<!doctype html><title>Orbitly</title>", encoding="utf-8")
        (self.root / "app.js").write_text("export const ready = true;\n", encoding="utf-8")
        self.server = webserver.OrbitlyServer(self.root, upstream=f"http://127.0.0.1:{self.upstream_port}")
        self.server.start()

    def tearDown(self):
        self.server.stop()
        self.upstream.shutdown()
        self._tmp.cleanup()

    def _get(self, path, method="GET"):
        request = Request(self.server.origin + path, method=method)
        try:
            with urlopen(request, timeout=5) as response:
                return response.status, response.read()
        except HTTPError as exc:
            return exc.code, exc.read()

    def test_pages_modules_and_the_proxy(self):
        status, body = self._get("/")
        self.assertEqual(status, 200)
        self.assertIn(b"Orbitly", body)
        status, script = self._get("/app.js")
        self.assertEqual(status, 200)
        self.assertIn(b"export const ready", script)
        status, payload = self._get("/api/space-weather?x=1")
        self.assertEqual(status, 200)
        data = json.loads(payload)
        self.assertEqual(data["path"], "/api/space-weather?x=1")
        self.assertTrue(data["agent"].startswith("Orbitly-Ubuntu/"))
        status, _ = self._get("/api/hello", method="POST")
        self.assertEqual(status, 204)
        status, _ = self._get("/api/devices")
        self.assertEqual(status, 204)
        status, _ = self._get("/../etc/passwd")
        self.assertIn(status, (403, 404))


class Bundle(unittest.TestCase):
    def test_chart_library_is_bundled_and_history_cannot_abort_the_page(self):
        root = Path(__file__).resolve().parents[1] / "web" / "static"
        html = (root / "index.html").read_text(encoding="utf-8")
        self.assertNotIn("jsdelivr.net", html)
        self.assertIn('src="vendor/chart.umd.min.js"', html)
        chart = root / "vendor" / "chart.umd.min.js"
        self.assertTrue(chart.is_file())
        self.assertIn("Chart.js", chart.read_text(encoding="utf-8")[:200])
        app = (root / "app.js").read_text(encoding="utf-8")
        self.assertIn("typeof Chart !== 'function'", app)

    def test_every_dashboard_api_is_proxied_or_blocked(self):
        import re
        root = Path(__file__).resolve().parents[1] / "web" / "static"
        paths = set()
        pattern = re.compile(r"""['"](/api/[A-Za-z0-9_./-]+)""")
        for file in root.rglob("*"):
            if file.suffix not in {".js", ".html"}:
                continue
            for match in pattern.findall(file.read_text(encoding="utf-8", errors="ignore")):
                paths.add(match.split("?")[0].rstrip("/"))
        self.assertGreater(len(paths), 8)
        for path in sorted(paths):
            self.assertIn(webserver.route("GET", path), ("proxy", "block"), path)


class BridgePayload(unittest.TestCase):
    def test_a_json_string_wrapped_by_webkit_still_parses(self):
        from moonphase.webshell import _page_payload
        inner = json.dumps({"type": "quit"})
        self.assertEqual(_page_payload(inner), {"type": "quit"})
        self.assertEqual(_page_payload(json.dumps(inner)), {"type": "quit"})


class Controls(unittest.TestCase):
    def test_window_buttons_follow_the_desktop_and_include_all_three(self):
        from moonphase.shellbridge import color_scheme_for, decoration_layout
        self.assertEqual(decoration_layout(":close"), ":minimize,maximize,close")
        self.assertEqual(decoration_layout("close:"), "minimize,maximize,close:")
        self.assertEqual(decoration_layout("icon:minimize,close"), "icon:minimize,maximize,close")
        self.assertEqual(decoration_layout(None), ":minimize,maximize,close")
        self.assertEqual(color_scheme_for("light"), "light")
        self.assertEqual(color_scheme_for("mission"), "light")
        self.assertEqual(color_scheme_for("daylight"), "light")
        self.assertEqual(color_scheme_for("neon"), "dark")
        self.assertEqual(color_scheme_for(None), "dark")

    def test_desktop_stylesheet_survives_and_styles_every_select(self):
        root = Path(__file__).resolve().parents[1]
        css = (root / "web" / "desktop.css").read_text(encoding="utf-8")
        self.assertIn("color-scheme: dark", css)
        self.assertIn("color-scheme: light", css)
        self.assertIn("appearance: none", css)
        self.assertIn("#071526", css)
        self.assertIn("#c8dff0", css)
        self.assertIn("select option", css)
        html = (root / "web" / "static" / "index.html").read_text(encoding="utf-8")
        self.assertIn('href="desktop.css"', html)
        self.assertTrue((root / "web" / "static" / "desktop.css").is_file())
        page = (root / "web" / "static" / "index.html").read_text(encoding="utf-8")
        self.assertNotIn("storage.ko-fi.com", page)
        self.assertNotIn("snapcraft.io/en/", page)
        self.assertNotIn("<iframe", page)
        self.assertIn("footer-badge footer-kofi", page)
        self.assertIn("footer-badge footer-sponsor", page)
        self.assertIn("footer-badge footer-snap", page)
        hacs = _footer_anchor(page, "footer-hacs")
        snap = _footer_anchor(page, "footer-snap")
        self.assertLess(page.index(snap), page.index(hacs))
        self.assertIn("https://github.com/jamieharwood/orbitly-ha-integration", hacs)  # pragma: allowlist secret
        self.assertIn("target='_blank'", hacs)
        self.assertIn("rel='noopener'", hacs)
        self.assertIn("aria-label='Home Assistant (HACS)'", hacs)
        self.assertIn("<span>Home Assistant</span>", hacs)
        self.assertIn("<svg", hacs)
        self.assertNotIn("<img", hacs)
        self.assertNotIn("http", hacs.split("href='", 1)[1].split("'", 1)[1])
        self.assertIn(".footer-hacs svg", css)
        self.assertIn('html[data-night="on"] .footer-hacs svg', css)
        self.assertIn("color: #0b6a94", css)
        self.assertIn("color: #e4e4e4", css)
        wide = css.index("@media (max-width: 1240px)")
        narrow = css.index("@media (max-width: 540px)")
        stack = css[wide:narrow]
        self.assertIn("flex-direction: row", stack)
        self.assertIn("flex-wrap: nowrap", stack)
        phone = css[narrow:css.index("header {", narrow)]
        self.assertIn("flex-direction: column", phone)


class WindowSize(unittest.TestCase):
    def test_the_window_stays_within_the_monitor(self):
        from moonphase.webshell import fit_size
        self.assertEqual(fit_size(1920, 1080), (1280, 860))
        self.assertEqual(fit_size(800, 600), (752, 536))
        width, height = fit_size(3504, 2776)
        self.assertEqual((width, height), (1280, 860))


class SnapMetadata(unittest.TestCase):
    def test_snapcraft_and_the_store_listing_agree(self):
        snap = snapcheck.repo_snapcraft()
        listing = snapcheck.repo_listing()
        errors = snapcheck.validate_snapcraft(snap)
        import yaml
        description = yaml.safe_load(snap)["description"]
        errors.extend(snapcheck.validate_listing(listing, description))
        self.assertEqual(errors, [])


def _css_filter_matrix(name, arg):
    """The colour matrix of one CSS filter function (Filter Effects spec)."""
    if name == "grayscale":
        return _css_filter_matrix("saturate", 1 - arg)
    if name == "brightness":
        return [[arg, 0, 0], [0, arg, 0], [0, 0, arg]]
    if name == "sepia":
        return [[0.393 + 0.607 * (1 - arg), 0.769 - 0.769 * (1 - arg), 0.189 - 0.189 * (1 - arg)],
                [0.349 - 0.349 * (1 - arg), 0.686 + 0.314 * (1 - arg), 0.168 - 0.168 * (1 - arg)],
                [0.272 - 0.272 * (1 - arg), 0.534 - 0.534 * (1 - arg), 0.131 + 0.869 * (1 - arg)]]
    if name == "saturate":
        s = arg
        return [[0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
                [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
                [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]]
    if name == "hue-rotate":
        c, s = math.cos(math.radians(arg)), math.sin(math.radians(arg))
        return [[0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928],
                [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283],
                [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]]
    raise AssertionError(f"unexpected filter function {name}")


def _night_chain(css, layer):
    block = re.search(r'html\[data-night="on"\] \.night-filter-' + layer + r" \{(.*?)\}", css, re.S).group(1)
    value = re.search(r"(?<!-)backdrop-filter:\s*([^;]+);", block).group(1)
    self_check = re.search(r"-webkit-backdrop-filter:\s*([^;]+);", block).group(1)
    assert value == self_check, layer
    return [(name, float(arg)) for name, arg in re.findall(r"([a-z-]+)\(([-0-9.]+)(?:deg)?\)", value)]


class DesktopNightModeTest(unittest.TestCase):
    """WebKitGTK does not composite mix-blend-mode, so desktop.css makes night mode red with
    one backdrop filter. WebKit rounds to 8 bits after each function; this replays that."""

    def setUp(self):
        root = Path(__file__).resolve().parents[1]
        self.css = (root / "web" / "desktop.css").read_text(encoding="utf-8")
        self.assertEqual(self.css, (root / "web" / "static" / "desktop.css").read_text(encoding="utf-8"))
        self.chain = _night_chain(self.css, "grey")

    def test_the_blended_red_layer_is_hidden(self):
        block = re.search(r'\.night-filter-red \{(.*?)\}', self.css, re.S).group(1)
        self.assertIn("display: none", block)

    def test_every_grey_becomes_pure_red_of_the_same_brightness(self):
        for level in range(256):
            v = [level / 255] * 3
            for name, arg in self.chain:
                m = _css_filter_matrix(name, arg)
                v = [round(min(1, max(0, sum(m[i][j] * v[j] for j in range(3)))) * 255) / 255 for i in range(3)]
            r, g, b = (round(x * 255) for x in v)
            self.assertLessEqual(g, 1, level)
            self.assertLessEqual(b, 1, level)
            self.assertLessEqual(abs(r - 0.85 * level), 12, level)


class TitleBarLike110Test(unittest.TestCase):
    """The title bar does the page header's job, as the 1.10 window's header did."""

    def test_page_state_is_parsed_and_cleaned(self):
        state = shellbridge.parse_chrome({
            "theme": "dark", "night": True, "lang": "de-DE", "updated": "2026-12-17T05:58:32",
            "dashboard": True, "menu": "yes", "compact": True, "tour": False,
            "compactLabel": "  Full\ncards ", "tourLabel": "",
        })
        self.assertEqual(state["theme"], "classic")
        self.assertTrue(state["night"])
        self.assertEqual(state["lang"], "de")
        self.assertEqual(state["updated"].isoformat(), "2026-12-17T05:58:32+00:00")
        self.assertFalse(state["menu"])            # only a real true counts
        self.assertTrue(state["compact"])
        self.assertEqual(state["compact_label"], "Full cards")
        self.assertEqual(state["tour_label"], "Tour")
        odd = shellbridge.parse_chrome({"theme": "nasa", "lang": "xx", "updated": "soon"})
        self.assertEqual((odd["theme"], odd["lang"], odd["updated"]), ("classic", "en", None))
        self.assertEqual(shellbridge.parse_chrome({"updated": "2026-12-17T05:58"})["updated"].minute, 58)

    def test_bar_takes_each_themes_header_colours_and_rule(self):
        from moonphase import themes
        for theme in themes.THEMES:
            css = shellbridge.chrome_css(theme.key)
            self.assertIn(f"background-color: {theme.header_bg}", css)
            self.assertIn(f"border-bottom: {theme.rule}", css)
            self.assertIn(f"color: {theme.header_fg}", css)
        night = shellbridge.chrome_css("neon", night=True)
        self.assertIn(themes.NIGHT.header_fg, night)
        self.assertNotIn("#ff2e97", night)

    def test_page_reports_state_and_only_the_header_buttons_can_be_pressed(self):
        script = shellbridge.user_script()
        self.assertIn("type: 'chrome'", script)
        self.assertIn("window.__orbitlyShell", script)
        self.assertIn(json.dumps(list(shellbridge.SHELL_BUTTONS)), script)
        for attribute in ("data-theme", "data-night", "lang", "aria-pressed"):
            self.assertIn(attribute, script)

    def test_page_header_is_folded_but_its_menu_still_opens(self):
        root = Path(__file__).resolve().parents[1]
        css = (root / "web" / "desktop.css").read_text(encoding="utf-8")
        hidden = re.search(r"header \.header-left,(.*?)\{\s*display: none;", css, re.S)
        self.assertIsNotNone(hidden)
        for element in ("#compact-btn", "#tour-btn", "#menu-btn"):
            self.assertIn(element, hidden.group(1))
        self.assertRegex(css, r"header \.menu-dropdown \{[^}]*position: fixed")
        html = (root / "web" / "static" / "index.html").read_text(encoding="utf-8")
        for element in SHELL_IDS:
            self.assertIn(f'id="{element}"', html)


SHELL_IDS = ("menu-btn", "compact-btn", "tour-btn", "menu-dropdown", "last-updated")


if __name__ == "__main__":
    unittest.main()
