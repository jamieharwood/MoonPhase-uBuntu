"""Parity with the web dashboard: tides, television logic, feeds and the sky."""

import os
import sys
import unittest
from datetime import date, datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from moonphase import feeds, orbits, present, skyevents, skypos, tides, tvlogic  # noqa: E402

UTC = timezone.utc


class Tides(unittest.TestCase):
    def test_clock_labels_match_the_web_app(self):
        cases = {
            date(2026, 12, 24): "Spring 1.72",
            date(2026, 12, 17): "Neap 0.49",
            date(2026, 12, 31): "Neap 0.51",
            date(2026, 12, 20): "Tide 1.05",
        }
        for day, label in cases.items():
            when = datetime(day.year, day.month, day.day, 12, tzinfo=UTC)
            self.assertEqual(tides.tide_label(when), label)

    def test_badges_follow_the_dashboard_bands(self):
        self.assertEqual(tides.moon_badges("Full Moon", 360000), ["supermoon", "perigee"])
        self.assertEqual(tides.moon_badges("Waxing Gibbous", 360000), ["perigee"])
        self.assertEqual(tides.moon_badges("Full Moon", 410000), ["apogee"])
        self.assertEqual(tides.moon_badges("Full Moon", 390000), [])

    def test_report_marks_the_current_sample(self):
        when = datetime(2026, 12, 17, 12, tzinfo=UTC)
        report = tides.report(when)
        self.assertEqual(len(report.samples), 121)
        self.assertGreaterEqual(report.now_index, 0)
        self.assertLess(report.now_index, 121)
        self.assertIn(report.current.regime, ("spring", "neap", "moderate"))


class Television(unittest.TestCase):
    def test_ordinary_visits_stay_off(self):
        self.assertFalse(tvlogic.tv_wanted("", "Mozilla/5.0", None))
        self.assertFalse(tvlogic.tv_wanted("?tv=10", "", ""))
        self.assertFalse(tvlogic.tv_wanted("", "orbitlytv", None))

    def test_tv_flag_user_agent_and_session(self):
        self.assertTrue(tvlogic.tv_wanted("?tv=1", "", None))
        self.assertTrue(tvlogic.tv_wanted("?lang=en&tv=1", "", None))
        self.assertTrue(tvlogic.tv_wanted("", "Mozilla/5.0 OrbitlyTV/1.0", None))
        self.assertTrue(tvlogic.tv_wanted("", "Mozilla/5.0", "1"))

    def test_rotates_every_15_seconds_and_wraps(self):
        self.assertEqual(len(tvlogic.card_order()), 17)
        self.assertEqual(tvlogic.upcoming(17, 0, 4), [1, 2, 3, 4])
        self.assertEqual(tvlogic.upcoming(17, 15, 4), [16, 0, 1, 2])
        state = tvlogic.create(17, 0)
        self.assertEqual(tvlogic.apply(state, "tick", 14999)["index"], 0)
        state = tvlogic.apply(state, "tick", 15000)
        self.assertEqual(state["index"], 1)
        self.assertEqual(state["rotateAt"], 30000)

    def test_arrows_hold_and_pause(self):
        state = tvlogic.handle(tvlogic.create(17, 1000), 39, 1000)
        self.assertEqual(state["index"], 1)
        self.assertEqual(state["holdUntil"], 61000)
        state = tvlogic.handle(tvlogic.create(17, 0), 37, 0)
        self.assertEqual(state["index"], 16)
        state = tvlogic.handle(tvlogic.create(5, 0), 179, 0)
        self.assertTrue(state["paused"])
        self.assertEqual(tvlogic.apply(state, "tick", 100000)["index"], 0)

    def test_exit_asks_before_leaving(self):
        state = tvlogic.handle(tvlogic.create(4, 0), 27, 0)
        self.assertTrue(state["prompt"])
        self.assertEqual(state["focus"], "stay")
        self.assertFalse(state["exit"])
        state = tvlogic.handle(state, 39, 0)
        state = tvlogic.handle(state, 13, 0)
        self.assertTrue(state["exit"])


class Feeds(unittest.TestCase):
    def test_aurora_chance_uses_the_saved_place_locally(self):
        points = [[0, 52, 10], [2, 52, 40], [2, 50, 5]]
        self.assertEqual(feeds.chance_at(points, 51.5, 1.2), 40)
        self.assertEqual(feeds.chance_at(points, 10, 1), 0)
        self.assertIsNone(feeds.chance_at(None, 51, 0))

    def test_launches_still_ahead_are_kept(self):
        now = datetime(2026, 12, 17, 12, tzinfo=UTC)
        body = {"data": {"launches": [
            {"name": "past", "net": "2026-12-16T20:39:00Z"},
            {"name": "next", "net": "2026-12-18T00:36:00Z"},
        ], "nextCrewed": {"name": "crew", "net": "2026-12-20T00:00:00Z"}}}
        names = [item["name"] for item in feeds.future_launches(body, now)]
        self.assertEqual(names, ["next"])
        self.assertEqual(feeds.next_crewed(body, now)["name"], "crew")

    def test_compact_card_leaves_off_the_server_moonset(self):
        lines = present.micro_lines({
            "card": "tonight", "ready": True,
            "data": {"phase": "First Quarter", "illumination": 50, "moonset": "2026-12-18T00:54:35Z",
                     "daysUntilFullMoon": 7},
        })
        self.assertTrue(any("50" in line for line in lines))
        self.assertFalse(any("00:54" in line for line in lines))
        self.assertFalse(any("moonset" in line.lower() for line in lines))


class Sky(unittest.TestCase):
    def test_meteor_clock_matches_the_awtrix_text(self):
        self.assertEqual(skyevents.meteor_clock(date(2026, 12, 13)), "Geminids 1d")
        self.assertEqual(skyevents.meteor_clock(date(2026, 12, 14)), "Geminids peak")
        self.assertEqual(skyevents.meteor_clock(date(2026, 12, 20)), "Ursids 2d")
        self.assertEqual(skyevents.meteor_clock(date(2026, 12, 24)), "Quadrantids 10d")

    def test_visual_radius_matches_the_web_anchors(self):
        self.assertAlmostEqual(orbits.visual_radius(420), 1.56)
        self.assertAlmostEqual(orbits.visual_radius(550), 1.96)
        self.assertGreater(orbits.visual_radius(630), orbits.visual_radius(420))

    def test_summer_sun_is_higher_than_winter_at_greenwich(self):
        summer = skypos.sun_altitude_deg(datetime(2026, 6, 21, 12, tzinfo=UTC), 51.5, 0)
        winter = skypos.sun_altitude_deg(datetime(2026, 12, 21, 12, tzinfo=UTC), 51.5, 0)
        self.assertGreater(summer, 50)
        self.assertLess(winter, 20)
        self.assertGreater(summer, winter)
        alts = skypos.planet_altitudes(datetime(2026, 6, 21, 12, tzinfo=UTC), 51.5, 0, more=True)
        self.assertEqual(len(alts), 7)
        for _name, alt in alts:
            self.assertGreaterEqual(alt, -90)
            self.assertLessEqual(alt, 90)


if __name__ == "__main__":
    unittest.main()
