/* Next meteor shower: countdown, moonlight, radiant altitude, optional clouds.
 *
 * Sky events come from Orbitly without coordinates. A saved location stays in
 * localStorage (see location.js) and is used only in this browser: radiant
 * altitude via the vendored astronomy-engine, and — when the peak is within
 * three days — cloud cover fetched directly from Open-Meteo. Coordinates are
 * never sent to Orbitly. Geolocation is never requested here.
 * The Sun's altitude only decides which hours are night. It is never shown.
 */
(function (root) {
  'use strict';

  var NIGHT_SUN = -6;
  var SAMPLE_MS = 15 * 60 * 1000;
  var CLOUD_WITHIN_DAYS = 3;
  var CACHE_MS = 60 * 60 * 1000;
  var CACHE_PREFIX = 'orbitly.meteo.';

  var MOON_KEY = { dark: 'meteor_moon_dark', some: 'meteor_moon_some', bright: 'meteor_moon_bright' };
  var CLOUD_KEY = { go: 'meteor_cloud_go', maybe: 'meteor_cloud_maybe', nogo: 'meteor_cloud_nogo' };

  var events = null;
  var cloudGen = 0;

  function tr(key) {
    var i18n = root.I18n;
    if (i18n && typeof i18n.t === 'function') return i18n.t.apply(null, arguments);
    return key;
  }

  function locale() {
    return root.I18n && root.I18n.lang ? root.I18n.lang : undefined;
  }

  /** Translated string, or '' when the catalogue has no entry for the key. */
  function label(key) {
    if (!key) return '';
    var value = tr(key);
    return value === key ? '' : value;
  }

  function readLocation() {
    if (root.OrbitlyLocation && typeof root.OrbitlyLocation.get === 'function') return root.OrbitlyLocation.get();
    return null;
  }

  /** ≤25 dark, 26–60 some moonlight, above 60 a bright Moon. */
  function moonlightBand(percent) {
    var n = Number(percent);
    if (!Number.isFinite(n)) return null;
    if (n <= 25) return 'dark';
    if (n <= 60) return 'some';
    return 'bright';
  }

  /** ≤30 go, 31–65 maybe, above 65 no-go. */
  function cloudVerdict(percent) {
    var n = Number(percent);
    if (!Number.isFinite(n)) return null;
    if (n <= 30) return 'go';
    if (n <= 65) return 'maybe';
    return 'nogo';
  }

  /** Latitude or longitude rounded to 0.1°, as a fixed one-decimal string. */
  function tenth(n) {
    var rounded = Math.round(Number(n) * 10) / 10;
    if (!Number.isFinite(rounded)) return null;
    var text = rounded.toFixed(1);
    return text === '-0.0' ? '0.0' : text;
  }

  function meteoKey(lat, lon, date) {
    var la = tenth(lat);
    var lo = tenth(lon);
    if (la == null || lo == null || !date) return null;
    return CACHE_PREFIX + la + '.' + lo + '.' + date;
  }

  function readCloudCache(storage, key, now) {
    if (!storage || !key) return null;
    try {
      var raw = storage.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.at !== 'number' || !parsed.data) return null;
      if (now - parsed.at >= CACHE_MS) return null;
      return parsed.data;
    } catch (e) {
      return null;
    }
  }

  function writeCloudCache(storage, key, data, now) {
    if (!storage || !key || !data) return;
    try {
      storage.setItem(key, JSON.stringify({ at: now, data: data }));
    } catch (e) {}
  }

  function utcDate(iso) {
    var parts = String(iso || '').split('-');
    if (parts.length !== 3) return null;
    var y = Number(parts[0]);
    var m = Number(parts[1]);
    var d = Number(parts[2]);
    if (!y || !m || !d) return null;
    return new Date(Date.UTC(y, m - 1, d));
  }

  function isoDate(date) {
    var y = date.getUTCFullYear();
    var m = String(date.getUTCMonth() + 1).padStart(2, '0');
    var d = String(date.getUTCDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  /**
   * The peak night is the night that ends on the UTC peak date:
   * Geminids on 14 Dec are "the night of 13 to 14 Dec".
   */
  function peakNightParts(iso) {
    var end = utcDate(iso);
    if (!end) return null;
    var start = new Date(end.getTime() - 86400000);
    return {
      startIso: isoDate(start),
      endIso: isoDate(end),
      startDay: start.getUTCDate(),
      endDay: end.getUTCDate(),
      startMonth: start.getUTCMonth(),
      endMonth: end.getUTCMonth(),
      startYear: start.getUTCFullYear(),
      endYear: end.getUTCFullYear(),
      sameMonth: start.getUTCMonth() === end.getUTCMonth() && start.getUTCFullYear() === end.getUTCFullYear()
    };
  }

  function monthShort(date) {
    return date.toLocaleDateString(locale(), { month: 'short', timeZone: 'UTC' });
  }

  function dayMonth(date) {
    return date.toLocaleDateString(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  function peakNightText(iso) {
    var parts = peakNightParts(iso);
    if (!parts) return '';
    var end = utcDate(parts.endIso);
    var start = utcDate(parts.startIso);
    if (parts.sameMonth) return tr('meteor_night_same', parts.startDay, parts.endDay, monthShort(end));
    return tr('meteor_night_span', dayMonth(start), dayMonth(end));
  }

  /** Mean solar midnight on the peak date, the middle of that peak night. */
  function solarMidnight(iso, lon) {
    var end = utcDate(iso);
    if (!end || !Number.isFinite(lon)) return null;
    return new Date(end.getTime() - lon * 4 * 60 * 1000);
  }

  function sunAltitude(Astronomy, when, observer) {
    var equ = Astronomy.Equator('Sun', when, observer, true, true);
    return Astronomy.Horizon(when, observer, equ.ra, equ.dec, 'normal').altitude;
  }

  function radiantAltitude(Astronomy, when, observer, raHours, decDeg) {
    return Astronomy.Horizon(when, observer, raHours, decDeg, 'normal').altitude;
  }

  /**
   * Dark interval around solar midnight. Bounds are internal.
   * Null when the Sun stays above the night line (no dark hours).
   */
  function nightWindow(Astronomy, observer, middle) {
    var dusk = Astronomy.SearchAltitude('Sun', observer, -1, middle, -1, NIGHT_SUN);
    var dawn = Astronomy.SearchAltitude('Sun', observer, +1, middle, 1, NIGHT_SUN);
    if (dusk && dawn && dusk.date.getTime() < dawn.date.getTime()) {
      return { start: dusk.date, end: dawn.date };
    }
    if (sunAltitude(Astronomy, middle, observer) < NIGHT_SUN) {
      return {
        start: new Date(middle.getTime() - 8 * 3600000),
        end: new Date(middle.getTime() + 8 * 3600000)
      };
    }
    return null;
  }

  /**
   * Radiant altitude through the night. `belowHorizon` means it never climbs
   * above the horizon while the sky is dark. No clock times are returned.
   */
  function radiantNight(Astronomy, lat, lon, raHours, decDeg, iso) {
    if (!Astronomy || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (!Number.isFinite(raHours) || !Number.isFinite(decDeg)) return null;
    var middle = solarMidnight(iso, lon);
    if (!middle) return null;
    var observer = new Astronomy.Observer(lat, lon, 0);
    var night = nightWindow(Astronomy, observer, middle);
    if (!night) return { noNight: true, belowHorizon: false, maxAlt: null, early: null, late: null, start: null, end: null };
    var max = -90;
    var early = null;
    var late = null;
    var count = 0;
    for (var t = night.start.getTime(); t <= night.end.getTime() && count < 200; t += SAMPLE_MS) {
      var alt = radiantAltitude(Astronomy, new Date(t), observer, raHours, decDeg);
      if (early == null) early = alt;
      late = alt;
      if (alt > max) max = alt;
      count++;
    }
    if (!count) return { noNight: true, belowHorizon: false, maxAlt: null, early: null, late: null, start: null, end: null };
    return {
      noNight: false,
      belowHorizon: max < 0,
      maxAlt: max,
      early: early,
      late: late,
      start: night.start,
      end: night.end
    };
  }

  function nextShower(list) {
    var best = null;
    (list || []).forEach(function (e) {
      if (!e || e.kind !== 'meteor_shower') return;
      if (typeof e.daysFromToday !== 'number' || e.daysFromToday < 0) return;
      if (!best || e.daysFromToday < best.daysFromToday) best = e;
    });
    return best;
  }

  function cloudEligible(shower) {
    return !!shower && typeof shower.daysFromToday === 'number'
      && shower.daysFromToday >= 0 && shower.daysFromToday <= CLOUD_WITHIN_DAYS;
  }

  function hourMs(stamp) {
    if (!stamp) return NaN;
    var text = String(stamp);
    if (text.indexOf('Z') === -1 && text.indexOf('+') === -1 && text.indexOf('-', 11) === -1) text += 'Z';
    return Date.parse(text);
  }

  /** Mean cloud cover for hourly samples that fall inside the night window. */
  function nightCloudAverage(times, covers, startMs, endMs) {
    if (!times || !covers || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
    var sum = 0;
    var n = 0;
    var limit = Math.min(times.length, covers.length);
    for (var i = 0; i < limit; i++) {
      var cover = Number(covers[i]);
      if (!Number.isFinite(cover)) continue;
      var ms = hourMs(times[i]);
      if (!Number.isFinite(ms) || ms < startMs || ms >= endMs) continue;
      sum += cover;
      n++;
    }
    return n ? sum / n : null;
  }

  function showerName(shower) {
    var named = label('shower_' + shower.key);
    return named || shower.name || '';
  }

  function countdownText(shower) {
    var days = shower.daysFromToday;
    if (days <= 0) return tr('meteor_peak_tonight');
    if (days === 1) return tr('meteor_peak_tomorrow');
    return tr('meteor_peak_in', showerName(shower), days);
  }

  function altToken(deg) {
    if (!Number.isFinite(deg) || deg < 0) return tr('meteor_alt_below');
    return tr('meteor_deg', Math.round(deg));
  }

  function altitudeText(track) {
    if (!track) return '';
    if (track.noNight) return tr('meteor_no_night');
    if (track.belowHorizon) return tr('meteor_below');
    return tr('meteor_alt', altToken(track.early), altToken(track.maxAlt), altToken(track.late));
  }

  function radiantText(shower) {
    var constellation = label('const_' + shower.radiantConstellation);
    var hint = label('meteor_view_' + shower.bestViewingHint);
    if (constellation && hint) return tr('meteor_radiant_view', constellation, hint);
    if (constellation) return tr('meteor_radiant', constellation);
    return hint;
  }

  function el(id) {
    return typeof document === 'undefined' ? null : document.getElementById(id);
  }

  function setText(node, text, hidden) {
    if (!node) return;
    node.textContent = text || '';
    node.hidden = !!hidden || !text;
  }

  function paintCloud(verdict) {
    var row = el('meteor-cloud');
    var attr = el('meteor-attr');
    if (!row) return;
    if (!verdict || !CLOUD_KEY[verdict]) {
      setText(row, '', true);
      if (attr) attr.hidden = true;
      row.removeAttribute('data-verdict');
      return;
    }
    setText(row, tr('meteor_cloud', tr(CLOUD_KEY[verdict])), false);
    row.setAttribute('data-verdict', verdict);
    if (attr) {
      attr.textContent = tr('meteor_wx_attr');
      attr.hidden = false;
    }
  }

  /**
   * Tells alerts.js about tonight's shower once the cloud check (if any) has
   * finished. {@code cloud} is go / maybe / nogo, or null when unknown.
   */
  function announce(shower, cloud) {
    if (typeof document === 'undefined' || typeof CustomEvent !== 'function') return;
    document.dispatchEvent(new CustomEvent('orbitly:meteor-outlook', {
      detail: { shower: shower || null, name: shower ? showerName(shower) : '', cloud: cloud || null }
    }));
  }

  function paint(shower, loc) {
    var panel = el('meteor-panel');
    if (!panel) return;
    if (!shower) {
      panel.hidden = true;
      panel.removeAttribute('data-zhr');
      announce(null, null);
      return;
    }
    panel.hidden = false;
    if (shower.zhr) panel.setAttribute('data-zhr', String(shower.zhr));
    else panel.removeAttribute('data-zhr');
    var days = shower.daysFromToday;
    var name = el('meteor-name');
    if (name) {
      name.textContent = showerName(shower);
      name.hidden = days > 1;
    }
    setText(el('meteor-chip'), countdownText(shower), false);
    var band = moonlightBand(shower.moonLitPercent);
    var moon = el('meteor-moon');
    if (moon) {
      if (!band) {
        moon.hidden = true;
        moon.removeAttribute('data-moon');
      } else {
        moon.textContent = tr(MOON_KEY[band]);
        moon.hidden = false;
        moon.setAttribute('data-moon', band);
      }
    }
    setText(el('meteor-night'), peakNightText(shower.date), false);
    setText(el('meteor-radiant'), radiantText(shower), false);
    setText(el('meteor-zhr'), tr('meteor_zhr_note'), false);

    var alt = el('meteor-alt');
    var noloc = el('meteor-noloc');
    var track = null;
    if (!loc || !root.Astronomy) {
      setText(alt, '', true);
      setText(noloc, tr('meteor_noloc'), false);
      paintCloud(null);
      cloudGen++;
      announce(shower, null);
      return;
    }
    setText(noloc, '', true);
    try {
      track = radiantNight(root.Astronomy, loc.lat, loc.lon, Number(shower.radiantRaHours), Number(shower.radiantDecDeg), shower.date);
    } catch (e) {
      track = null;
    }
    var altLine = altitudeText(track);
    setText(alt, altLine, !altLine);
    if (alt && altLine) alt.setAttribute('data-horizon', track && track.belowHorizon ? 'below' : 'up');

    paintCloud(null);
    if (!cloudEligible(shower) || !track || track.noNight || !track.start || !track.end) {
      cloudGen++;
      announce(shower, null);
      return;
    }
    loadCloud(++cloudGen, loc, shower, track.start.getTime(), track.end.getTime());
  }

  function applyCloud(gen, hourly, startMs, endMs, shower) {
    if (gen !== cloudGen) return;
    var average = hourly && hourly.time && hourly.cloud_cover
      ? nightCloudAverage(hourly.time, hourly.cloud_cover, startMs, endMs)
      : null;
    var verdict = cloudVerdict(average);
    paintCloud(verdict);
    announce(shower, verdict);
  }

  function loadCloud(gen, loc, shower, startMs, endMs) {
    // The desktop app does not send coordinates to Open-Meteo. No cloud verdict.
    paintCloud(null);
    announce(shower, null);
  }

  function render() {
    paint(nextShower(events), readLocation());
  }

  function loadEvents() {
    if (typeof fetch !== 'function') return;
    fetch('/api/sky-events?count=16').then(function (res) {
      if (!res || !res.ok) return null;
      return res.json();
    }).then(function (data) {
      if (!data) return;
      events = data;
      render();
    }).catch(function () {});
  }

  function boot() {
    if (!el('meteor-panel')) return;
    root.addEventListener('orbitly:location-changed', render);
    if (typeof document !== 'undefined') document.addEventListener('orbitly:translated', render);
    loadEvents();
  }

  var api = {
    moonlightBand: moonlightBand,
    cloudVerdict: cloudVerdict,
    tenth: tenth,
    meteoKey: meteoKey,
    readCloudCache: readCloudCache,
    writeCloudCache: writeCloudCache,
    peakNightParts: peakNightParts,
    peakNightText: peakNightText,
    radiantNight: radiantNight,
    nightCloudAverage: nightCloudAverage,
    nextShower: nextShower,
    cloudEligible: cloudEligible,
    altitudeText: altitudeText,
    countdownText: countdownText,
    render: render
  };

  root.OrbitlyMeteors = api;
  if (typeof module === 'object' && module.exports && typeof document === 'undefined') module.exports = api;

  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
