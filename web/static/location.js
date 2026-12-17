/* Shared opt-in location for local-sky features (planet visibility, passes, cloud cover).
 * Stored only in localStorage. Nothing here contacts the server or an account.
 *
 *   var here = OrbitlyLocation.get(); // { lat, lon, source, savedAt, name? } or null
 *   window.addEventListener(OrbitlyLocation.EVENT, function (e) {
 *     // e.detail is the new location, or null after Clear location
 *   });
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'orbitly.location';
  var EVENT = 'orbitly:location-changed';

  function round(n) {
    return Math.round(n * 1e5) / 1e5;
  }

  function cleanName(value) {
    if (typeof value !== 'string') return '';
    var name = value.replace(/\s+/g, ' ').trim();
    if (!name) return '';
    return name.slice(0, 80);
  }

  function normalize(lat, lon, source, name) {
    var la = typeof lat === 'number' ? lat : parseFloat(String(lat == null ? '' : lat).trim().replace(',', '.'));
    var lo = typeof lon === 'number' ? lon : parseFloat(String(lon == null ? '' : lon).trim().replace(',', '.'));
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
    if (la < -90 || la > 90 || lo < -180 || lo > 180) return null;
    var loc = {
      lat: round(la),
      lon: round(lo),
      source: source === 'browser' ? 'browser' : 'manual',
      savedAt: new Date().toISOString()
    };
    var cleaned = cleanName(name);
    if (cleaned) loc.name = cleaned;
    return loc;
  }

  function readRaw() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      var loc = normalize(parsed.lat, parsed.lon, parsed.source, parsed.name);
      if (!loc) return null;
      if (typeof parsed.savedAt === 'string') loc.savedAt = parsed.savedAt;
      return loc;
    } catch (e) {
      return null;
    }
  }

  function publish(detail) {
    try {
      window.dispatchEvent(new CustomEvent(EVENT, { detail: detail }));
    } catch (e) {}
  }

  function get() {
    return readRaw();
  }

  function set(lat, lon, source) {
    var loc = normalize(lat, lon, source);
    if (!loc) return null;
    var prev = readRaw();
    if (prev && prev.name && prev.lat === loc.lat && prev.lon === loc.lon) loc.name = prev.name;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(loc));
    } catch (e) {
      return null;
    }
    publish(loc);
    return loc;
  }

  function clear() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    publish(null);
  }

  function requestBrowser() {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) {
        reject(new Error('unavailable'));
        return;
      }
      navigator.geolocation.getCurrentPosition(function (pos) {
        var loc = set(pos.coords.latitude, pos.coords.longitude, 'browser');
        if (!loc) reject(new Error('invalid'));
        else resolve(loc);
      }, function (err) {
        reject(err || new Error('unavailable'));
      }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
    });
  }

  function t(key) {
    if (window.I18n && typeof I18n.t === 'function') {
      return I18n.t.apply(null, arguments);
    }
    return key;
  }

  function formatCoord(n) {
    var lang = window.I18n && I18n.lang ? I18n.lang : undefined;
    return n.toLocaleString(lang, { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  }

  function statusEl() { return document.getElementById('location-status'); }
  function latEl() { return document.getElementById('location-lat'); }
  function lonEl() { return document.getElementById('location-lon'); }

  function fillInputs(loc) {
    var lat = latEl();
    var lon = lonEl();
    if (!lat || !lon) return;
    if (!loc) {
      lat.value = '';
      lon.value = '';
      return;
    }
    lat.value = String(loc.lat);
    lon.value = String(loc.lon);
  }

  function render() {
    var status = statusEl();
    if (!status) return;
    var loc = get();
    status.classList.remove('location-status-warn');
    if (loc) {
      status.setAttribute('data-i18n', 'loc_saved');
      status.textContent = t('loc_saved', formatCoord(loc.lat), formatCoord(loc.lon));
    } else {
      status.setAttribute('data-i18n', 'loc_empty');
      status.textContent = t('loc_empty');
    }
    fillInputs(loc);
  }

  function showStatus(key, warn) {
    var status = statusEl();
    if (!status) return;
    status.setAttribute('data-i18n', key);
    status.textContent = t(key);
    status.classList.toggle('location-status-warn', !!warn);
  }

  function boot() {
    var useBtn = document.getElementById('location-use');
    var saveBtn = document.getElementById('location-save');
    var clearBtn = document.getElementById('location-clear');
    if (!useBtn && !saveBtn && !clearBtn) return;

    render();

    if (useBtn) {
      useBtn.addEventListener('click', function () {
        useBtn.disabled = true;
        showStatus('loc_working', false);
        requestBrowser().then(function () {
          render();
        }).catch(function (err) {
          var denied = err && (err.code === 1 || err.message === 'denied');
          showStatus(denied ? 'loc_denied' : 'loc_unavailable', true);
        }).then(function () {
          useBtn.disabled = false;
        });
      });
    }

    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        var lat = latEl();
        var lon = lonEl();
        var loc = set(lat ? lat.value : '', lon ? lon.value : '', 'manual');
        if (!loc) showStatus('loc_invalid', true);
        else render();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        clear();
        render();
      });
    }
  }

  window.OrbitlyLocation = {
    STORAGE_KEY: STORAGE_KEY,
    EVENT: EVENT,
    get: get,
    set: set,
    clear: clear,
    requestBrowser: requestBrowser,
    isValid: function (lat, lon) { return normalize(lat, lon, 'manual') !== null; },
    render: render
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
