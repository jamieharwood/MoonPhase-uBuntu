"""Tests for the sky calendar (port of the Android app's SkyEventsTest)."""

import os
import sys
import unittest
from datetime import date, datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from moonphase import astro, skyevents  # noqa: E402


def fraction(d):
    return astro.MoonPhase.at(datetime(d.year, d.month, d.day, 12, tzinfo=timezone.utc)).phase_fraction


class SkyEvents(unittest.TestCase):
    def test_eclipses_fall_on_the_right_moon_phase(self):
        for e in skyevents.ECLIPSES:
            f = fraction(e.date)
            target = 0.0 if e.kind == skyevents.SOLAR_ECLIPSE else 0.5
            off = min(abs(f - target), abs(f - target - 1), abs(f - target + 1))
            self.assertLess(off, 0.04, f"{e.name} {e.date} phase {f}")

    def test_upcoming_is_sorted_and_mixes_kinds(self):
        today = date(2026, 8, 1)
        events = skyevents.upcoming(today, 6)
        self.assertEqual(len(events), 6)
        self.assertEqual(sorted(events, key=lambda e: e.date), events)
        self.assertTrue(all(e.date >= today for e in events))
        self.assertEqual(next(e for e in events if e.kind == skyevents.SOLAR_ECLIPSE).name, "Total solar eclipse")
        self.assertEqual(next(e for e in events if e.name == "Perseids").date, date(2026, 8, 12))

    def test_shower_rolls_to_next_year(self):
        geminids = next(e for e in skyevents.meteor_showers(date(2026, 12, 15)) if e.name == "Geminids")
        self.assertEqual(geminids.date, date(2027, 12, 14))

    def test_a_peak_today_is_still_upcoming(self):
        e = next(e for e in skyevents.meteor_showers(date(2026, 12, 14)) if e.name == "Geminids")
        self.assertEqual(e.days_from(date(2026, 12, 14)), 0)
        self.assertEqual(skyevents.days_text(0), "today")
        self.assertEqual(skyevents.days_text(1), "tomorrow")
        self.assertEqual(skyevents.days_text(12), "in 12 days")

    def test_shower_detail_rates_the_moonlight(self):
        for e in skyevents.meteor_showers(date(2026, 1, 1)):
            self.assertIn(f"~{e.zhr}/hr", e.detail)
            self.assertIn(f"Moon {e.moon_lit}% lit", e.detail)
        self.assertEqual(skyevents.sky_text(10), "dark skies")
        self.assertEqual(skyevents.sky_text(50), "some moonlight")
        self.assertEqual(skyevents.sky_text(90), "bright Moon")

    def test_eclipse_keys_and_icons(self):
        keys = {e.key for e in skyevents.ECLIPSES}
        self.assertTrue(keys <= {"solar_total", "solar_annular", "solar_partial",
                                 "lunar_total", "lunar_partial", "lunar_penumbral"}, keys)
        self.assertEqual(skyevents.ECLIPSES[0].icon, "🌑")

    def test_after_the_catalogue_only_showers_remain(self):
        events = skyevents.upcoming(date(2031, 1, 1), 20)
        self.assertEqual(len(events), len(skyevents.SHOWERS))
        self.assertTrue(all(e.kind == skyevents.METEOR_SHOWER for e in events))


if __name__ == "__main__":
    unittest.main()
