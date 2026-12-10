"""The admin key that unlocks the menu's Advanced section."""

import base64
import os
import stat
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from moonphase import adminkey  # noqa: E402
from moonphase.adminkey import AdminKeyStore, KeyHash  # noqa: E402

KEY = "3f2c9a1e-7b44-4d0e-9a55-c0ffee123456"


class FakeCollection:
    """Enough of a pymongo collection for the key store."""

    def __init__(self, doc=None):
        self.doc = doc

    def find_one(self, flt):
        return self.doc if self.doc and self.doc["_id"] == flt["_id"] else None

    def replace_one(self, flt, doc, upsert=False):
        self.doc = doc


class FakeHistory:
    def __init__(self, doc=None):
        self.admin_keys = FakeCollection(doc)


class KeyHashTest(unittest.TestCase):
    def test_matches_only_its_own_key(self):
        h = KeyHash.of(KEY)
        self.assertTrue(h.matches(KEY))
        self.assertFalse(h.matches(KEY + "x"))
        self.assertFalse(h.matches(""))

    def test_encoding_round_trips(self):
        h = KeyHash.of(KEY)
        back = KeyHash.decode(h.encoded())
        self.assertEqual(h, back)
        self.assertTrue(h.encoded().startswith("pbkdf2-sha256$210000$"))

    def test_reads_a_hash_made_by_the_web_app(self):
        # Made with the web's PBKDF2WithHmacSHA256 (1000 rounds, salt "0123456789abcdef")
        doc = {"_id": "admin", "iterations": 1000, "salt": "MDEyMzQ1Njc4OWFiY2RlZg==",
               "hash": "XaBTaD/UHr74TmIir52G6kvELsJJmC7ZeKJUVcjbcCA="}
        store = AdminKeyStore(FakeHistory(doc), key_file="/nonexistent/admin_key")
        self.assertTrue(store.verify(KEY))
        self.assertFalse(store.verify("wrong"))


class AdminKeyStoreTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.file = os.path.join(self.dir.name, "admin_key")

    def tearDown(self):
        self.dir.cleanup()

    def test_no_key_until_one_is_set(self):
        store = AdminKeyStore(None, self.file)
        self.assertFalse(store.is_set())
        self.assertFalse(store.verify(KEY))
        store.set_key(KEY)
        self.assertTrue(store.is_set())
        self.assertTrue(store.verify(KEY))

    def test_file_holds_only_a_private_hash(self):
        AdminKeyStore(None, self.file).set_key(KEY)
        with open(self.file, encoding="utf-8") as fh:
            text = fh.read()
        self.assertNotIn(KEY, text)
        self.assertEqual(stat.S_IMODE(os.stat(self.file).st_mode), 0o600)

    def test_mongodb_store_writes_the_web_format(self):
        hist = FakeHistory()
        AdminKeyStore(hist, self.file).set_key(KEY)
        doc = hist.admin_keys.doc
        self.assertEqual(doc["_id"], "admin")
        self.assertEqual(doc["algorithm"], "pbkdf2-sha256")
        self.assertEqual(len(base64.b64decode(doc["hash"])), 32)
        self.assertFalse(os.path.exists(self.file))
        self.assertTrue(AdminKeyStore(hist, self.file).verify(KEY))

    def test_env_seeds_the_key(self):
        store = AdminKeyStore(None, self.file)
        store.seed_from_env({"ADMIN_API_KEY": f"  {KEY}\n"})
        self.assertTrue(store.verify(KEY))
        before = open(self.file).read()
        store.seed_from_env({"ADMIN_API_KEY": KEY})     # already matches: left alone
        self.assertEqual(before, open(self.file).read())
        store.seed_from_env({})
        self.assertTrue(store.verify(KEY))

    def test_pauses_after_repeated_wrong_keys(self):
        store = AdminKeyStore(None, self.file)
        store.set_key(KEY)
        for _ in range(adminkey.MAX_TRIES):
            self.assertFalse(store.verify("nope"))
        self.assertTrue(store.paused())
        self.assertFalse(store.verify(KEY))             # even the right key, while paused
        store._paused_until = 0
        self.assertTrue(store.verify(KEY))


if __name__ == "__main__":
    unittest.main()
