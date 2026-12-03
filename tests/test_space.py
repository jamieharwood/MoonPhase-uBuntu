"""Tests for the planet flybys and spacecraft passes (flight) and their drawings (spaceart)."""

import math
import os
import random
import sys
import unittest

import cairo

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from moonphase import flight, spaceart  # noqa: E402

W, H, SHIP = 1180, 800, 33
START = (300.0, 180.0)
FLYBYS = [n for n in flight.PLANETS if n != "mars"]


class PlanetTrips(unittest.TestCase):
    def trip(self, name, seed):
        return flight.PlanetTrip(name, START, W, H, SHIP, random.Random(seed))

    def test_every_planet_and_pluto_has_an_outing(self):
        kinds = {k for k, _ in flight.OUTING_SHARES}
        for name in ("mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto"):
            self.assertIn(name, kinds)
            self.assertIn(name, flight.PLANETS)

    def test_the_deep_space_probes_have_outings_too(self):
        kinds = {k for k, _ in flight.OUTING_SHARES}
        for name in ("jwst", "voyager1", "voyager2", "new_horizons"):
            self.assertIn(name, kinds)
            self.assertIn(name, flight.PROBES)

    def test_starts_and_ends_home_like_the_loop(self):
        for name in FLYBYS:
            for seed in range(5):
                t = self.trip(name, seed)
                for p in (t.pose(0), t.pose(t.duration_ms)):
                    self.assertAlmostEqual(p.x, START[0], places=6)
                    self.assertAlmostEqual(p.y, START[1], places=6)
                    self.assertAlmostEqual(p.angle, flight.LOOP_ANGLE, places=6)

    def test_orbit_stays_in_the_window_and_clears_the_planet_and_its_rings(self):
        for name in FLYBYS:
            for seed in range(15):
                t = self.trip(name, seed)
                clear = t.radius * spaceart.planet_reach(name) if name == "saturn" else t.radius
                for px, py in t._orbit:
                    self.assertTrue(0 <= px <= W and 0 <= py <= H, (name, seed, px, py))
                # The orbit's long axis clears the planet (and Saturn's rings), and the orbit,
                # squashed as seen from above, still contains the rings' ellipse.
                self.assertGreater(t._rx, clear + 0.5 * SHIP, name)
                if name == "saturn":
                    outer = spaceart.SATURN_RINGS[-1][1] * t.radius
                    self.assertGreater(t._ry, outer * spaceart.RING_SQUASH, name)

    def test_no_jumps_along_the_way(self):
        for name in FLYBYS:
            t = self.trip(name, 2)
            prev = t.pose(0)
            for e in range(33, int(t.duration_ms), 33):
                p = t.pose(e)
                self.assertLess(math.dist((p.x, p.y), (prev.x, prev.y)), 20, (name, e))
                self.assertLess(abs(flight._wrap(p.angle - prev.angle)), 0.2, (name, e))
                prev = p

    def test_passes_behind_on_the_far_side_only(self):
        for name in FLYBYS:
            t = self.trip(name, 4)
            during = [t.behind(e) for e in range(int(t._orbit_from), int(t._orbit_to), 33)]
            self.assertTrue(0.25 < sum(during) / len(during) < 0.75, name)
            self.assertFalse(any(t.behind(e) for e in range(int(t._orbit_to) + 400, int(t.duration_ms), 33)))

    def test_planet_fades_in_and_out_and_turns(self):
        for name in FLYBYS:
            t = self.trip(name, 1)
            self.assertEqual(t.planet(0).appear, 0.0)
            self.assertEqual(t.planet(t._orbit_from).appear, 1.0)
            self.assertEqual(t.planet(t.duration_ms).appear, 0.0)
            self.assertEqual(t.planet(1000).name, name)
            self.assertGreater(t.planet(5000).spin, t.planet(1000).spin)

    def test_moved_moon_never_bends_the_orbit(self):
        t = self.trip("jupiter", 3)
        moved = (START[0] + 60, START[1] + 40)
        for e in range(int(t._orbit_from), int(t._orbit_to), 100):
            self.assertEqual(t.pose(e, live_end=moved), t.pose(e))
        end = t.pose(t.duration_ms, live_end=moved)
        self.assertAlmostEqual(end.x, moved[0], places=6)

    def test_sizes_follow_the_real_order(self):
        r = {n: flight.planet_radius(n, W, H, SHIP) for n in flight.PLANETS}
        self.assertGreater(r["jupiter"], r["saturn"])
        self.assertGreater(r["venus"], r["mars"] * 0.8)
        self.assertLess(r["pluto"], r["mercury"])


class CraftPasses(unittest.TestCase):
    def test_crosses_from_edge_to_edge(self):
        for name, _ in flight.PASS_SHARES:
            for seed in range(10):
                p = flight.CraftPass(name, W, H, SHIP, random.Random(seed))
                first, last = p.crafts(0)[0], p.crafts(p.duration_ms - 1)[-1]
                self.assertTrue(first.x < 0 or first.x > W, (name, first))
                self.assertTrue(last.x < 0 or last.x > W, (name, last))
                self.assertNotEqual(first.x < 0, last.x < 0)
                for e in range(0, int(p.duration_ms), 500):
                    for c in p.crafts(e):
                        self.assertTrue(0 < c.y < H)

    def test_faces_the_way_it_flies(self):
        p = flight.CraftPass("iss", W, H, SHIP, random.Random(3))
        a, b = p.crafts(5000)[0], p.crafts(5100)[0]
        heading = math.atan2(b.x - a.x, -(b.y - a.y))
        self.assertLess(abs(flight._wrap(a.angle - heading)), 0.05)

    def test_constellations_fly_as_trains(self):
        for name in ("starlink", "kuiper"):
            p = flight.CraftPass(name, W, H, SHIP, random.Random(1))
            lo, hi = flight.TRAINS[name]
            self.assertTrue(lo <= p.count <= hi)
            crowd = max(len(p.crafts(e)) for e in range(0, int(p.duration_ms), 250))
            self.assertGreaterEqual(crowd, p.count - 1)
        lone = flight.CraftPass("hubble", W, H, SHIP, random.Random(1))
        self.assertEqual(lone.count, 1)

    def test_every_near_earth_object_on_the_dashboard_flies(self):
        names = {n for n, _ in flight.PASS_SHARES}
        self.assertEqual(names, {"iss", "tiangong", "hubble", "starlink", "kuiper"})
        self.assertEqual(names, set(spaceart.CRAFT_EXTENT))

    def test_train_satellites_are_drawn_as_big_as_hubble_and_never_overlap(self):
        def span(name):
            _, _, w, h = spaceart.CRAFT_EXTENT[name]
            return max(w, h) * flight.CRAFT_SIZE[name]
        for name in ("starlink", "kuiper"):
            self.assertGreater(span(name) / span("hubble"), 0.75, name)
            _, _, _, h = spaceart.CRAFT_EXTENT[name]
            self.assertGreater(flight.TRAIN_GAP[name], h * flight.CRAFT_SIZE[name], name)

    def test_shares_add_up(self):
        self.assertAlmostEqual(sum(s for _, s in flight.PASS_SHARES), 1.0)
        self.assertAlmostEqual(sum(s for _, s in flight.OUTING_SHARES), 1.0)


def _render(paint):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, 400, 400)
    paint(cairo.Context(surf))
    surf.flush()
    return surf


class Drawings(unittest.TestCase):
    def _drawn(self, surf):
        data = surf.get_data()
        return sum(1 for i in range(3, len(data), 4) if data[i]) > 500

    def _night_is_red(self, surf):
        data = surf.get_data()
        for i in range(0, len(data), 4):
            b, g, r, a = data[i], data[i + 1], data[i + 2], data[i + 3]
            if a:
                self.assertLessEqual(max(b, g), 1, "night mode must only draw in red")

    def test_every_planet_draws_by_day_and_in_red_by_night(self):
        for name in flight.PLANETS:
            self.assertTrue(self._drawn(_render(lambda cr: spaceart.draw_planet(cr, name, 200, 200, 70, 1, 0.4))))
            self._night_is_red(_render(lambda cr: spaceart.draw_planet(cr, name, 200, 200, 70, 1, 0.4, True)))

    def test_every_craft_draws_inside_its_extent(self):
        for name in spaceart.CRAFT_EXTENT:
            left, top, w, h = spaceart.CRAFT_EXTENT[name]
            size = 300 / max(w, h)
            surf = _render(lambda cr: (cr.rectangle(0, 0, w * size, h * size), cr.clip(),
                                       spaceart.draw_craft(cr, name, -left * size, -top * size, size)))
            whole = _render(lambda cr: spaceart.draw_craft(cr, name, -left * size, -top * size, size))
            self.assertTrue(self._drawn(surf), name)
            self.assertEqual(bytes(surf.get_data()), bytes(whole.get_data()), f"{name} spills out of its extent")
            self._night_is_red(_render(lambda cr: spaceart.draw_craft(cr, name, -left * size, -top * size,
                                                                      size, True, 1.0)))

    def test_night_does_not_leak(self):
        spaceart.draw_planet(cairo.Context(cairo.ImageSurface(cairo.FORMAT_ARGB32, 10, 10)), "neptune", 5, 5, 4, 1, 0, True)
        from moonphase import moonart
        self.assertFalse(moonart._NIGHT)


if __name__ == "__main__":
    unittest.main()
