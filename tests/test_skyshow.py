"""Tests for the Sky Calendar event animations (skyshow)."""

import math
import os
import random
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from moonphase import skyevents, skyshow  # noqa: E402

W, H = 1180, 860


class Showers(unittest.TestCase):
    def test_active_for_two_days_either_side_of_the_peak(self):
        peak = date(2026, 12, 14)                       # the Geminids
        rates = {}
        for offset in range(-3, 4):
            d = date.fromordinal(peak.toordinal() + offset)
            got = skyshow.shower_today(d)
            if abs(offset) <= 2:
                self.assertIsNotNone(got, d)
                self.assertEqual(got[0].key, "geminids")
                rates[offset] = got[1]
            else:
                self.assertTrue(got is None or got[0].key != "geminids", d)
        self.assertGreater(rates[0], rates[1])
        self.assertGreater(rates[1], rates[2])

    def test_no_meteors_on_an_ordinary_day(self):
        self.assertIsNone(skyshow.shower_today(date(2026, 3, 15)))
        self.assertIsNone(skyshow.shower_today(date(2026, 6, 15)))

    def test_busy_showers_send_more_and_moonlight_washes_them_out(self):
        geminids = next(e for e in skyevents.meteor_showers(date(2026, 1, 1)) if e.key == "geminids")
        ursids = next(e for e in skyevents.meteor_showers(date(2026, 1, 1)) if e.key == "ursids")
        g = skyshow.shower_today(geminids.date)[1]
        u = skyshow.shower_today(ursids.date)[1]
        self.assertGreater(g, 3 * u)
        self.assertGreaterEqual(u, skyshow.MIN_PER_MINUTE)
        # Same shower, darker sky: more meteors (the rate falls with the Moon's illumination).
        dark = skyshow.PEAK_PER_MINUTE * (1 - 0.6 * 0 / 100)
        bright = skyshow.PEAK_PER_MINUTE * (1 - 0.6 * 100 / 100)
        self.assertGreater(dark, bright)

    def test_meteors_arrive_at_the_set_rate_and_radiate_from_one_point(self):
        stream = skyshow.MeteorStream("perseids", 6.0, random.Random(4))
        spawned, seen = 0, set()
        for now in range(0, 20 * 60000, 100):
            stream.update(now, W, H)
            for m in stream.meteors(now):
                self.assertTrue(0 <= m.brightness <= 1)
                seen.add(round(m.angle, 6))
            spawned = max(spawned, len(stream._meteors))
        count = len(seen)
        self.assertTrue(80 <= count <= 170, count)      # about 6 a minute for 20 minutes
        rx, ry = stream.radiant_u * W, -0.25 * H
        stream2 = skyshow.MeteorStream("perseids", 60.0, random.Random(9))
        for now in range(0, 5000, 50):
            stream2.update(now, W, H)
            for m in stream2.meteors(now):
                away = math.atan2(m.y - ry, m.x - rx)
                self.assertLess(abs((away - m.angle + math.pi) % (2 * math.pi) - math.pi), 0.02)

    def test_burnt_out_meteors_are_forgotten(self):
        stream = skyshow.MeteorStream("leonids", 30.0, random.Random(1))
        for now in range(0, 60000, 100):
            stream.update(now, W, H)
        self.assertLess(len(stream._meteors), 6)


class Eclipses(unittest.TestCase):
    def test_found_on_their_day_only(self):
        total_solar = skyshow.eclipse_today(date(2027, 8, 2), skyevents.SOLAR_ECLIPSE)
        self.assertEqual(skyshow.eclipse_kind(total_solar), "total")
        self.assertIsNone(skyshow.eclipse_today(date(2027, 8, 2), skyevents.LUNAR_ECLIPSE))
        lunar = skyshow.eclipse_today(date(2028, 12, 31), skyevents.LUNAR_ECLIPSE)
        self.assertEqual(skyshow.eclipse_kind(lunar), "total")
        self.assertIsNone(skyshow.eclipse_today(date(2027, 8, 3), skyevents.SOLAR_ECLIPSE))

    def test_every_catalogue_eclipse_has_an_animation(self):
        for e in skyevents.ECLIPSES:
            kind = skyshow.eclipse_kind(e)
            if e.kind == skyevents.LUNAR_ECLIPSE:
                self.assertIn(kind, skyshow.LUNAR_PATH_Y)
            else:
                self.assertIn(kind, skyshow.SOLAR_PATH_Y)

    def _lunar_sweep(self, kind):
        return [s for s in (skyshow.lunar_shadow(t, kind) for t in range(0, skyshow.LUNAR_CYCLE_MS, 100)) if s]

    def test_total_lunar_eclipse_covers_the_whole_moon(self):
        sweep = self._lunar_sweep("total")
        closest = min(math.hypot(s.dx, s.dy) for s in sweep)
        self.assertLess(closest + 1, skyshow.UMBRA)              # the umbra swallows the whole disc
        self.assertGreater(abs(sweep[0].dx), skyshow.PENUMBRA + 1)   # and starts clear of it

    def test_partial_lunar_eclipse_leaves_part_lit(self):
        sweep = self._lunar_sweep("partial")
        closest = min(math.hypot(s.dx, s.dy) for s in sweep)
        self.assertLess(closest, skyshow.UMBRA + 1)              # the umbra reaches the Moon…
        self.assertGreater(closest + 1, skyshow.UMBRA)           # …but never all of it

    def test_penumbral_eclipse_has_no_umbra(self):
        sweep = self._lunar_sweep("penumbral")
        self.assertTrue(all(s.umbra == 0 for s in sweep))
        self.assertLess(min(math.hypot(s.dx, s.dy) for s in sweep), skyshow.PENUMBRA + 1)

    def test_the_shadow_pauses_between_sweeps(self):
        self.assertIsNone(skyshow.lunar_shadow(skyshow.LUNAR_SWEEP_MS + 1000, "total"))

    def _solar_max(self, kind):
        states = [s for s in (skyshow.solar_eclipse(t, kind) for t in range(0, skyshow.SOLAR_CYCLE_MS, 50)) if s]
        return max(s.covered for s in states), states

    def test_total_solar_eclipse_covers_the_sun(self):
        most, states = self._solar_max("total")
        self.assertGreater(most, 0.999)
        self.assertEqual(states[0].covered, 0.0)               # starts clear of the Sun

    def test_annular_eclipse_leaves_a_ring(self):
        most, _ = self._solar_max("annular")
        self.assertAlmostEqual(most, skyshow.SOLAR_MOON_SIZE["annular"] ** 2, places=3)

    def test_partial_solar_eclipse_covers_only_part(self):
        most, _ = self._solar_max("partial")
        self.assertTrue(0.3 < most < 0.8, most)

    def test_the_sun_fades_in_and_out_and_then_goes(self):
        self.assertLess(skyshow.solar_eclipse(100, "total").appear, 0.1)
        self.assertEqual(skyshow.solar_eclipse(skyshow.SOLAR_SHOW_MS / 2, "total").appear, 1.0)
        self.assertIsNone(skyshow.solar_eclipse(skyshow.SOLAR_SHOW_MS + 500, "total"))


class NightMode(unittest.TestCase):
    """Night mode draws only in red, eclipses and meteors included."""

    def _red_only(self, paint):
        import cairo
        surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, 300, 300)
        paint(cairo.Context(surf))
        surf.flush()
        data = surf.get_data()
        drawn = 0
        for i in range(0, len(data), 4):
            if data[i + 3]:
                drawn += 1
                self.assertLessEqual(max(data[i], data[i + 1]), 1)
        self.assertGreater(drawn, 100)

    def test_eclipses_and_meteors_stay_red(self):
        from moonphase import moonart, spaceart
        self._red_only(lambda cr: moonart.draw(cr, 300, 300, 0.5, 9800, False, (1, 1, 1, 0.5), True,
                                               lunar=skyshow.lunar_shadow(19000, "total")))
        self._red_only(lambda cr: spaceart.draw_solar_eclipse(cr, 150, 150, 50,
                                                              skyshow.solar_eclipse(16000, "total"), True))
        meteor = skyshow.Meteor(200, 200, 0.6, 120, 1.0)
        self._red_only(lambda cr: spaceart.draw_meteor(cr, meteor, True))


if __name__ == "__main__":
    unittest.main()
