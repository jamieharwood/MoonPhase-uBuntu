"""Tests for the animated moon port (moonart) and the theme halo colours."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import cairo  # noqa: E402

from moonphase import flight, moonart, themes  # noqa: E402

W, H = 240, 200


def render(phase, now, light=False, night=False):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)
    cr = cairo.Context(surf)
    moonart.draw(cr, W, H, phase, now, light, themes.moon_glow("classic", True), night)
    surf.flush()
    return surf


def pixel(surf, x, y):
    data = surf.get_data()
    i = y * surf.get_stride() + x * 4
    b, g, r, a = data[i], data[i + 1], data[i + 2], data[i + 3]
    return r, g, b, a


def brightness(surf, x, y):
    r, g, b, _ = pixel(surf, x, y)
    return r + g + b


class Prng(unittest.TestCase):
    def test_matches_web_dashboard(self):
        # First values of mulberry32(0x5eed) in the web dashboard's app.js
        rand = moonart.mulberry32(0x5EED)
        expected = [0.7100320369936526, 0.286336648510769, 0.9519026265479624,
                    0.10175976227037609, 0.3784139291383326]
        for want in expected:
            self.assertAlmostEqual(rand(), want, places=15)

    def test_feature_counts(self):
        self.assertEqual((len(moonart.CRATERS), len(moonart.MARIA), len(moonart.STARS)), (36, 5, 42))


class Frames(unittest.TestCase):
    def test_renders_every_phase_and_loop_position(self):
        for phase in (0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9):
            for now in range(0, moonart.LANDING_LOOP_MS, 700):
                render(phase, now)

    def test_animation_changes_between_frames(self):
        self.assertNotEqual(bytes(render(0.3, 1000).get_data()), bytes(render(0.3, 1500).get_data()))

    def test_first_quarter_lights_right_half(self):
        surf = render(0.25, moonart.STILL_FRAME_MS)
        r = min(W, H) * 0.36
        y = H // 2 - int(r * 0.4)       # above the moon base
        left, right = int(W / 2 - r * 0.6), int(W / 2 + r * 0.6)
        self.assertGreater(brightness(surf, right, y), brightness(surf, left, y) + 150)

    def test_last_quarter_lights_left_half(self):
        surf = render(0.75, moonart.STILL_FRAME_MS)
        r = min(W, H) * 0.36
        y = H // 2 - int(r * 0.4)
        left, right = int(W / 2 - r * 0.6), int(W / 2 + r * 0.6)
        self.assertGreater(brightness(surf, left, y), brightness(surf, right, y) + 150)

    def test_rocket_is_on_the_pad_in_the_still_frame(self):
        _x, _y, _angle, thrust = moonart.landing_pose(
            moonart.STILL_FRAME_MS / moonart.LANDING_LOOP_MS, 100, 200, 20, 150, 30)
        self.assertEqual(thrust, 0)


class NightMode(unittest.TestCase):
    def test_frames_have_no_green_or_blue_light(self):
        # Every phase, with the rocket firing (plume, dust) and landed.
        for phase in (0.1, 0.5, 0.8):
            for now in (1200, 4300, 7000, moonart.STILL_FRAME_MS, 12800):
                data = render(phase, now, night=True).get_data()
                self.assertFalse(any(data[i] or data[i + 1] for i in range(0, len(data), 4)),
                                 f"green or blue light at phase {phase}, t {now}")

    def test_night_frame_is_still_drawn(self):
        surf = render(0.5, moonart.STILL_FRAME_MS, night=True)
        self.assertGreater(pixel(surf, W // 2, H // 2 - 20)[0], 100)  # the lit disc, in red

    def test_night_does_not_leak_into_later_frames(self):
        render(0.5, 1000, night=True)
        surf = render(0.5, moonart.STILL_FRAME_MS)
        r, g, b, _ = pixel(surf, W // 2, H // 2 - 20)
        self.assertGreater(g, 100)

    def test_css_variables_for_newer_libadwaita(self):
        # libadwaita 1.6+ (the snap's runtime) reads CSS variables, 1.5 named colours.
        for theme in themes.THEMES + [themes.NIGHT]:
            old, new = themes.css(theme), themes.css(theme, variables=True)
            self.assertNotIn(":root", old)
            for name, value in themes.named_colours(theme).items():
                self.assertIn(f"@define-color {name} {value};", old)
                self.assertIn(f"@define-color {name} {value};", new)
                self.assertIn(f"--{name.replace('_', '-')}: {value};", new)
        night = themes.css(themes.NIGHT, variables=True)
        for var in ("--window-fg-color: #e04040;", "--window-bg-color: #000000;", "--accent-fg-color: #200000;",
                    "--card-fg-color: #e04040;", "--view-fg-color: #e04040;"):
            self.assertIn(var, night)

    def test_palette(self):
        css = themes.css(themes.NIGHT)
        self.assertIn("@define-color accent_fg_color #200000;", css)
        self.assertIn("switch > slider", css)
        self.assertNotIn("switch > slider", themes.css(themes.get("classic")))
        self.assertNotIn("night", dict(themes.CHOICES))  # a mode, not a menu theme
        for colour in (themes.NIGHT.bg, themes.NIGHT.card, themes.NIGHT.fg, themes.NIGHT.accent):
            r, g, b = themes.rgb(colour)
            self.assertGreaterEqual(r, max(g, b) * 2)


class RocketTours(unittest.TestCase):
    def frame(self, **kw):
        surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)
        moonart.draw(cairo.Context(surf), W, H, 0.3, 5000, False, themes.moon_glow("classic", True), **kw)
        surf.flush()
        return bytes(surf.get_data())

    def test_rocket_away_leaves_the_pad_empty(self):
        # Mid-descent, the rocket is in the frame; away on a tour, it isn't.
        home = self.frame(loop_now=4300)
        away = self.frame(loop_now=4300, rocket_away=True)
        self.assertNotEqual(home, away)
        self.assertEqual(away, self.frame(loop_now=9800, rocket_away=True))  # loop time no longer matters

    def test_loop_clock_is_separate(self):
        self.assertEqual(self.frame(), self.frame(loop_now=5000))
        self.assertNotEqual(self.frame(loop_now=5000), self.frame(loop_now=4000))

    def test_launch_point_is_where_the_loop_starts_and_ends(self):
        for now in (0, 3333, 9000):
            fx, fy = moonart.launch_point(W, H, now)
            for t in (0.0, 1.0):
                x, y, angle, thrust = moonart.landing_pose(t, 100, fx, fy, 150, moonart.ship_height(W, H))
                self.assertEqual((x, y), (fx, fy))
                self.assertEqual((angle, thrust), (flight.LOOP_ANGLE, flight.LOOP_THRUST))

    def test_lone_rocket_in_night_mode_is_red(self):
        surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, 80, 120)
        moonart.draw_rocket(cairo.Context(surf), 40, 40, 34, 0.0, 1.0, 1234, night=True)
        surf.flush()
        data = surf.get_data()
        self.assertTrue(any(data[i + 2] for i in range(0, len(data), 4)))      # something drawn
        self.assertFalse(any(data[i] or data[i + 1] for i in range(0, len(data), 4)))


class CatchTower(unittest.TestCase):
    def render(self, part, arms, night=False):
        surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, 220, 200)
        tower = flight.tower_for(220, 200, 33)
        moonart.draw_tower(cairo.Context(surf), tower.mast_x, tower.base_y, 33, arms, 1000, night, part)
        surf.flush()
        return bytes(surf.get_data())

    def test_parts_and_arms(self):
        self.assertTrue(any(self.render("back", 0)))
        self.assertTrue(any(self.render("front", 0)))
        self.assertNotEqual(self.render("front", 0), self.render("front", 1))   # arms move
        self.assertEqual(self.render("back", 0), self.render("back", 1))        # the mast doesn't

    def test_night_mode_is_red(self):
        for part in ("back", "front"):
            data = self.render(part, 0.5, night=True)
            self.assertTrue(any(data[i + 2] for i in range(0, len(data), 4)))
            self.assertFalse(any(data[i] or data[i + 1] for i in range(0, len(data), 4)), part)


class Mars(unittest.TestCase):
    def render(self, appear=1.0, spin=0.0, night=False):
        surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, 200, 200)
        moonart.draw_mars(cairo.Context(surf), 100, 100, 60, appear, spin, night)
        surf.flush()
        return surf

    def test_rust_coloured(self):
        r, g, b, a = pixel(self.render(), 90, 95)
        self.assertEqual(a, 255)
        self.assertGreater(r, g + 40)
        self.assertGreater(g, b)

    def test_turns_and_fades(self):
        self.assertNotEqual(bytes(self.render(spin=0).get_data()), bytes(self.render(spin=1.2).get_data()))
        self.assertFalse(any(self.render(appear=0).get_data()))
        self.assertLess(pixel(self.render(appear=0.4), 100, 100)[3], pixel(self.render(), 100, 100)[3])

    def test_night_mode_is_red(self):
        data = self.render(night=True).get_data()
        self.assertTrue(any(data[i + 2] for i in range(0, len(data), 4)))
        self.assertFalse(any(data[i] or data[i + 1] for i in range(0, len(data), 4)))


class Glow(unittest.TestCase):
    def test_theme_glow(self):
        self.assertEqual(themes.moon_glow("neon", True), (1.0, 46 / 255, 151 / 255, 0.35))

    def test_themes_without_glow_use_fallback(self):
        self.assertEqual(themes.moon_glow("light", False), (90 / 255, 110 / 255, 140 / 255, 0.28))
        self.assertEqual(themes.moon_glow("monochrome", True), (240 / 255, 230 / 255, 140 / 255, 0.4))

    def test_system_follows_dark_style(self):
        self.assertEqual(themes.moon_glow(themes.SYSTEM, True), themes.moon_glow("classic", True))
        self.assertEqual(themes.moon_glow(themes.SYSTEM, False)[3], 0.28)


if __name__ == "__main__":
    unittest.main()
