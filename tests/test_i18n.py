"""Tests for the translations (i18n): every string the app uses exists in every language."""

import glob
import os
import re
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from moonphase import astro, history, i18n, skyevents, themes  # noqa: E402

SRC = os.path.join(os.path.dirname(__file__), "..", "moonphase")
PLACEHOLDER = re.compile(r"%(?:(\d+)\$)?(?:\.\d+)?[dsf]")


def used_keys() -> set[str]:
    """Every key the code passes to t() or plural() as a literal, plus the ones it builds."""
    keys = set()
    for path in glob.glob(os.path.join(SRC, "*.py")):
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
        found = re.findall(r"""\b(?:t|plural|i18n\.t|i18n\.plural)\(\s*["']([a-z][a-zA-Z0-9_]+)["']""", text)
        keys |= {k for k in found if not k.endswith("_")}     # "phase_" + … prefixes are added below
    keys |= {"phase_" + n.lower().replace(" ", "_") for n in
             ("New Moon", "Waxing Crescent", "First Quarter", "Waxing Gibbous", "Full Moon",
              "Waning Gibbous", "Last Quarter", "Waning Crescent")}
    keys |= {"planet_" + p.lower() for p in ("Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn",
                                             "Uranus", "Neptune", "Pluto")}
    keys |= {"theme_" + th.key for th in themes.THEMES}
    keys |= {"m_" + k for k, _, _ in history.METRICS}
    keys |= {"mg_moon", "mg_solar", "mg_probes", "mg_earth", "mg_leo", "mg_events"}
    keys |= {"kp_quiet", "kp_unsettled", "kp_active", "kp_storm", "kp_unavailable", "u_polar_night", "u_midnight_sun"}
    keys |= {"shower_" + s[0] for s in skyevents.SHOWERS}
    keys |= {"ecl_" + e.key for e in skyevents.ECLIPSES}
    keys |= {f"ecl_{e.date:%Y_%m_%d}" for e in skyevents.ECLIPSES}
    keys |= {"sky_dark", "sky_some_moon", "sky_bright_moon", "range_all", "range_days"}
    keys |= {"days_today", "days_tomorrow", "days_in", "days_count"}
    return keys


def placeholders(value) -> set:
    texts = value.values() if isinstance(value, dict) else [value]
    out = set()
    for text in texts:
        for i, m in enumerate(PLACEHOLDER.finditer(text)):
            out.add(m.group(1) or str(i + 1))
    return out


class Catalog(unittest.TestCase):
    def tearDown(self):
        i18n.set_language("en")

    def test_every_used_key_is_translated_into_every_language(self):
        keys = used_keys()
        self.assertGreater(len(keys), 150)
        for lang in i18n.LANGUAGES:
            missing = sorted(k for k in keys if k not in i18n.STRINGS[lang])
            self.assertEqual(missing, [], lang)

    def test_translations_keep_the_english_placeholders(self):
        for key in used_keys():
            want = placeholders(i18n.STRINGS["en"][key])
            for lang in i18n.LANGUAGES:
                self.assertEqual(placeholders(i18n.STRINGS[lang][key]), want, (lang, key))

    def test_desktop_strings_are_really_translated(self):
        """Desktop strings that differ from English in at least most languages: a missed copy-paste
        of the English text would show up here."""
        import json
        with open(os.path.join(SRC, "strings_desktop.json"), encoding="utf-8") as fh:
            desktop = json.load(fh)
        same_everywhere = {"u_local_sqlite", "u_date_year", "u_date_short", "u_coords"}
        for key, en in desktop["en"].items():
            if key in same_everywhere:
                continue
            others = [desktop[lang][key] for lang in ("de", "es", "fr", "pt")]
            self.assertTrue(any(o != en for o in others), key)

    def test_every_language_has_twelve_month_names(self):
        for lang in i18n.LANGUAGES:
            i18n.set_language(lang)
            self.assertEqual(len(i18n.months()), 12, lang)


class Formatting(unittest.TestCase):
    def tearDown(self):
        i18n.set_language("en")

    def test_follows_the_desktop_language(self):
        self.assertEqual(i18n.detect({"LANG": "de_DE.UTF-8"}), "de")
        self.assertEqual(i18n.detect({"LANGUAGE": "fr_CA:en", "LANG": "en_GB.UTF-8"}), "fr")
        self.assertEqual(i18n.detect({"LC_ALL": "pt_BR.UTF-8", "LANG": "en_US.UTF-8"}), "pt")
        self.assertEqual(i18n.detect({"LANG": "es_ES@euro"}), "es")
        self.assertEqual(i18n.detect({"LANG": "ja_JP.UTF-8"}), "en")     # not one we have
        self.assertEqual(i18n.detect({"LANG": "C.UTF-8"}), "en")
        self.assertEqual(i18n.detect({}), "en")

    def test_a_chosen_language_beats_the_desktop(self):
        self.assertEqual(i18n.set_language("es", env={"LANG": "de_DE.UTF-8"}), "es")
        self.assertEqual(i18n.set_language("system", env={"LANG": "de_DE.UTF-8"}), "de")
        self.assertEqual(i18n.set_language("xx", env={"LANG": "fr_FR.UTF-8"}), "fr")

    def test_numbers_use_the_language_separators(self):
        cases = {"en": "1,234,567.89", "de": "1.234.567,89", "es": "1.234.567,89",
                 "fr": "1 234 567,89", "pt": "1.234.567,89"}
        for lang, want in cases.items():
            i18n.set_language(lang)
            self.assertEqual(i18n.number(1234567.891, 2), want, lang)
        i18n.set_language("de")
        self.assertEqual(i18n.number(51.4769, 4, grouping=False), "51,4769")

    def test_placeholders_are_filled_in(self):
        i18n.set_language("de")
        self.assertEqual(i18n.t("moon_cycle_day", 25, "29,5"), "Tag 25 von 29,5")
        self.assertEqual(i18n.t("notif_full_tonight_body", 99), "99% beleuchtet.")
        i18n.set_language("en")
        self.assertEqual(i18n.t("shower_detail", 150, 21, "dark skies"), "up to ~150/hr · Moon 21% lit (dark skies)")

    def test_plurals_follow_each_language(self):
        i18n.set_language("en")
        self.assertEqual(i18n.plural("days_count", 1), "1 day")
        self.assertEqual(i18n.plural("days_count", 0), "0 days")
        i18n.set_language("fr")
        self.assertEqual(i18n.plural("days_count", 0), "0 jour")       # French treats 0 as singular
        self.assertEqual(i18n.plural("days_count", 2), "2 jours")
        i18n.set_language("pt")
        self.assertEqual(i18n.plural("days_count", 1), "1 dia")
        i18n.set_language("de")
        self.assertEqual(i18n.plural("days_count", 1200), "1.200 Tage")

    def test_dates_are_localised_and_years_never_grouped(self):
        d = date(2026, 12, 14)
        expected = {"en": "14 Dec 2026", "de": "14. Dez. 2026", "es": "14 dic 2026",
                    "fr": "14 déc. 2026", "pt": "14 de dez. de 2026"}
        for lang, want in expected.items():
            i18n.set_language(lang)
            self.assertEqual(i18n.short_date(d, year=True), want, lang)

    def test_sky_calendar_text_is_translated(self):
        geminids = next(e for e in skyevents.meteor_showers(date(2026, 12, 1)) if e.key == "geminids")
        eclipse = skyevents.ECLIPSES[0]
        i18n.set_language("de")
        self.assertEqual(skyevents.name_text(geminids), "Geminiden")
        self.assertIn("Mond", skyevents.detail_text(geminids))
        self.assertEqual(skyevents.name_text(eclipse), "Ringförmige Sonnenfinsternis")
        self.assertEqual(skyevents.days_text(1), "morgen")
        i18n.set_language("en")
        self.assertEqual(skyevents.detail_text(geminids), geminids.detail)   # English matches the data
        self.assertEqual(skyevents.detail_text(eclipse), eclipse.detail)

    def test_astro_labels_have_translations(self):
        for kp in (-1, 1, 3.5, 4.5, 6):
            self.assertIn(astro.kp_activity(kp), ("Quiet", "Unsettled", "Active", "Storm ⚡", "Unavailable"))


if __name__ == "__main__":
    unittest.main()
