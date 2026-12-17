"""Overhead passes and the meteor/pass notification decisions.

The ISS numbers are the web dashboard's ``passes.test.mjs`` result for the same
element set and the same place (Whitstable), produced there with satellite.js.
"""

import json
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from moonphase import alerts, passes  # noqa: E402

UTC = timezone.utc
WHITSTABLE = (51.3607, 1.0257)
SUN = (149597870.7, 0.0, 0.0)
HERE = os.path.dirname(__file__)


def _omm():
    with open(os.path.join(HERE, "omm-iss.json"), encoding="utf-8") as fh:
        return json.load(fh)[0]


class CompassAndSky(unittest.TestCase):
    def test_sixteen_headings_wrap_at_north(self):
        self.assertEqual(passes.compass_key(0), "passes_compass_n")
        self.assertEqual(passes.compass_key(11.24), "passes_compass_n")
        self.assertEqual(passes.compass_key(11.25), "passes_compass_nne")
        self.assertEqual(passes.compass_key(22.5), "passes_compass_nne")
        self.assertEqual(passes.compass_key(90), "passes_compass_e")
        self.assertEqual(passes.compass_key(180), "passes_compass_s")
        self.assertEqual(passes.compass_key(270), "passes_compass_w")
        self.assertEqual(passes.compass_key(359), "passes_compass_n")
        self.assertEqual(passes.compass_key(-22.5), "passes_compass_nnw")
        self.assertEqual(passes.compass_key(720), "passes_compass_n")
        self.assertEqual(len(passes.COMPASS_KEYS), 16)

    def test_tracks_stop_at_the_antimeridian(self):
        east = passes.split_antimeridian([{"lon": 170, "lat": 10}, {"lon": -170, "lat": 12}])
        self.assertEqual(len(east), 2)
        self.assertEqual(east[0][-1]["lon"], 180)
        self.assertEqual(east[1][0]["lon"], -180)
        self.assertAlmostEqual(east[0][-1]["lat"], 11, delta=0.01)
        west = passes.split_antimeridian([{"lon": -170, "lat": 0}, {"lon": 170, "lat": 4}])
        self.assertEqual(west[0][-1]["lon"], -180)
        self.assertEqual(west[1][0]["lon"], 180)
        quiet = passes.split_antimeridian([
            {"lon": 1, "lat": 51}, {"lon": 2, "lat": 52}, {"lon": -10, "lat": 40}])
        self.assertEqual(len(quiet), 1)
        self.assertEqual(passes.split_antimeridian([]), [])
        self.assertEqual(passes.project(-180, 90), (0, 0))
        self.assertEqual(passes.project(180, -90), (360, 180))
        self.assertEqual(passes.project(0, 0), (180, 90))

    def test_earth_shadow(self):
        self.assertTrue(passes.sunlit((7000, 0, 0), SUN))
        self.assertTrue(passes.in_earth_shadow((-7000, 0, 0), SUN))
        self.assertFalse(passes.sunlit((-8000, 500, 0), SUN))
        self.assertTrue(passes.sunlit((-1000, 12000, 0), SUN))
        self.assertFalse(passes.sunlit(None, SUN))

    def test_next_arc_is_the_pass_still_ahead(self):
        t0 = datetime(2026, 1, 1, tzinfo=UTC)
        samples = [
            {"t": t0, "el": -2, "az": 10},
            {"t": t0 + timedelta(seconds=1), "el": 5, "az": 20},
            {"t": t0 + timedelta(seconds=2), "el": 40, "az": 90},
            {"t": t0 + timedelta(seconds=3), "el": -1, "az": 180},
            {"t": t0 + timedelta(seconds=4), "el": 12, "az": 200},
            {"t": t0 + timedelta(seconds=5), "el": -4, "az": 220},
        ]
        now = passes.next_arc(samples, t0 + timedelta(seconds=1.5))
        self.assertEqual(now["start"], samples[1]["t"])
        self.assertEqual(now["end"], samples[2]["t"])
        self.assertEqual(now["maxEl"], 40)
        self.assertTrue(all(el >= 0 for _az, el in now["points"]))
        later = passes.next_arc(samples, t0 + timedelta(seconds=3.5))
        self.assertEqual(later["start"], samples[4]["t"])
        self.assertIsNone(passes.next_arc(samples, t0 + timedelta(seconds=6)))
        self.assertIsNone(passes.next_arc([], t0))


class IssPass(unittest.TestCase):
    def test_position_an_hour_after_the_epoch(self):
        # satellite.js: -38.8942°, -179.5002°, 431.54 km
        omm = _omm()
        sat = passes.satrec_from_entry({"craft": "iss", "source": "celestrak", "omm": omm})
        when = datetime.fromisoformat(omm["EPOCH"]).replace(tzinfo=UTC) + timedelta(hours=1)
        where = passes.geodetic(sat, when)
        self.assertAlmostEqual(where["lat"], -38.8942, delta=0.01)
        self.assertAlmostEqual(where["lon"], -179.5002, delta=0.01)
        self.assertAlmostEqual(where["altKm"], 431.54, delta=0.2)

    def test_whitstable_pass_matches_the_web_dashboard(self):
        # passes.test.mjs / satellite.js for this element set:
        # 2026-12-13T09:36:43.350Z → 09:47:35.689Z, 81.593°, west to east, not visible.
        omm = _omm()
        sat = passes.satrec_from_entry({"craft": "iss", "source": "celestrak", "omm": omm})
        start = datetime.fromisoformat(omm["EPOCH"]).replace(tzinfo=UTC)
        found = passes.predict_passes(sat, *WHITSTABLE, start, "iss")
        self.assertGreaterEqual(len(found), 1)
        best = max(found, key=lambda item: item.max_el)
        web_start = datetime(2026, 12, 13, 9, 36, 43, 350000, tzinfo=UTC)
        web_end = datetime(2026, 12, 13, 9, 47, 35, 689000, tzinfo=UTC)
        self.assertAlmostEqual(best.start.timestamp(), web_start.timestamp(), delta=1)
        self.assertAlmostEqual(best.end.timestamp(), web_end.timestamp(), delta=1)
        self.assertAlmostEqual(best.max_el, 81.593, delta=0.05)
        self.assertEqual(best.rise_key, "passes_compass_w")
        self.assertEqual(best.set_key, "passes_compass_e")
        self.assertFalse(best.visible)
        self.assertGreaterEqual(best.start, start)
        self.assertLessEqual(best.start, start + timedelta(hours=48))
        self.assertGreaterEqual(best.end, best.start)


class NotificationDecisions(unittest.TestCase):
    def test_shower_is_announced_on_its_peak_night_only(self):
        perseids = {"key": "perseids", "name": "Perseids", "date": "2026-08-12",
                    "daysFromToday": 0, "zhr": 100, "moonLitPercent": 3}
        alert = alerts.meteor_alert({"shower": perseids, "name": "Perseiden", "cloud": "go"}, "")
        self.assertEqual(alert, {"id": "perseids:2026-08-12", "name": "Perseiden", "zhr": 100,
                                 "moonLit": 3.0, "cloud": "go"})
        self.assertIsNone(alerts.meteor_alert({"shower": perseids, "cloud": "go"}, "perseids:2026-08-12"))
        self.assertIsNone(alerts.meteor_alert({"shower": perseids, "cloud": "nogo"}, ""))
        tomorrow = dict(perseids, daysFromToday=1)
        self.assertIsNone(alerts.meteor_alert({"shower": tomorrow, "cloud": None}, ""))
        self.assertIsNone(alerts.meteor_alert({"shower": None}, ""))
        self.assertIsNone(alerts.meteor_alert(None, ""))
        plain = alerts.meteor_alert({"shower": perseids, "cloud": None}, "")
        self.assertIsNone(plain["cloud"])
        self.assertEqual(plain["name"], "Perseids")

    def test_only_high_visible_passes_inside_the_lead_time(self):
        now = datetime(2026, 8, 12, 20, tzinfo=UTC)
        now_ms = now.timestamp() * 1000

        def one(key, minutes, max_el, visible=True):
            return {"key": key, "start": now + timedelta(minutes=minutes),
                    "end": now + timedelta(minutes=minutes + 6), "maxEl": max_el, "visible": visible,
                    "riseKey": "passes_compass_sw", "setKey": "passes_compass_ne"}

        rows = [
            one("iss", 10, 68),
            one("tiangong", 3, 45),
            one("hubble", 12, 22),
            one("iss", 14, 80, False),
            one("iss", alerts.PASS_LEAD_MIN + 5, 70),
            one("tiangong", -2, 50),
        ]
        due = alerts.pass_alerts(rows, now_ms, [])
        self.assertEqual([item["pass"]["key"] for item in due], ["tiangong", "iss"])
        self.assertEqual([item["minutes"] for item in due], [3, 10])
        again = alerts.pass_alerts(rows, now_ms + 60000, [item["id"] for item in due])
        self.assertEqual(again, [])
        soon = alerts.pass_alerts([one("iss", 0.5, 40)], now_ms, [])
        self.assertEqual([item["minutes"] for item in soon], [1])
        self.assertEqual(alerts.pass_alerts(None, now_ms, None), [])

    def test_announced_passes_are_kept_for_six_hours(self):
        now = datetime(2026, 8, 12, 20, tzinfo=UTC)
        now_ms = now.timestamp() * 1000
        recent = "iss:" + str(round((now_ms - 60 * 60000) / 60000))
        old = "iss:" + str(round((now_ms - 7 * 60 * 60000) / 60000))
        self.assertEqual(alerts.prune_pass_ids([recent, old, "junk"], now_ms), [recent])

    def test_both_kinds_default_on(self):
        self.assertEqual(alerts.normalize_prefs(None), {"meteors": True, "passes": True})
        self.assertEqual(alerts.normalize_prefs({"passes": False}), {"meteors": True, "passes": False})


if __name__ == "__main__":
    unittest.main()
