"""Tests for the animated moon port (moonart) and the theme halo colours."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import cairo  # noqa: E402

from moonphase import moonart, themes  # noqa: E402

W, H = 240, 200


def render(phase, now, light=False):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)
    cr = cairo.Context(surf)
    moonart.draw(cr, W, H, phase, now, light, themes.moon_glow("classic", True))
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
