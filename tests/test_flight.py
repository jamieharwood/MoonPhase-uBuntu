"""Tests for the rocket's window tours (flight)."""

import math
import os
import random
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from moonphase import flight  # noqa: E402

W, H, MARGIN = 1180, 800, 50
START = (300.0, 180.0)


def tour(seed):
    return flight.Tour(START, W, H, MARGIN, random.Random(seed))


class Tours(unittest.TestCase):
    def test_starts_and_ends_at_the_hand_off_point(self):
        for seed in range(20):
            t = tour(seed)
            a, b = t.pose(0), t.pose(t.duration_ms)
            self.assertAlmostEqual(a.x, START[0], places=6)
            self.assertAlmostEqual(a.y, START[1], places=6)
            self.assertAlmostEqual(b.x, START[0], places=6)
            self.assertAlmostEqual(b.y, START[1], places=6)

    def test_matches_the_landing_loop_tilt_and_plume_at_each_end(self):
        t = tour(3)
        for p in (t.pose(0), t.pose(t.duration_ms)):
            self.assertAlmostEqual(p.angle, flight.LOOP_ANGLE, places=6)
            self.assertAlmostEqual(p.thrust, flight.LOOP_THRUST, places=6)

    def test_stays_inside_the_window(self):
        for seed in range(20):
            t = tour(seed)
            for ms in range(0, int(t.duration_ms) + 1, 50):
                p = t.pose(ms)
                self.assertTrue(-1 <= p.x <= W + 1 and -1 <= p.y <= H + 1, (seed, ms, p))

    def test_covers_the_window(self):
        t = tour(1)
        xs = [t.pose(ms).x for ms in range(0, int(t.duration_ms), 100)]
        ys = [t.pose(ms).y for ms in range(0, int(t.duration_ms), 100)]
        self.assertGreater(max(xs) - min(xs), W * 0.4)
        self.assertGreater(max(ys) - min(ys), H * 0.3)

    def test_duration_is_clamped(self):
        for seed in range(20):
            self.assertTrue(flight.MIN_MS <= tour(seed).duration_ms <= flight.MAX_MS)

    def test_smooth_at_30_fps(self):
        # No jumps in position or tilt between frames.
        t = tour(7)
        prev = t.pose(0)
        for ms in range(33, int(t.duration_ms), 33):
            p = t.pose(ms)
            self.assertLess(math.dist((p.x, p.y), (prev.x, prev.y)), 30, ms)
            turn = abs((p.angle - prev.angle + math.pi) % (2 * math.pi) - math.pi)
            self.assertLessEqual(turn, flight.MAX_TURN_RATE * 0.033 + 1e-9, ms)
            prev = p

    def test_nose_never_spins_in_any_window(self):
        # Small windows and a start near the middle bend the path hardest.
        for w, h, start in ((1180, 800, (300, 180)), (700, 500, (200, 150)), (1180, 800, (600, 400)),
                            (480, 360, (120, 90)), (1900, 1100, (320, 200))):
            for seed in range(60):
                t = flight.Tour(start, w, h, 50, random.Random(seed))
                prev = t.pose(0)
                for ms in range(33, int(t.duration_ms) + 1, 33):
                    p = t.pose(ms)
                    turn = abs((p.angle - prev.angle + math.pi) % (2 * math.pi) - math.pi)
                    self.assertLessEqual(turn, flight.MAX_TURN_RATE * 0.033 + 1e-9, (w, h, start, seed, ms))
                    prev = p
                self.assertAlmostEqual(t.pose(t.duration_ms).angle, flight.LOOP_ANGLE, places=6)

    def test_nose_follows_direction_of_travel(self):
        t = tour(5)
        mid = t.duration_ms / 2
        a, b = t.pose(mid), t.pose(mid + 40)
        travel = math.atan2(b.x - a.x, -(b.y - a.y))
        self.assertLess(abs((a.angle - travel + math.pi) % (2 * math.pi) - math.pi), 0.35)

    def test_bends_back_to_a_moved_landing_point(self):
        t = tour(2)
        live = (START[0] + 40, START[1] - 90)   # the moon card scrolled during the tour
        end = t.pose(t.duration_ms, live_end=live)
        self.assertAlmostEqual(end.x, live[0], places=6)
        self.assertAlmostEqual(end.y, live[1], places=6)
        self.assertAlmostEqual(t.pose(t.duration_ms * 0.5, live_end=live).x, t.pose(t.duration_ms * 0.5).x)

    def test_deterministic_for_a_seed(self):
        self.assertEqual(tour(9).pose(4000), tour(9).pose(4000))
        self.assertNotEqual(tour(9).pose(4000), tour(10).pose(4000))

    def test_tiny_window(self):
        t = flight.Tour((20, 20), 60, 50, 50, random.Random(1))
        self.assertTrue(t.done(t.duration_ms))


class TowerTrips(unittest.TestCase):
    SHIP = 33

    def trip(self, seed, w=W, h=H, start=START):
        return flight.TowerTrip(start, w, h, flight.tower_for(w, h, self.SHIP), random.Random(seed))

    def test_tower_stands_in_the_bottom_right_corner(self):
        t = flight.tower_for(W, H, self.SHIP)
        self.assertGreater(t.mast_x, W * 0.85)
        self.assertLess(t.mast_x + 0.8 * self.SHIP, W)
        self.assertGreater(t.catch[1], H * 0.6)
        self.assertLess(t.base_y, H)

    def test_starts_and_ends_home_like_the_loop(self):
        for seed in range(10):
            t = self.trip(seed)
            for p in (t.pose(0), t.pose(t.duration_ms)):
                self.assertAlmostEqual(p.x, START[0], places=6)
                self.assertAlmostEqual(p.y, START[1], places=6)
                self.assertAlmostEqual(p.angle, flight.LOOP_ANGLE, places=6)
                self.assertAlmostEqual(p.thrust, flight.LOOP_THRUST, places=6)

    def test_caught_lowered_onto_the_table_and_left_there(self):
        t = self.trip(4)
        tw = t.tower_spot
        cx = tw.catch[0]
        prev_y = None
        for e in range(math.ceil(t._catch_at), int(t._launch_at), 50):
            p = t.pose(e)
            self.assertAlmostEqual(p.x, cx, places=3)
            self.assertLess(abs(flight._wrap(p.angle)), 1e-3)
            self.assertEqual(p.thrust, 0.0)                        # engine off from catch to launch
            if prev_y is not None:
                self.assertGreaterEqual(p.y, prev_y - 1e-9)        # only ever down, never back up
            prev_y = p.y
        self.assertAlmostEqual(t.pose(t._catch_at + 100).y, tw.catch[1], places=3)
        for e in (t._set_down_at, t._raise_at, t._launch_at - 1):
            self.assertAlmostEqual(t.pose(e).y, tw.on_table[1], places=3)
        # Standing on the table: the bottom of the rocket is on its top.
        self.assertAlmostEqual(tw.on_table[1] + flight.ROCKET_BASE * self.SHIP,
                               tw.base_y - flight.TOWER_TABLE * self.SHIP)

    def test_descends_and_launches_vertically(self):
        t = self.trip(6)
        cx = t.tower_spot.catch[0]
        for start, stop in ((t._starts[1], t._catch_at), (t._launch_at, t._starts[6])):
            for e in range(math.ceil(start), int(stop), 50):
                p = t.pose(e)
                self.assertAlmostEqual(p.x, cx, places=3)
                self.assertLess(abs(flight._wrap(p.angle)), 1e-3)
        # The landing burn is on all the way down, and the engine is lit for the launch.
        self.assertGreater(min(t.pose(e).thrust for e in range(math.ceil(t._starts[1]), int(t._catch_at), 50)), 0.7)
        self.assertGreater(t.pose(t._launch_at + flight.IGNITION_MS + 100).thrust, 0.9)
        # It climbs clear above the top of the tower before flying home.
        top = t.tower_spot.base_y - flight.TOWER_MAST_H * self.SHIP
        self.assertLess(t.pose(t._starts[6]).y + flight.ROCKET_BASE * self.SHIP, top)

    def test_arms_and_carriage(self):
        t = self.trip(2)
        tw = t.tower_spot
        at = t.tower
        # Waiting open at catch height, closed on the rocket as it settles.
        self.assertEqual(at(t._starts[1]).arms, 0.0)
        self.assertAlmostEqual(at(t._starts[1]).arm_y, tw.catch_arm_y)
        self.assertEqual(at(t._catch_at + flight.ARMS_MS).arms, 1.0)
        # Closed all the way down, carrying the rocket: the arms stay at the grip on its body.
        for e in range(int(t._lower_at), int(t._set_down_at), 100):
            self.assertEqual(at(e).arms, 1.0)
            self.assertAlmostEqual(at(e).arm_y, t.pose(e).y - flight.TOWER_GRIP * self.SHIP, places=3)
        # Open once it is on the table, then up to the top before the launch.
        self.assertEqual(at(t._raise_at).arms, 0.0)
        self.assertAlmostEqual(at(t._launch_at).arm_y, tw.top_arm_y)
        self.assertLess(tw.top_arm_y, tw.catch_arm_y)
        self.assertAlmostEqual(at(t.duration_ms).arm_y, tw.top_arm_y)

    def test_tower_rises_before_the_rocket_arrives_and_sinks_after_it_leaves(self):
        t = self.trip(3)
        self.assertEqual(t.tower(0).rise, 0.0)
        self.assertEqual(t.tower(t._starts[1]).rise, 1.0)
        self.assertEqual(t.tower(t._starts[6]).rise, 1.0)
        self.assertEqual(t.tower(t.duration_ms).rise, 0.0)

    def test_nose_never_spins(self):
        for w, h, start in ((1180, 800, START), (700, 520, (200, 150)), (1900, 1100, (320, 200))):
            for seed in range(25):
                t = self.trip(seed, w, h, start)
                prev = t.pose(0)
                for ms in range(33, int(t.duration_ms) + 1, 33):
                    p = t.pose(ms)
                    self.assertLessEqual(abs(flight._wrap(p.angle - prev.angle)),
                                         flight.MAX_TURN_RATE * 0.033 + 1e-9, (w, h, seed, ms))
                    self.assertTrue(-1 <= p.x <= w + 1 and -1 <= p.y <= h + 1, (w, h, seed, ms, p))
                    prev = p

    def test_bends_back_to_a_moved_landing_point_only_at_the_end(self):
        t = self.trip(8)
        live = (START[0] - 30, START[1] + 60)
        end = t.pose(t.duration_ms, live_end=live)
        self.assertAlmostEqual(end.x, live[0], places=6)
        self.assertAlmostEqual(end.y, live[1], places=6)
        held = t._catch_at + 500
        self.assertEqual(t.pose(held, live_end=live), t.pose(held))     # never pulled off the tower


class Schedules(unittest.TestCase):
    def test_planets_off_keeps_tours_and_tower_trips(self):
        sched = flight.Schedule(rng=random.Random(7))
        kinds = [sched.next_kind(planets=False) for _ in range(2000)]
        self.assertEqual(set(kinds), {"tour", "tower"})
        self.assertAlmostEqual(kinds.count("tour") / len(kinds), 0.41, delta=0.05)

    def test_planets_on_visits_planets(self):
        sched = flight.Schedule(rng=random.Random(7))
        kinds = {sched.next_kind() for _ in range(2000)}
        self.assertTrue(kinds & set(flight.PLANETS))


class MarsTrips(unittest.TestCase):
    SHIP = 33

    def trip(self, seed, w=W, h=H, start=START):
        return flight.MarsTrip(start, w, h, self.SHIP, random.Random(seed))

    def test_starts_and_ends_home_like_the_loop(self):
        for seed in range(10):
            t = self.trip(seed)
            for p in (t.pose(0), t.pose(t.duration_ms)):
                self.assertAlmostEqual(p.x, START[0], places=6)
                self.assertAlmostEqual(p.y, START[1], places=6)
                self.assertAlmostEqual(p.angle, flight.LOOP_ANGLE, places=6)
                self.assertAlmostEqual(p.thrust, flight.LOOP_THRUST, places=6)

    def test_mars_sits_away_from_the_moon_with_its_orbit_in_the_window(self):
        for seed in range(30):
            rng = random.Random(seed)
            (x, y), r = flight.mars_spot(START, W, H, self.SHIP, rng)
            self.assertGreater(math.dist((x, y), START), 0.3 * math.hypot(W, H))
            t = flight.MarsTrip(START, W, H, self.SHIP, random.Random(seed), spot=((x, y), r))
            for px, py in t._orbit:
                self.assertTrue(0 <= px <= W and 0 <= py <= H, (seed, px, py))

    def test_orbits_one_to_one_and_a_half_times(self):
        for seed in range(10):
            t = self.trip(seed)
            prev, swept = None, 0.0
            for e in range(int(t._orbit_from), int(t._orbit_to), 33):
                p = t.pose(e)
                a = math.atan2(p.y - t.centre[1], p.x - t.centre[0])
                if prev is not None:
                    swept += flight._wrap(a - prev)
                prev = a
            self.assertTrue(360 * flight.MARS_ORBITS[0] - 20 <= abs(math.degrees(swept))
                            <= 360 * flight.MARS_ORBITS[1] + 20, (seed, math.degrees(swept)))

    def test_orbit_is_slower_than_cruising(self):
        t = self.trip(3)
        mid = (t._orbit_from + t._orbit_to) / 2
        a, b = t.pose(mid), t.pose(mid + 100)
        speed = math.dist((a.x, a.y), (b.x, b.y)) * 10
        self.assertLess(speed, flight.SPEED * 0.75)
        self.assertGreater(t._orbit_to - t._orbit_from, 5000)

    def test_passes_behind_mars_on_the_far_side_only(self):
        t = self.trip(7)
        during = [t.behind(e) for e in range(int(t._orbit_from), int(t._orbit_to), 33)]
        self.assertTrue(0.3 < sum(during) / len(during) < 0.7)
        self.assertFalse(any(t.behind(e) for e in range(0, int(t._orbit_from) - 400, 33)))
        self.assertFalse(any(t.behind(e) for e in range(int(t._orbit_to) + 400, int(t.duration_ms), 33)))

    def test_mars_fades_in_and_out(self):
        t = self.trip(1)
        self.assertEqual(t.mars(0).appear, 0.0)
        self.assertEqual(t.mars(t._orbit_from).appear, 1.0)
        for e in range(int(t._orbit_to), int(t._depart_at), 200):          # there while it lands
            self.assertEqual(t.mars(e).appear, 1.0)
        self.assertEqual(t.mars(t.duration_ms).appear, 0.0)
        self.assertGreater(t.mars(5000).spin, t.mars(1000).spin)          # it turns

    def test_nose_never_spins(self):
        for w, h, start in ((1180, 800, START), (760, 560, (200, 150)), (1900, 1100, (320, 200))):
            for seed in range(20):
                t = self.trip(seed, w, h, start)
                prev = t.pose(0)
                for ms in range(33, int(t.duration_ms) + 1, 33):
                    p = t.pose(ms)
                    self.assertLessEqual(abs(flight._wrap(p.angle - prev.angle)),
                                         flight.MAX_TURN_RATE * 0.033 + 1e-9, (w, h, seed, ms))
                    self.assertTrue(-1 <= p.x <= w + 1 and -1 <= p.y <= h + 1, (w, h, seed, ms, p))
                    prev = p

    def test_lands_standing_on_the_surface_with_the_engine_off(self):
        for seed in range(10):
            t = self.trip(seed)
            h = self.SHIP
            for e in range(math.ceil(t._land_at), int(t._launch_at), 100):
                p = t.pose(e)
                self.assertAlmostEqual(p.x, t.landing[0], places=3)
                self.assertAlmostEqual(p.y, t.landing[1], places=3)
                self.assertAlmostEqual(p.angle, t.tilt, places=6)
                self.assertEqual(p.thrust, 0.0)
                self.assertFalse(t.behind(e))
            # Standing straight out from the surface, its base on the ground.
            ux, uy = math.sin(t.tilt), -math.cos(t.tilt)
            base = (t.landing[0] - ux * flight.ROCKET_BASE * h, t.landing[1] - uy * flight.ROCKET_BASE * h)
            self.assertAlmostEqual(math.dist(base, t.centre), t.radius, places=6)
            self.assertLess(abs(t.tilt), math.radians(40))       # near the top of the planet

    def test_lands_and_takes_off_along_the_same_line(self):
        t = self.trip(4)
        ux, uy = math.sin(t.tilt), -math.cos(t.tilt)
        for start, stop in ((t._descend_at, t._land_at), (t._launch_at, t._depart_at)):
            for e in range(math.ceil(start), int(stop), 50):
                p = t.pose(e)
                # On the line through the landing site, straight out from Mars.
                off = (p.x - t.landing[0]) * uy - (p.y - t.landing[1]) * ux
                self.assertAlmostEqual(off, 0.0, places=3)
                self.assertAlmostEqual(p.angle, t.tilt, places=3)
        self.assertGreater(min(t.pose(e).thrust for e in range(math.ceil(t._descend_at), int(t._land_at), 50)), 0.7)
        self.assertGreater(t.pose(t._launch_at + flight.IGNITION_MS + 100).thrust, 0.9)

    def test_orbit_ends_clear_of_the_disc(self):
        for seed in range(15):
            t = self.trip(seed)
            end = t._orbit[-1]
            self.assertGreater(math.dist(end, t.centre), 1.3 * t.radius, seed)

    def test_never_pulled_off_mars_by_a_moved_moon(self):
        t = self.trip(2)
        live = (START[0] + 50, START[1] + 80)
        for e in (t._land_at + 500, t._launch_at + 1000):
            self.assertEqual(t.pose(e, live_end=live), t.pose(e))
        end = t.pose(t.duration_ms, live_end=live)
        self.assertAlmostEqual(end.x, live[0], places=6)
        self.assertAlmostEqual(end.y, live[1], places=6)

    def test_other_outings_have_no_mars(self):
        self.assertIsNone(tour(1).mars(1000))
        self.assertFalse(tour(1).behind(1000))


class Scheduling(unittest.TestCase):
    def test_first_tour_then_gaps(self):
        s = flight.Schedule(random.Random(1), first_ms=12000, gap_ms=(45000, 90000))
        self.assertFalse(s.due(11999))
        self.assertTrue(s.due(12000))
        s.flown(12000)
        self.assertFalse(s.due(12000 + 44999))
        self.assertTrue(s.due(12000 + 90000))

    def test_outings_are_mixed(self):
        s = flight.Schedule(random.Random(5))
        kinds = [s.next_kind() for _ in range(4000)]
        for kind, share in flight.OUTING_SHARES:
            self.assertAlmostEqual(kinds.count(kind) / len(kinds), share, delta=0.03, msg=kind)


if __name__ == "__main__":
    unittest.main()
