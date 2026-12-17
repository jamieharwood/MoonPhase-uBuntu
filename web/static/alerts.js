/* Meteor-peak and satellite-pass notifications, decided in this browser.
 *
 * Both use what the page has already worked out: meteors.js reports tonight's
 * shower once its moonlight and (with a saved location) cloud check is done,
 * and passes.js reports the passes it predicted for the saved location.
 * Nothing here calls the network or sends coordinates anywhere. Notifications
 * only fire while the dashboard is open, after the reader has allowed them,
 * and each shower night or pass is announced once.
 */
(function (root) {
  'use strict';

  var PREFS_KEY = 'orbitly.notify-prefs';
  var METEOR_KEY = 'orbitly.notified-meteor';
  var PASS_KEY = 'orbitly.notified-passes';

  /** Announce a pass this many minutes before it rises. */
  var PASS_LEAD_MIN = 15;
  /** Only passes that climb this high are worth a notification. */
  var PASS_MIN_EL = 30;
  /** Forget announced passes this long after they rose. */
  var PASS_MEMORY_MS = 6 * 60 * 60 * 1000;
  var CHECK_MS = 60 * 1000;

  var DEFAULT_PREFS = { meteors: true, passes: true };

  function tr(key) {
    var i18n = root.I18n;
    if (i18n && typeof i18n.t === 'function') return i18n.t.apply(null, arguments);
    return key;
  }

  // ── Decisions (no DOM, tested from src/test/js/alerts.test.mjs) ───────────

  /**
   * The shower night to announce, or null. Only on the peak night itself, and not
   * when the cloud forecast for that night is a no-go. A shower night already
   * announced (same id) is not repeated.
   */
  function meteorAlert(outlook, notifiedId) {
    if (!outlook || !outlook.shower) return null;
    var shower = outlook.shower;
    if (shower.daysFromToday !== 0) return null;
    if (outlook.cloud === 'nogo') return null;
    var id = String(shower.key || shower.name || '') + ':' + String(shower.date || '');
    if (id === notifiedId) return null;
    return {
      id: id,
      name: outlook.name || shower.name || '',
      zhr: Number(shower.zhr) || 0,
      moonLit: Number.isFinite(Number(shower.moonLitPercent)) ? Number(shower.moonLitPercent) : null,
      cloud: outlook.cloud === 'go' || outlook.cloud === 'maybe' ? outlook.cloud : null
    };
  }

  function passId(pass) {
    var start = pass.start instanceof Date ? pass.start.getTime() : Number(pass.start);
    return String(pass.key) + ':' + Math.round(start / 60000);
  }

  /**
   * Passes to announce now: visible (sunlit craft, dark sky), at least
   * {@link PASS_MIN_EL}° high, rising within the next {@link PASS_LEAD_MIN}
   * minutes, and not announced before.
   */
  function passAlerts(passes, nowMs, notifiedIds) {
    var seen = {};
    (notifiedIds || []).forEach(function (id) { seen[id] = true; });
    var out = [];
    (passes || []).forEach(function (pass) {
      if (!pass || !pass.visible || !(pass.maxEl >= PASS_MIN_EL)) return;
      var start = pass.start instanceof Date ? pass.start.getTime() : Number(pass.start);
      if (!Number.isFinite(start)) return;
      var ahead = start - nowMs;
      if (ahead <= 0 || ahead > PASS_LEAD_MIN * 60000) return;
      var id = passId(pass);
      if (seen[id]) return;
      seen[id] = true;
      out.push({ id: id, pass: pass, minutes: Math.max(1, Math.round(ahead / 60000)) });
    });
    out.sort(function (a, b) { return a.pass.start - b.pass.start; });
    return out;
  }

  /** Announced pass ids still worth remembering (rose less than six hours ago). */
  function prunePassIds(ids, nowMs) {
    return (ids || []).filter(function (id) {
      var minute = Number(String(id).split(':').pop());
      return Number.isFinite(minute) && minute * 60000 > nowMs - PASS_MEMORY_MS;
    });
  }

  function normalizePrefs(value) {
    var prefs = { meteors: DEFAULT_PREFS.meteors, passes: DEFAULT_PREFS.passes };
    if (value && typeof value === 'object') {
      if (typeof value.meteors === 'boolean') prefs.meteors = value.meteors;
      if (typeof value.passes === 'boolean') prefs.passes = value.passes;
    }
    return prefs;
  }

  // ── Browser wiring ────────────────────────────────────────────────────────

  var lastOutlook = null;
  var lastPasses = [];

  function storage() {
    try { return root.localStorage || null; } catch (e) { return null; }
  }

  function readJson(key, fallback) {
    var store = storage();
    if (!store) return fallback;
    try {
      var text = store.getItem(key);
      return text == null ? fallback : JSON.parse(text);
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    var store = storage();
    if (!store) return;
    try { store.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function prefs() { return normalizePrefs(readJson(PREFS_KEY, null)); }

  function allowed() {
    return typeof root.Notification === 'function' && root.Notification.permission === 'granted';
  }

  function show(title, body, tag) {
    try {
      new root.Notification(title, { body: body, icon: '/icon-192.png', tag: tag });
    } catch (e) {}
  }

  function checkMeteors() {
    if (!allowed() || !prefs().meteors) return;
    var alert = meteorAlert(lastOutlook, readJson(METEOR_KEY, ''));
    if (!alert) return;
    writeJson(METEOR_KEY, alert.id);
    var body = tr('notif_meteor_body', alert.zhr);
    if (alert.moonLit != null) body += ' · ' + tr('notif_meteor_moon', alert.moonLit);
    if (alert.cloud === 'go') body += ' · ' + tr('notif_meteor_clear');
    else if (alert.cloud === 'maybe') body += ' · ' + tr('notif_meteor_maybe');
    show(tr('notif_meteor_title', alert.name), body, 'meteor-' + alert.id);
  }

  function clock(date) {
    var lang = root.I18n && root.I18n.lang;
    try {
      return date.toLocaleTimeString(lang || undefined, { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return date.toLocaleTimeString();
    }
  }

  function checkPasses() {
    if (!allowed() || !prefs().passes) return;
    var now = Date.now();
    var notified = prunePassIds(readJson(PASS_KEY, []), now);
    var due = passAlerts(lastPasses, now, notified);
    if (!due.length) return;
    due.forEach(function (item) {
      var pass = item.pass;
      var start = pass.start instanceof Date ? pass.start : new Date(pass.start);
      notified.push(item.id);
      show(tr('notif_pass_title', tr('sat_' + pass.key), item.minutes),
        tr('notif_pass_body', clock(start), Math.round(pass.maxEl), tr(pass.riseKey), tr(pass.setKey)),
        'pass-' + item.id);
    });
    writeJson(PASS_KEY, notified);
  }

  function paintSwitches() {
    var current = prefs();
    var doc = root.document;
    if (!doc || !doc.querySelectorAll) return;
    doc.querySelectorAll('.switch[data-notify]').forEach(function (sw) {
      var on = !!current[sw.getAttribute('data-notify')];
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function boot() {
    var doc = root.document;
    doc.querySelectorAll('.switch[data-notify]').forEach(function (sw) {
      sw.addEventListener('click', function () {
        var key = sw.getAttribute('data-notify');
        var next = prefs();
        next[key] = !next[key];
        writeJson(PREFS_KEY, next);
        paintSwitches();
        if (key === 'meteors') checkMeteors();
        else checkPasses();
      });
    });
    paintSwitches();
    doc.addEventListener('orbitly:meteor-outlook', function (event) {
      lastOutlook = event.detail || null;
      checkMeteors();
    });
    doc.addEventListener('orbitly:passes', function (event) {
      lastPasses = (event.detail && event.detail.passes) || [];
      checkPasses();
    });
    // Permission can be granted after the data arrived; look again then and each minute.
    doc.addEventListener('orbitly:notify-permission', function () {
      checkMeteors();
      checkPasses();
    });
    root.setInterval(function () {
      checkMeteors();
      checkPasses();
    }, CHECK_MS);
  }

  var api = {
    PASS_LEAD_MIN: PASS_LEAD_MIN,
    PASS_MIN_EL: PASS_MIN_EL,
    meteorAlert: meteorAlert,
    passAlerts: passAlerts,
    passId: passId,
    prunePassIds: prunePassIds,
    normalizePrefs: normalizePrefs
  };

  root.OrbitlyAlerts = api;
  if (typeof module === 'object' && module.exports && typeof document === 'undefined') module.exports = api;

  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
