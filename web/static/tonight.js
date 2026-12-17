/* Tonight: planets and the Moon, calculated in the browser.
 *
 * A saved location stays in localStorage (see location.js). Nothing in this file
 * calls the network, and coordinates are never put in a URL or a request.
 * The Sun's altitude is only an internal darkness check and is never shown.
 */
(function () {
  'use strict';

  var MAIN = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'];
  var EXTRA = ['Uranus', 'Neptune'];
  var PLANET_KEY = {
    Mercury: 'planet_mercury',
    Venus: 'planet_venus',
    Mars: 'planet_mars',
    Jupiter: 'planet_jupiter',
    Saturn: 'planet_saturn',
    Uranus: 'planet_uranus',
    Neptune: 'planet_neptune'
  };
  var TAG_KEY = {
    evening: 'tonight_evening',
    morning: 'tonight_morning',
    hidden: 'tonight_none'
  };

  /** Apparent altitude above which a body counts as up in a dark sky. */
  var VISIBLE_ALT = 5;
  /** Sun this far below the horizon means the sky is dark enough. */
  var NIGHT_SUN = -6;
  /** A visible body whose best altitude stays under this is flagged low. */
  var LOW_ALT = 10;
  /** Without a location, closer to the Sun than this is lost in the glare. */
  var GLARE_DEG = 10;
  /** Device clock vs longitude, past this, times may belong to another zone. */
  var ZONE_MISMATCH_MIN = 90;
  var SAMPLE_MS = 5 * 60 * 1000;

  var extraOpen = false;
  var timer = null;
  var lastRender = null;

  function tr(key) {
    if (window.I18n && typeof I18n.t === 'function') return I18n.t.apply(null, arguments);
    return key;
  }

  function locale() {
    return window.I18n && I18n.lang ? I18n.lang : undefined;
  }

  function readLocation() {
    if (window.OrbitlyLocation && typeof OrbitlyLocation.get === 'function') return OrbitlyLocation.get();
    return null;
  }

  function altitude(body, when, observer) {
    var equ = Astronomy.Equator(body, when, observer, true, true);
    return Astronomy.Horizon(when, observer, equ.ra, equ.dec, 'normal').altitude;
  }

  /**
   * Dark interval that contains `when`, or the next one when the Sun is still up.
   * Bounds come from the Sun crossing −6°. Times are not shown in the card.
   * Returns null when the Sun does not reach that altitude (polar day).
   */
  function nightWindow(observer, when) {
    var prevDusk = Astronomy.SearchAltitude('Sun', observer, -1, when, -2, NIGHT_SUN);
    var nextDawn = Astronomy.SearchAltitude('Sun', observer, +1, when, 2, NIGHT_SUN);
    var nextDusk = Astronomy.SearchAltitude('Sun', observer, -1, when, 2, NIGHT_SUN);
    if (prevDusk && nextDawn && prevDusk.date < nextDawn.date && nextDawn.date > when) {
      if (!nextDusk || nextDusk.date > nextDawn.date) {
        return { start: prevDusk.date, end: nextDawn.date };
      }
    }
    if (!nextDusk) {
      if (altitude('Sun', when, observer) < NIGHT_SUN) {
        return {
          start: new Date(when.getTime() - 12 * 3600000),
          end: new Date(when.getTime() + 12 * 3600000)
        };
      }
      return null;
    }
    var dawnAfter = Astronomy.SearchAltitude('Sun', observer, +1, nextDusk.date, 2, NIGHT_SUN);
    var end = dawnAfter ? dawnAfter.date : new Date(nextDusk.date.getTime() + 24 * 3600000);
    return { start: nextDusk.date, end: end };
  }

  function sunSamples(observer, night) {
    var out = [];
    var t = night.start.getTime();
    var end = night.end.getTime();
    var n = 0;
    while (t <= end && n < 600) {
      var when = new Date(t);
      out.push({ when: when, sun: altitude('Sun', when, observer) });
      t += SAMPLE_MS;
      n++;
    }
    return out;
  }

  function skyContext(loc, when) {
    var ctx = { when: when, observer: null, samples: null };
    if (!loc || !window.Astronomy) return ctx;
    ctx.observer = new Astronomy.Observer(loc.lat, loc.lon, 0);
    var night = nightWindow(ctx.observer, when);
    ctx.samples = night ? sunSamples(ctx.observer, night) : [];
    return ctx;
  }

  /** East of the Sun (sets later) is evening; west of the Sun is morning. */
  function sideOfSun(body, when) {
    var separation = Astronomy.AngleFromSun(body, when);
    var lon = Astronomy.PairLongitude(body, 'Sun', when);
    return { separation: separation, side: lon > 180 ? 'morning' : 'evening' };
  }

  function polarState(body, observer, when, altNow) {
    var rise = Astronomy.SearchRiseSet(body, observer, +1, when, 2);
    var set = Astronomy.SearchRiseSet(body, observer, -1, when, 2);
    if (rise || set) return null;
    return altNow > 0 ? 'always' : 'never';
  }

  function planetFacts(body, ctx) {
    var when = ctx.when;
    var el = sideOfSun(body, when);
    var illum = Astronomy.Illumination(body, when);
    var facts = {
      tag: el.separation < GLARE_DEG ? 'hidden' : el.side,
      altitude: null,
      peak: null,
      low: false,
      mag: illum.mag,
      elongation: el.separation,
      polar: null
    };
    if (!ctx.observer) return facts;

    var alt = altitude(body, when, ctx.observer);
    var polar = polarState(body, ctx.observer, when, alt);
    var visible = false;
    var peak = null;
    if (polar !== 'never' && ctx.samples) {
      for (var i = 0; i < ctx.samples.length; i++) {
        if (ctx.samples[i].sun >= NIGHT_SUN) continue;
        var bodyAlt = altitude(body, ctx.samples[i].when, ctx.observer);
        if (bodyAlt > VISIBLE_ALT) {
          visible = true;
          if (peak == null || bodyAlt > peak) peak = bodyAlt;
        }
      }
    }
    facts.altitude = alt;
    facts.peak = peak;
    facts.polar = polar;
    facts.tag = visible ? el.side : 'hidden';
    // Low means the body stays under 10° while it is actually visible, not that
    // it happens to be near the horizon at this minute.
    facts.low = visible && peak != null && peak < LOW_ALT;
    return facts;
  }

  function phaseKey(deg) {
    var d = ((deg % 360) + 360) % 360;
    if (d < 22.5 || d >= 337.5) return 'phase_new_moon';
    if (d < 67.5) return 'phase_waxing_crescent';
    if (d < 112.5) return 'phase_first_quarter';
    if (d < 157.5) return 'phase_waxing_gibbous';
    if (d < 202.5) return 'phase_full_moon';
    if (d < 247.5) return 'phase_waning_gibbous';
    if (d < 292.5) return 'phase_last_quarter';
    return 'phase_waning_crescent';
  }

  function moonFacts(ctx) {
    var when = ctx.when;
    var phase = Astronomy.MoonPhase(when);
    var illum = Astronomy.Illumination('Moon', when);
    var facts = {
      phaseKey: phaseKey(phase),
      illumination: illum.phase_fraction * 100,
      rise: null,
      set: null,
      polar: null,
      altitude: null
    };
    if (!ctx.observer) return facts;
    var rise = Astronomy.SearchRiseSet('Moon', ctx.observer, +1, when, 2);
    var set = Astronomy.SearchRiseSet('Moon', ctx.observer, -1, when, 2);
    if (!rise) rise = Astronomy.SearchRiseSet('Moon', ctx.observer, +1, when, 35);
    if (!set) set = Astronomy.SearchRiseSet('Moon', ctx.observer, -1, when, 35);
    var alt = altitude('Moon', when, ctx.observer);
    facts.altitude = alt;
    facts.rise = rise ? rise.date : null;
    facts.set = set ? set.date : null;
    if (!facts.rise && !facts.set) facts.polar = alt > 0 ? 'always' : 'never';
    return facts;
  }

  /** Manual coordinates whose solar time disagrees with the device clock. */
  function zoneMismatch(loc, when) {
    if (!loc || loc.source !== 'manual') return false;
    var at = when || new Date();
    var solarMin = loc.lon * 4;
    var deviceMin = -at.getTimezoneOffset();
    return Math.abs(solarMin - deviceMin) > ZONE_MISMATCH_MIN;
  }

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function formatWhen(date, now) {
    var time = date.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    if (sameDay(date, now)) return time;
    var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (sameDay(date, tomorrow)) return tr('tonight_time_date', time, tr('days_tomorrow'));
    var day = date.toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
    return tr('tonight_time_date', time, day);
  }

  function span(className, text) {
    var node = document.createElement('span');
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function clear(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function planetRow(body, facts) {
    var li = document.createElement('li');
    li.className = 'tonight-row';
    li.setAttribute('data-body', body);
    li.setAttribute('data-tag', facts.tag);
    if (facts.low) li.setAttribute('data-low', 'true');

    var meta = span('tonight-meta');
    if (facts.polar === 'never') {
      meta.appendChild(span('tonight-polar', tr('tonight_never')));
    } else if (facts.altitude != null && isFinite(facts.altitude)) {
      var alt = span('tonight-alt', tr('tonight_alt', facts.altitude));
      if (facts.altitude < 0) alt.classList.add('is-down');
      meta.appendChild(alt);
    }
    if (isFinite(facts.mag)) meta.appendChild(span('tonight-mag', tr('tonight_mag', facts.mag)));
    var tag = span('tonight-tag', tr(TAG_KEY[facts.tag] || TAG_KEY.hidden));
    tag.setAttribute('data-tag', facts.tag);
    meta.appendChild(tag);
    if (facts.polar === 'always') meta.appendChild(span('tonight-polar', tr('tonight_always')));
    if (facts.low) {
      var low = span('tonight-low', tr('tonight_low'));
      low.title = tr('tonight_low_title');
      meta.appendChild(low);
    }

    li.appendChild(span('tonight-name', tr(PLANET_KEY[body])));
    li.appendChild(meta);
    li.tabIndex = 0;
    li.setAttribute('role', 'button');
    li.setAttribute('aria-pressed', 'false');
    li.addEventListener('click', function () { focusBody(body); });
    li.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      focusBody(body);
    });
    return li;
  }

  function focusBody(body) {
    if (rootTonight() && typeof rootTonight().focus === 'function') rootTonight().focus(body);
  }

  function rootTonight() {
    return window.OrbitlyTonightSky;
  }

  function trackBody(body, kind, ctx) {
    var facts = kind === 'moon' ? moonFacts(ctx) : planetFacts(body, ctx);
    var points = [];
    if (ctx.samples && ctx.observer) {
      for (var i = 0; i < ctx.samples.length; i += 3) {
        points.push(samplePoint(body, kind, ctx.samples[i].when, ctx.observer));
      }
      var last = ctx.samples[ctx.samples.length - 1];
      if (!points.length || points[points.length - 1].t !== last.when.getTime()) {
        points.push(samplePoint(body, kind, last.when, ctx.observer));
      }
    }
    return {
      id: body,
      kind: kind,
      label: tr(kind === 'moon' ? 'tonight_moon' : PLANET_KEY[body]),
      mag: facts.mag,
      points: points
    };
  }

  function samplePoint(body, kind, when, observer) {
    var point = { t: when.getTime(), alt: altitude(body, when, observer) };
    if (kind === 'moon') {
      point.illum = Astronomy.Illumination('Moon', when).phase_fraction * 100;
      point.phase = Astronomy.MoonPhase(when);
    }
    return point;
  }

  function buildBriefing(ctx) {
    if (!ctx.samples || !ctx.samples.length || !window.OrbitlyTonightSky) return null;
    var tracks = [];
    MAIN.concat(EXTRA).forEach(function (body) { tracks.push(trackBody(body, 'planet', ctx)); });
    tracks.push(trackBody('Moon', 'moon', ctx));
    return {
      start: ctx.samples[0].when.getTime(),
      end: ctx.samples[ctx.samples.length - 1].when.getTime(),
      sun: ctx.samples.map(function (sample) { return { t: sample.when.getTime(), sun: sample.sun }; }),
      tracks: tracks
    };
  }

  function fillList(list, bodies, ctx) {
    if (!list) return;
    clear(list);
    for (var i = 0; i < bodies.length; i++) {
      list.appendChild(planetRow(bodies[i], planetFacts(bodies[i], ctx)));
    }
  }

  function moonTimeLine(facts, now) {
    if (facts.polar === 'always') return tr('tonight_always');
    if (facts.polar === 'never') return tr('tonight_never');
    var events = [];
    if (facts.rise) events.push({ t: facts.rise.getTime(), text: tr('tonight_rises', formatWhen(facts.rise, now)) });
    else events.push({ t: Infinity, text: facts.altitude > 0 ? tr('tonight_always') : tr('tonight_never') });
    if (facts.set) events.push({ t: facts.set.getTime(), text: tr('tonight_sets', formatWhen(facts.set, now)) });
    else events.push({ t: Infinity, text: facts.altitude > 0 ? tr('tonight_always') : tr('tonight_never') });
    events.sort(function (a, b) { return a.t - b.t; });
    return events[0].text + ' · ' + events[1].text;
  }

  function paintMoon(ctx) {
    var box = document.getElementById('tonight-moon');
    if (!box) return;
    var facts = moonFacts(ctx);
    clear(box);
    var row = document.createElement('div');
    row.className = 'tonight-row tonight-moon-row';
    row.setAttribute('data-body', 'Moon');
    row.setAttribute('data-phase', facts.phaseKey);
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.setAttribute('aria-pressed', 'false');
    row.addEventListener('click', function () { focusBody('Moon'); });
    row.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      focusBody('Moon');
    });
    var meta = span('tonight-meta');
    meta.appendChild(span('tonight-phase', tr('tonight_phase', tr(facts.phaseKey), facts.illumination)));
    row.appendChild(span('tonight-name', tr('tonight_moon')));
    row.appendChild(meta);
    box.appendChild(row);
    var times = document.createElement('p');
    times.className = 'tonight-moon-times';
    if (ctx.observer) times.textContent = moonTimeLine(facts, ctx.when);
    else times.hidden = true;
    box.appendChild(times);
  }

  function setMore(open) {
    extraOpen = !!open;
    var extra = document.getElementById('tonight-extra');
    var btn = document.getElementById('tonight-more');
    if (extra) extra.hidden = !extraOpen;
    if (!btn) return;
    btn.setAttribute('aria-expanded', extraOpen ? 'true' : 'false');
    var label = btn.querySelector('span');
    var key = extraOpen ? 'tonight_less' : 'tonight_more';
    if (label) {
      label.setAttribute('data-i18n', key);
      label.textContent = tr(key);
    }
  }

  function paint(when) {
    var loc = readLocation();
    var ctx = skyContext(loc, when);
    fillList(document.getElementById('tonight-planets'), MAIN, ctx);
    fillList(document.getElementById('tonight-extra'), EXTRA, ctx);
    paintMoon(ctx);
    if (window.OrbitlyTonightSky && typeof OrbitlyTonightSky.setScene === 'function') {
      OrbitlyTonightSky.setScene(buildBriefing(ctx));
    }
    var prompt = document.getElementById('tonight-prompt');
    if (prompt) prompt.hidden = !!loc;
    var note = document.getElementById('tonight-tz');
    if (note) note.hidden = !zoneMismatch(loc, when);
    setMore(extraOpen);
    lastRender = new Date();
  }

  function render() {
    if (!document.getElementById('card-tonight') || !window.Astronomy) return;
    paint(new Date());
  }

  function delayUntilNext() {
    var now = new Date();
    var nextHour = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0, 3, 0);
    var midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 3, 0);
    var at = Math.min(nextHour.getTime(), midnight.getTime());
    return Math.max(1000, at - now.getTime());
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      render();
      schedule();
    }, delayUntilNext());
  }

  function onVisible() {
    if (document.visibilityState !== 'visible' || !lastRender) return;
    var now = new Date();
    var crossed = now.getFullYear() !== lastRender.getFullYear()
      || now.getMonth() !== lastRender.getMonth()
      || now.getDate() !== lastRender.getDate();
    if (crossed || now.getTime() - lastRender.getTime() > 55 * 60 * 1000) {
      render();
      schedule();
    }
  }

  function openLocationSettings(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    var menu = document.getElementById('menu-dropdown');
    var menuBtn = document.getElementById('menu-btn');
    if (menu && menu.hidden && menuBtn) menuBtn.click();
    var section = document.getElementById('location-setting');
    if (section && section.scrollIntoView) section.scrollIntoView({ block: 'nearest' });
    var use = document.getElementById('location-use');
    if (use && use.focus) use.focus();
  }

  function boot() {
    if (!document.getElementById('card-tonight')) return;
    var more = document.getElementById('tonight-more');
    if (more) more.addEventListener('click', function () { setMore(!extraOpen); });
    var locBtn = document.getElementById('tonight-location');
    if (locBtn) locBtn.addEventListener('click', openLocationSettings);
    window.addEventListener('orbitly:location-changed', function () { render(); });
    document.addEventListener('orbitly:tonight-focus', function (event) {
      var id = event.detail && event.detail.id;
      if (EXTRA.indexOf(id) >= 0) setMore(true);
    });
    // app.js dispatches this on document, and the event does not bubble.
    document.addEventListener('orbitly:translated', function () { render(); });
    document.addEventListener('visibilitychange', onVisible);
    render();
    schedule();
  }

  window.OrbitlyTonight = {
    render: render,
    skyContext: skyContext,
    planetFacts: planetFacts,
    moonFacts: moonFacts,
    zoneMismatch: zoneMismatch,
    phaseKey: phaseKey,
    openLocationSettings: openLocationSettings
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
