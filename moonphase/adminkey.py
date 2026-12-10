"""The admin key that unlocks the main menu's Advanced section (Populate Past, Reset History).

Kept the same way as the web dashboard's (``AdminKeyHash`` / ``AdminKeyStore`` there): only a
salted PBKDF2-HMAC-SHA256 hash is stored, never the key. Where it lives:

* With MongoDB history, in the ``admin_keys`` collection (``_id: "admin"``), the web app's own
  record, so a desktop sharing the web's database unlocks with the web's key.
* Otherwise in ``$XDG_CONFIG_HOME/moonphase/admin_key`` (mode 600), as
  ``pbkdf2-sha256$iterations$salt$hash``.

``ADMIN_API_KEY``, when set, seeds the hash at start-up (as on the web). With no key anywhere,
the menu asks for a new one before Advanced can be used.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import os
import secrets
import time
from dataclasses import dataclass
from datetime import datetime, timezone

from .config import CONFIG_DIR

log = logging.getLogger(__name__)

ITERATIONS = 210_000
SALT_BYTES = 16
KEY_FILE = os.path.join(CONFIG_DIR, "admin_key")
COLLECTION = "admin_keys"
DOC_ID = "admin"
MAX_TRIES = 5          # wrong keys in a row before a pause
PAUSE_SECONDS = 60


def _b64decode(s: str) -> bytes:
    return base64.b64decode(s + "=" * (-len(s) % 4))


@dataclass(frozen=True)
class KeyHash:
    iterations: int
    salt: bytes
    hash: bytes

    @classmethod
    def of(cls, key: str) -> "KeyHash":
        salt = secrets.token_bytes(SALT_BYTES)
        return cls(ITERATIONS, salt, _derive(key, salt, ITERATIONS))

    def matches(self, key: str) -> bool:
        if not key:
            return False
        return hmac.compare_digest(self.hash, _derive(key, self.salt, self.iterations))

    def encoded(self) -> str:
        b = lambda v: base64.b64encode(v).decode().rstrip("=")  # noqa: E731
        return f"pbkdf2-sha256${self.iterations}${b(self.salt)}${b(self.hash)}"

    @classmethod
    def decode(cls, text: str) -> "KeyHash":
        parts = text.strip().split("$")
        if len(parts) != 4 or parts[0] != "pbkdf2-sha256":
            raise ValueError("not a pbkdf2-sha256 admin key hash")
        return cls(int(parts[1]), _b64decode(parts[2]), _b64decode(parts[3]))


def _derive(key: str, salt: bytes, iterations: int) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", key.encode("utf-8"), salt, iterations, 32)


class AdminKeyStore:
    """Reads the hash on every check, so a key changed elsewhere (the web app) takes effect."""

    def __init__(self, history_store=None, key_file: str = KEY_FILE):
        self.key_file = key_file
        self._mongo = getattr(history_store, "admin_keys", None)
        self._wrong = 0
        self._paused_until = 0.0

    # ── Storage ──────────────────────────────────────────────────────────────

    def current(self) -> KeyHash | None:
        if self._mongo is not None:
            try:
                doc = self._mongo.find_one({"_id": DOC_ID})
                if doc:
                    return KeyHash(int(doc["iterations"]), _b64decode(doc["salt"]), _b64decode(doc["hash"]))
            except Exception as exc:  # noqa: BLE001
                log.warning("could not read the admin key hash from MongoDB: %s", exc)
        try:
            with open(self.key_file, encoding="utf-8") as fh:
                return KeyHash.decode(fh.read())
        except FileNotFoundError:
            return None
        except (OSError, ValueError) as exc:
            log.warning("unreadable admin key file %s: %s", self.key_file, exc)
            return None

    def is_set(self) -> bool:
        return self.current() is not None

    def set_key(self, key: str) -> None:
        h = KeyHash.of(key)
        if self._mongo is not None:
            self._mongo.replace_one({"_id": DOC_ID}, {
                "_id": DOC_ID, "algorithm": "pbkdf2-sha256", "iterations": h.iterations,
                "salt": base64.b64encode(h.salt).decode(), "hash": base64.b64encode(h.hash).decode(),
                "updatedAt": datetime.now(timezone.utc)}, upsert=True)
            return
        os.makedirs(os.path.dirname(self.key_file), exist_ok=True)
        tmp = self.key_file + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(h.encoded() + "\n")
        os.replace(tmp, self.key_file)

    def seed_from_env(self, env=os.environ) -> None:
        seed = (env.get("ADMIN_API_KEY") or "").strip()
        if not seed:
            return
        stored = self.current()
        if stored is None or not stored.matches(seed):
            self.set_key(seed)
            log.info("stored the hash of ADMIN_API_KEY; the variable can now be removed")

    # ── Checking ─────────────────────────────────────────────────────────────

    def paused(self) -> bool:
        return time.monotonic() < self._paused_until

    def verify(self, key: str) -> bool:
        """Whether ``key`` is the admin key. After MAX_TRIES wrong keys in a row, refuses
        everything for PAUSE_SECONDS (check ``paused()`` to tell the two apart)."""
        if self.paused():
            return False
        h = self.current()
        ok = h is not None and h.matches(key.strip())
        if ok:
            self._wrong = 0
        else:
            self._wrong += 1
            if self._wrong >= MAX_TRIES:
                self._wrong = 0
                self._paused_until = time.monotonic() + PAUSE_SECONDS
        return ok
