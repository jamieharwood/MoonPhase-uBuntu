/* Anonymous owner key. A UUID that stays in this browser. It is never sent to a display. */
(function () {
  'use strict';
  var KEY = 'orbitly-owner-key';
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function valid(value) {
    return UUID.test(String(value || '').trim());
  }

  function get() {
    try {
      var value = localStorage.getItem(KEY);
      if (valid(value)) return value.trim().toLowerCase();
    } catch (e) {}
    return null;
  }

  function set(value) {
    var key = String(value || '').trim().toLowerCase();
    if (!valid(key)) return null;
    localStorage.setItem(KEY, key);
    return key;
  }

  function ensure() {
    return get() || set(crypto.randomUUID());
  }

  window.OrbitlyOwner = { get: get, set: set, ensure: ensure, valid: valid, storageKey: KEY };
})();
