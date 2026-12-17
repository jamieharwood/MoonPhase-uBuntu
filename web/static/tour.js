/* Guided tour / attract mode.
 *
 * Steps through the visible showcase cards, maximized, with a caption taken
 * from whatever that card has already drawn. Hidden layout cards and feeds
 * with nothing to show are skipped. Escape or Exit puts the dashboard back
 * the way it was, including a card the reader had already maximized.
 */
(function () {
  'use strict';

  var STOP_ORDER = [
    'card-moon',
    'card-radiant',
    'card-tides',
    'card-solar',
    'swx',
    'card-passes',
    'card-near',
    'card-asteroids',
    'card-comets',
    'card-launches',
    'card-events'
  ];
  var DWELL_MS = [10000, 12000, 15000, 20000];
  var DEFAULT_DWELL_MS = 12000;
  var TITLE_KEYS = {
    'card-moon': 'tour_stop_moon',
    'card-tides': 'tour_stop_tides',
    'card-radiant': 'tour_stop_radiant',
    'card-sky': 'tour_stop_sky',
    'card-solar': 'tour_stop_solar',
    'swx': 'tour_stop_aurora',
    'card-passes': 'tour_stop_passes',
    'card-near': 'tour_stop_near',
    'card-asteroids': 'tour_stop_asteroids',
    'card-comets': 'tour_stop_comets',
    'card-launches': 'tour_stop_launches',
    'card-events': 'tour_stop_events'
  };
  var BLANK = { '': true, '—': true, '-': true, '–': true, '−': true };

  function clean(value) {
    var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    return BLANK[text] ? '' : text;
  }

  function call(translate, key, arg) {
    if (typeof translate !== 'function') return key;
    if (arguments.length < 3) return translate(key);
    return translate(key, arg);
  }

  function joinParts(parts) {
    return parts.map(clean).filter(Boolean).join(' · ');
  }

  function normalizeDwell(ms) {
    var n = Number(ms);
    for (var i = 0; i < DWELL_MS.length; i++) {
      if (DWELL_MS[i] === n) return DWELL_MS[i];
    }
    return DEFAULT_DWELL_MS;
  }

  function order() {
    return STOP_ORDER.slice();
  }

  function visibleStops(list, hidden) {
    var skip = {};
    (hidden || []).forEach(function (id) {
      if (typeof id === 'string' && id) skip[id] = true;
    });
    var source = list && list.length ? list : STOP_ORDER;
    var seen = {};
    var out = [];
    source.forEach(function (id) {
      if (typeof id !== 'string' || !id || seen[id] || skip[id]) return;
      seen[id] = true;
      out.push(id);
    });
    return out;
  }

  function layoutHidden(node) {
    return !!(node && node.classList && typeof node.classList.contains === 'function'
      && node.classList.contains('is-layout-hidden'));
  }

  function stopsFromCards(nodes) {
    var present = {};
    var hidden = [];
    (nodes || []).forEach(function (node) {
      if (!node || typeof node.id !== 'string' || !node.id) return;
      present[node.id] = true;
      if (node.hidden || layoutHidden(node)) hidden.push(node.id);
    });
    return visibleStops(STOP_ORDER, hidden).filter(function (id) { return present[id]; });
  }

  function tideFromPhase(phase) {
    var p = clean(phase).toLowerCase();
    if (!p) return '';
    if (p === 'new moon' || p === 'full moon') return 'spring';
    if (p.indexOf('quarter') !== -1) return 'neap';
    if (p.indexOf('crescent') !== -1 || p.indexOf('gibbous') !== -1) return 'mid';
    return '';
  }

  function wantsMotion(id) {
    return id === 'card-moon' || id === 'card-tides' || id === 'card-radiant' || id === 'card-solar';
  }

  function textOf(doc, id) {
    if (!doc || typeof doc.getElementById !== 'function') return '';
    var el = doc.getElementById(id);
    return el ? el.textContent || '' : '';
  }

  function attrOf(doc, id, name) {
    if (!doc || typeof doc.getElementById !== 'function') return '';
    var el = doc.getElementById(id);
    if (!el || typeof el.getAttribute !== 'function') return '';
    return el.getAttribute(name) || '';
  }

  function queryText(doc, selector) {
    if (!doc || typeof doc.querySelector !== 'function') return '';
    var el = doc.querySelector(selector);
    return el ? el.textContent || '' : '';
  }

  function collectReading(doc) {
    var panel = doc && typeof doc.getElementById === 'function' ? doc.getElementById('meteor-panel') : null;
    var hideMeteor = !panel || !!panel.hidden;
    var radiant = doc && typeof doc.getElementById === 'function' ? doc.getElementById('radiant-detail') : null;
    var hideRadiant = !radiant || !!radiant.hidden;
    return {
      moonIllumination: textOf(doc, 'moon-illumination'),
      phaseName: textOf(doc, 'moon-phase-name'),
      phaseKey: attrOf(doc, 'moon-phase-name', 'data-phase'),
      meteorName: hideMeteor ? '' : textOf(doc, 'meteor-name'),
      meteorWhen: hideMeteor ? '' : textOf(doc, 'meteor-chip'),
      meteorRadiant: hideMeteor ? '' : textOf(doc, 'meteor-radiant'),
      meteorZhr: hideMeteor ? '' : (panel && panel.getAttribute ? panel.getAttribute('data-zhr') || '' : ''),
      tideRegime: textOf(doc, 'tides-regime'),
      tideIndex: textOf(doc, 'tides-index'),
      radiantName: hideRadiant ? '' : textOf(doc, 'radiant-name'),
      radiantFacts: hideRadiant ? '' : textOf(doc, 'radiant-facts'),
      radiantConstellation: hideRadiant ? '' : textOf(doc, 'radiant-constellation'),
      orreryDate: textOf(doc, 'orrery-date'),
      solarEarth: textOf(doc, 'dist-sun'),
      solarLight: textOf(doc, 'light-sun'),
      auroraKp: textOf(doc, 'earth-aurora'),
      auroraScale: textOf(doc, 'swx-g'),
      issAltitude: textOf(doc, 'leo-iss'),
      passesName: queryText(doc, '#passes-list .passes-name'),
      passesWhen: queryText(doc, '#passes-list .passes-when'),
      asteroidName: queryText(doc, '#asteroid-list .small-body-name'),
      asteroidWhen: queryText(doc, '#asteroid-list .small-body-when'),
      asteroidMeta: queryText(doc, '#asteroid-list .small-body-chip'),
      cometName: queryText(doc, '#comet-list .small-body-name'),
      cometMag: queryText(doc, '#comet-list .small-body-when'),
      launchName: queryText(doc, '#launch-list .launch-name'),
      launchWhen: queryText(doc, '#launch-list .launch-when'),
      eventName: queryText(doc, '#events-tbody td'),
      eventWhen: queryText(doc, '#events-tbody .val')
    };
  }

  function highlight(id, reading, translate) {
    reading = reading || {};
    var title = call(translate, TITLE_KEYS[id] || 'tour_title');
    var subtitle = '';
    if (id === 'card-moon') {
      var illum = clean(reading.moonIllumination);
      var phase = clean(reading.phaseName);
      var tide = reading.tide || tideFromPhase(reading.phaseKey) || tideFromPhase(reading.phaseName);
      var tideLabel = tide === 'spring' ? call(translate, 'tour_tide_spring')
        : tide === 'neap' ? call(translate, 'tour_tide_neap')
        : tide === 'mid' ? call(translate, 'tour_tide_mid')
        : '';
      var moonParts = [];
      if (illum) moonParts.push(call(translate, 'tour_moon_illum', illum));
      if (phase) moonParts.push(phase);
      if (tideLabel) moonParts.push(tideLabel);
      subtitle = moonParts.length ? moonParts.join(' · ') : call(translate, 'tour_moon_wait');
    } else if (id === 'card-sky') {
      var name = clean(reading.meteorName);
      var zhr = clean(reading.meteorZhr);
      var radiant = clean(reading.meteorRadiant);
      var when = clean(reading.meteorWhen);
      var skyParts = [];
      if (name) skyParts.push(name);
      if (zhr) skyParts.push(call(translate, 'tour_sky_zhr', zhr));
      if (radiant) skyParts.push(radiant);
      else if (when) skyParts.push(when);
      subtitle = skyParts.length ? skyParts.join(' · ') : call(translate, 'tour_sky_wait');
    } else if (id === 'card-tides') {
      subtitle = joinParts([reading.tideRegime, reading.tideIndex]) || call(translate, 'tour_tides_wait');
    } else if (id === 'card-radiant') {
      subtitle = joinParts([reading.radiantName, reading.radiantFacts, reading.radiantConstellation])
        || call(translate, 'tour_sky_wait');
    } else if (id === 'card-solar') {
      var earth = clean(reading.solarEarth);
      var light = clean(reading.solarLight);
      var solarParts = [];
      var when = clean(reading.orreryDate);
      if (when) solarParts.push(when);
      if (earth) solarParts.push(call(translate, 'tour_solar_earth', earth));
      if (light) solarParts.push(light);
      subtitle = solarParts.length ? solarParts.join(' · ') : call(translate, 'tour_solar_wait');
    } else if (id === 'swx') {
      subtitle = joinParts([
        clean(reading.auroraKp) ? call(translate, 'tour_aurora_kp', clean(reading.auroraKp)) : '',
        reading.auroraScale
      ]) || call(translate, 'tour_aurora_wait');
    } else if (id === 'card-passes') {
      var pass = joinParts([reading.passesName, reading.passesWhen]);
      subtitle = pass ? call(translate, 'tour_passes_next', pass) : call(translate, 'tour_passes_wait');
    } else if (id === 'card-near') {
      var alt = clean(reading.issAltitude);
      subtitle = alt ? call(translate, 'tour_near_iss', alt) : call(translate, 'tour_near_wait');
    } else if (id === 'card-asteroids') {
      subtitle = joinParts([reading.asteroidName, reading.asteroidWhen, reading.asteroidMeta])
        || call(translate, 'tour_asteroid_wait');
    } else if (id === 'card-comets') {
      subtitle = joinParts([reading.cometName, reading.cometMag]) || call(translate, 'tour_comet_wait');
    } else if (id === 'card-launches') {
      subtitle = joinParts([reading.launchName, reading.launchWhen]) || call(translate, 'tour_launch_wait');
    } else if (id === 'card-events') {
      subtitle = joinParts([reading.eventName, reading.eventWhen]) || call(translate, 'tour_event_wait');
    }
    return { id: id, title: title, subtitle: subtitle };
  }

  function isTyping(target) {
    if (!target) return false;
    if (target.isContentEditable) return true;
    var tag = String(target.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  function isButton(target) {
    if (!target) return false;
    var tag = String(target.tagName || '').toUpperCase();
    if (tag === 'BUTTON' || tag === 'A') return true;
    return typeof target.getAttribute === 'function' && target.getAttribute('role') === 'button';
  }

  function keyAction(event, active) {
    if (!event) return '';
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return '';
    var key = event.key;
    var typing = isTyping(event.target);
    if (!active) {
      if (typing) return '';
      if (key === 't' || key === 'T') return 'toggle';
      return '';
    }
    if (key === 'Escape') return 'exit';
    if (typing) return '';
    if (key === 't' || key === 'T') return 'toggle';
    if (key === 'ArrowRight') return 'next';
    if (key === 'ArrowLeft') return 'prev';
    if ((key === ' ' || key === 'Spacebar') && !isButton(event.target)) return 'togglePlay';
    return '';
  }

  function create(options) {
    options = options || {};
    var now = typeof options.now === 'function' ? options.now : function () { return Date.now(); };
    var dwell = normalizeDwell(options.dwell == null ? DEFAULT_DWELL_MS : options.dwell);
    var loop = options.loop !== false;
    var stops = [];
    var index = 0;
    var active = false;
    var playing = false;
    var startedAt = 0;
    var elapsedFrozen = 0;
    var prior = null;

    function elapsedMs() {
      if (!active) return 0;
      if (playing) return Math.max(0, now() - startedAt);
      return Math.max(0, elapsedFrozen);
    }

    function progress() {
      if (!active || dwell <= 0) return 0;
      return Math.max(0, Math.min(1, elapsedMs() / dwell));
    }

    function snapshot() {
      return {
        active: active,
        playing: active && playing,
        loop: loop,
        dwell: dwell,
        index: index,
        stopId: stops[index] || '',
        stops: stops.slice(),
        progress: progress(),
        priorId: prior && prior.id ? prior.id : '',
        priorScroll: prior && typeof prior.scrollY === 'number' ? prior.scrollY : 0
      };
    }

    function start(nextStops, priorState) {
      var list = (nextStops || []).slice();
      if (!list.length) {
        active = false;
        playing = false;
        stops = [];
        index = 0;
        elapsedFrozen = 0;
        return snapshot();
      }
      stops = list;
      index = 0;
      active = true;
      playing = true;
      prior = {
        id: priorState && priorState.id ? String(priorState.id) : '',
        scrollY: priorState && typeof priorState.scrollY === 'number' ? priorState.scrollY : 0
      };
      startedAt = now();
      elapsedFrozen = 0;
      return snapshot();
    }

    function exit() {
      active = false;
      playing = false;
      elapsedFrozen = 0;
      return snapshot();
    }

    function pause() {
      if (!active || !playing) return snapshot();
      elapsedFrozen = Math.max(0, now() - startedAt);
      playing = false;
      return snapshot();
    }

    function play() {
      if (!active || playing) return snapshot();
      if (elapsedFrozen >= dwell) elapsedFrozen = 0;
      playing = true;
      startedAt = now() - elapsedFrozen;
      return snapshot();
    }

    function go(delta) {
      if (!active || !stops.length) return snapshot();
      var next = index + delta;
      if (next < 0 || next >= stops.length) {
        if (!loop) return snapshot();
        next = (next + stops.length) % stops.length;
      }
      index = next;
      elapsedFrozen = 0;
      if (playing) startedAt = now();
      return snapshot();
    }

    function tick() {
      if (!active || !playing || !stops.length) return { changed: false, reason: '', state: snapshot() };
      if (now() - startedAt < dwell) return { changed: false, reason: '', state: snapshot() };
      if (!loop && index >= stops.length - 1) {
        playing = false;
        elapsedFrozen = dwell;
        return { changed: true, reason: 'end', state: snapshot() };
      }
      index = (index + 1) % stops.length;
      startedAt = now();
      elapsedFrozen = 0;
      return { changed: true, reason: 'advance', state: snapshot() };
    }

    function setDwell(ms) {
      dwell = normalizeDwell(ms);
      elapsedFrozen = 0;
      if (playing && active) startedAt = now();
      return snapshot();
    }

    function cycleDwell() {
      var at = DWELL_MS.indexOf(dwell);
      return setDwell(DWELL_MS[(at + 1) % DWELL_MS.length]);
    }

    function reconcile(nextStops) {
      if (!active) return snapshot();
      var current = stops[index] || '';
      stops = (nextStops || []).slice();
      if (!stops.length) {
        active = false;
        playing = false;
        elapsedFrozen = 0;
        return snapshot();
      }
      var at = stops.indexOf(current);
      index = at >= 0 ? at : Math.min(index, stops.length - 1);
      return snapshot();
    }

    return {
      start: start,
      exit: exit,
      pause: pause,
      play: play,
      togglePlay: function () { return playing ? pause() : play(); },
      next: function () { return go(1); },
      prev: function () { return go(-1); },
      tick: tick,
      setLoop: function (on) { loop = !!on; return snapshot(); },
      toggleLoop: function () { loop = !loop; return snapshot(); },
      setDwell: setDwell,
      cycleDwell: cycleDwell,
      reconcile: reconcile,
      snapshot: snapshot
    };
  }

  var api = {
    order: order,
    visibleStops: visibleStops,
    stopsFromCards: stopsFromCards,
    tideFromPhase: tideFromPhase,
    wantsMotion: wantsMotion,
    collectReading: collectReading,
    highlight: highlight,
    keyAction: keyAction,
    normalizeDwell: normalizeDwell,
    create: create,
    DEFAULT_DWELL_MS: DEFAULT_DWELL_MS
  };
  if (typeof window !== 'undefined') window.OrbitlyTour = api;

  if (typeof document === 'undefined' || !document.getElementById) return;

  var DWELL_KEY = 'orbitly.tour-dwell';
  var LOOP_KEY = 'orbitly.tour-loop';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var TRANSITION_MS = 460;

  function storedDwell() {
    try { return normalizeDwell(localStorage.getItem(DWELL_KEY)); }
    catch (e) { return DEFAULT_DWELL_MS; }
  }

  function storedLoop() {
    try { return localStorage.getItem(LOOP_KEY) !== 'off'; }
    catch (e) { return true; }
  }

  function saveDwell(ms) {
    try { localStorage.setItem(DWELL_KEY, String(ms)); } catch (e) {}
  }

  function saveLoop(on) {
    try { localStorage.setItem(LOOP_KEY, on ? 'on' : 'off'); } catch (e) {}
  }

  function t(key) {
    if (window.I18n && typeof I18n.t === 'function') return I18n.t.apply(I18n, arguments);
    return key;
  }

  function reduceMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  var controller = create({ dwell: storedDwell(), loop: storedLoop() });
  var hud = null;
  var timer = null;
  var pending = null;

  function icon(paths, filled) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    paths.forEach(function (d) {
      var path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      if (filled) path.setAttribute('fill', 'currentColor');
      else {
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '1.5');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
      }
      svg.appendChild(path);
    });
    return svg;
  }

  function playIcon() { return icon(['M6 4.2v7.6l6.2-3.8L6 4.2z'], true); }
  function pauseIcon() { return icon(['M5.5 4.2v7.6', 'M10.5 4.2v7.6'], false); }
  function chevron(dir) {
    return icon([dir < 0 ? 'M10 3.2L5.2 8 10 12.8' : 'M6 3.2L10.8 8 6 12.8'], false);
  }
  function loopIcon() {
    return icon([
      'M4.2 8.2a3.8 3.8 0 0 1 6.6-2.5',
      'M10.2 3.2v2.8H7.4',
      'M11.8 7.8a3.8 3.8 0 0 1-6.6 2.5',
      'M5.8 12.8V10H8.6'
    ], false);
  }

  function ctrl(id, className, labelKey) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = 'tour-ctrl ' + className;
    var label = t(labelKey);
    btn.setAttribute('aria-label', label);
    btn.title = label;
    return btn;
  }

  function buildHud() {
    hud = document.createElement('div');
    hud.id = 'tour-hud';
    hud.className = 'tour-hud';
    hud.hidden = true;
    hud.setAttribute('role', 'region');
    hud.setAttribute('aria-label', t('tour_title'));

    var bar = document.createElement('div');
    bar.id = 'tour-progress';
    bar.className = 'tour-progress';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', '0');
    bar.setAttribute('aria-label', t('tour_progress'));
    var fill = document.createElement('span');
    fill.id = 'tour-progress-fill';
    fill.className = 'tour-progress-fill';
    bar.appendChild(fill);

    var top = document.createElement('div');
    top.className = 'tour-hud-top';
    var copy = document.createElement('div');
    copy.className = 'tour-hud-copy';
    var titleRow = document.createElement('div');
    titleRow.className = 'tour-hud-title-row';
    var title = document.createElement('p');
    title.id = 'tour-title';
    title.className = 'tour-hud-title';
    var count = document.createElement('p');
    count.id = 'tour-count';
    count.className = 'tour-hud-count';
    count.setAttribute('aria-hidden', 'true');
    titleRow.appendChild(title);
    titleRow.appendChild(count);
    var sub = document.createElement('p');
    sub.id = 'tour-sub';
    sub.className = 'tour-hud-sub';
    sub.setAttribute('aria-live', 'polite');
    copy.appendChild(titleRow);
    copy.appendChild(sub);

    var controls = document.createElement('div');
    controls.className = 'tour-hud-controls';
    var prev = ctrl('tour-prev', 'tour-prev', 'tour_prev');
    prev.appendChild(chevron(-1));
    var play = ctrl('tour-play', 'tour-play', 'tour_pause');
    play.appendChild(pauseIcon());
    play.setAttribute('data-state', 'pause');
    var next = ctrl('tour-next', 'tour-next', 'tour_next');
    next.appendChild(chevron(1));
    var loop = ctrl('tour-loop', 'tour-loop', 'tour_loop');
    loop.appendChild(loopIcon());
    loop.setAttribute('aria-pressed', controller.snapshot().loop ? 'true' : 'false');
    var dwell = document.createElement('button');
    dwell.type = 'button';
    dwell.id = 'tour-dwell';
    dwell.className = 'tour-ctrl tour-dwell';
    var exit = document.createElement('button');
    exit.type = 'button';
    exit.id = 'tour-exit';
    exit.className = 'tour-ctrl tour-exit';
    controls.appendChild(prev);
    controls.appendChild(play);
    controls.appendChild(next);
    controls.appendChild(loop);
    controls.appendChild(dwell);
    controls.appendChild(exit);
    top.appendChild(copy);
    top.appendChild(controls);
    hud.appendChild(bar);
    hud.appendChild(top);
    document.body.appendChild(hud);

    prev.addEventListener('click', function () { move(-1); });
    next.addEventListener('click', function () { move(1); });
    play.addEventListener('click', function () {
      controller.togglePlay();
      paintChrome(controller.snapshot());
    });
    loop.addEventListener('click', function () {
      var state = controller.toggleLoop();
      saveLoop(state.loop);
      paintChrome(state);
    });
    dwell.addEventListener('click', function () {
      var state = controller.cycleDwell();
      saveDwell(state.dwell);
      paintChrome(state);
    });
    exit.addEventListener('click', function () { exitTour(true); });
    paintChrome(controller.snapshot());
  }

  function cardNodes() {
    return Array.prototype.slice.call(document.querySelectorAll('main .card'));
  }

  function clearPending() {
    if (pending) window.clearTimeout(pending);
    pending = null;
  }

  function note(message) {
    var toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('visible');
    window.setTimeout(function () { toast.classList.remove('visible'); }, 3200);
  }

  function paintCaption(id) {
    if (!hud) return;
    var line = highlight(id, collectReading(document), t);
    var title = document.getElementById('tour-title');
    var sub = document.getElementById('tour-sub');
    if (title) title.textContent = line.title;
    if (sub) sub.textContent = line.subtitle;
    hud.setAttribute('aria-label', line.title);
  }

  function paintChrome(state) {
    state = state || controller.snapshot();
    var play = document.getElementById('tour-play');
    if (play) {
      var mode = state.playing ? 'pause' : 'play';
      var label = t(mode === 'pause' ? 'tour_pause' : 'tour_play');
      play.setAttribute('aria-label', label);
      play.title = label;
      if (play.getAttribute('data-state') !== mode) {
        play.setAttribute('data-state', mode);
        play.textContent = '';
        play.appendChild(mode === 'pause' ? pauseIcon() : playIcon());
      }
    }
    ['tour-prev', 'tour-next', 'tour-loop', 'tour-exit'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      var key = id === 'tour-prev' ? 'tour_prev'
        : id === 'tour-next' ? 'tour_next'
        : id === 'tour-loop' ? 'tour_loop'
        : 'tour_exit';
      var text = t(key);
      btn.setAttribute('aria-label', text);
      btn.title = id === 'tour-exit' ? 'Esc' : text;
      if (id === 'tour-exit') btn.textContent = text;
    });
    var loop = document.getElementById('tour-loop');
    if (loop) loop.setAttribute('aria-pressed', state.loop ? 'true' : 'false');
    var dwell = document.getElementById('tour-dwell');
    if (dwell) {
      var seconds = t('tour_dwell_seconds', Math.round(state.dwell / 1000));
      dwell.textContent = seconds;
      var dwellLabel = t('tour_dwell', seconds);
      dwell.setAttribute('aria-label', dwellLabel);
      dwell.title = dwellLabel;
    }
    var count = document.getElementById('tour-count');
    if (count) {
      count.textContent = state.stops.length ? (state.index + 1) + ' / ' + state.stops.length : '';
    }
    var bar = document.getElementById('tour-progress');
    var fill = document.getElementById('tour-progress-fill');
    if (bar) {
      bar.setAttribute('aria-valuenow', String(Math.round(state.progress * 100)));
      bar.setAttribute('aria-label', t('tour_progress'));
    }
    if (fill) fill.style.transform = 'scaleX(' + state.progress + ')';
  }

  function announce(id) {
    document.dispatchEvent(new CustomEvent('orbitly:tour-focus', {
      detail: { id: id || '', motion: wantsMotion(id) }
    }));
  }

  var motionHold = null;

  function releaseMotion() {
    var hold = motionHold;
    motionHold = null;
    if (hold && hold.restore) {
      try { hold.restore(); } catch (e) {}
    }
  }

  /** Start the card's own calculated motion, and only undo it if this stop started it. */
  function playMotion(id) {
    releaseMotion();
    if (reduceMotion()) return;
    if (id === 'card-tides') {
      var tides = document.getElementById('tides-play');
      if (tides && tides.getAttribute('aria-pressed') !== 'true') {
        tides.click();
        motionHold = {
          restore: function () {
            if (tides.getAttribute('aria-pressed') === 'true') tides.click();
          }
        };
      }
    } else if (id === 'card-solar' && window.orbitlyOrrery && typeof window.orbitlyOrrery.setPlaying === 'function') {
      var orrery = window.orbitlyOrrery;
      var state = orrery.getState ? orrery.getState() : {};
      if (!state.playing) {
        orrery.setPlaying(true);
        motionHold = {
          restore: function () {
            var now = orrery.getState ? orrery.getState() : {};
            if (now.playing) orrery.setPlaying(false);
          }
        };
      }
    } else if (id === 'card-radiant') {
      var sky = document.getElementById('radiant-motion');
      if (sky && sky.getAttribute('aria-pressed') !== 'true') {
        sky.click();
        motionHold = {
          restore: function () {
            if (sky.getAttribute('aria-pressed') === 'true') sky.click();
          }
        };
      }
    }
  }

  function swapTo(id) {
    if (!controller.snapshot().active) return;
    var card = document.getElementById(id);
    if (!card) return;
    document.querySelectorAll('.tour-out, .tour-in, .is-tour-motion').forEach(function (el) {
      el.classList.remove('tour-out', 'tour-in', 'is-tour-motion');
    });
    if (!card.classList.contains('is-maximized')) {
      var expand = card.querySelector('.card-expand');
      if (expand) expand.click();
    }
    if (wantsMotion(id)) card.classList.add('is-tour-motion');
    document.documentElement.classList.toggle('tour-motion', wantsMotion(id));
    if (!reduceMotion()) {
      card.classList.add('tour-in');
      window.setTimeout(function () { card.classList.remove('tour-in'); }, 560);
    }
    paintCaption(id);
    paintChrome(controller.snapshot());
    playMotion(id);
    announce(id);
  }

  function focusStop(id, animate) {
    clearPending();
    var current = document.querySelector('main .card.is-maximized');
    if (animate && current && current.id !== id && !reduceMotion()) {
      current.classList.add('tour-out');
      pending = window.setTimeout(function () {
        pending = null;
        current.classList.remove('tour-out');
        swapTo(id);
      }, TRANSITION_MS);
      return;
    }
    swapTo(id);
  }

  function move(delta) {
    if (!controller.snapshot().active) return;
    var before = controller.snapshot().stopId;
    var state = delta > 0 ? controller.next() : controller.prev();
    if (state.stopId !== before) focusStop(state.stopId, true);
    else paintChrome(state);
  }

  function arm() {
    if (timer) return;
    timer = window.setInterval(function () {
      if (!controller.snapshot().active) return;
      var step = controller.tick();
      if (step.changed && step.reason === 'advance') focusStop(step.state.stopId, true);
      else {
        paintChrome(step.state);
        if (wantsMotion(step.state.stopId)) paintCaption(step.state.stopId);
      }
    }, 100);
  }

  function disarm() {
    if (timer) window.clearInterval(timer);
    timer = null;
  }

  function exitTour(focus) {
    if (!controller.snapshot().active && !document.documentElement.classList.contains('tour-active')) return;
    clearPending();
    releaseMotion();
    var prior = controller.exit();
    disarm();
    document.documentElement.classList.remove('tour-active', 'tour-motion');
    document.querySelectorAll('.tour-out, .tour-in, .is-tour-motion').forEach(function (el) {
      el.classList.remove('tour-out', 'tour-in', 'is-tour-motion');
    });
    if (hud) hud.hidden = true;
    var button = document.getElementById('tour-btn');
    if (button) button.setAttribute('aria-pressed', 'false');
    var current = document.querySelector('main .card.is-maximized');
    var currentId = current ? current.id : '';
    if (prior.priorId) {
      if (current && currentId !== prior.priorId) {
        var restoreBtn = current.querySelector('.card-expand');
        if (restoreBtn) restoreBtn.click();
      }
      if (currentId !== prior.priorId) {
        var back = document.getElementById(prior.priorId);
        if (back && !back.hidden && !back.classList.contains('is-layout-hidden')) {
          var again = back.querySelector('.card-expand');
          if (again && !back.classList.contains('is-maximized')) again.click();
        }
      }
    } else if (current) {
      var expand = current.querySelector('.card-expand');
      if (expand) expand.click();
      window.scrollTo(0, prior.priorScroll || 0);
    }
    announce('');
    if (focus && button) button.focus();
  }

  function enterTour() {
    var ids = stopsFromCards(cardNodes());
    if (!ids.length) {
      note(t('tour_empty'));
      return;
    }
    var menu = document.getElementById('menu-dropdown');
    var menuBtn = document.getElementById('menu-btn');
    if (menu && !menu.hidden && menuBtn) menuBtn.click();
    var max = document.querySelector('main .card.is-maximized');
    var state = controller.start(ids, {
      id: max ? max.id : '',
      scrollY: window.scrollY || document.documentElement.scrollTop || 0
    });
    if (!state.active) return;
    document.documentElement.classList.add('tour-active');
    if (hud) hud.hidden = false;
    var button = document.getElementById('tour-btn');
    if (button) button.setAttribute('aria-pressed', 'true');
    focusStop(state.stopId, false);
    arm();
    var play = document.getElementById('tour-play');
    if (play) play.focus();
  }

  function onToggle() {
    if (controller.snapshot().active) exitTour(true);
    else enterTour();
  }

  function insideCard(target) {
    var card = document.querySelector('main .card.is-maximized');
    return !!(card && target && card.contains(target));
  }

  function userHold() {
    if (!controller.snapshot().playing) return;
    controller.pause();
    paintChrome(controller.snapshot());
  }

  function refreshIfActive() {
    if (!controller.snapshot().active) return;
    paintCaption(controller.snapshot().stopId);
  }

  function reconcileShown() {
    if (!controller.snapshot().active) return;
    var before = controller.snapshot().stopId;
    var state = controller.reconcile(stopsFromCards(cardNodes()));
    if (!state.active) {
      exitTour(false);
      return;
    }
    if (state.stopId !== before) focusStop(state.stopId, false);
    else paintCaption(state.stopId);
  }

  function init() {
    buildHud();
    var button = document.getElementById('tour-btn');
    if (button) button.addEventListener('click', onToggle);

    document.addEventListener('keydown', function (event) {
      var action = keyAction(event, controller.snapshot().active);
      if (!action) return;
      var menu = document.getElementById('menu-dropdown');
      if (action === 'exit' && menu && !menu.hidden) return;
      if (action === 'exit' && document.querySelector('.source-layer:not([hidden])')) return;
      event.preventDefault();
      if (action === 'toggle') onToggle();
      else if (action === 'exit') exitTour(true);
      else if (action === 'next') move(1);
      else if (action === 'prev') move(-1);
      else if (action === 'togglePlay') {
        controller.togglePlay();
        paintChrome(controller.snapshot());
      }
    }, true);

    document.addEventListener('pointerdown', function (event) {
      if (!insideCard(event.target)) return;
      if (hud && hud.contains(event.target)) return;
      userHold();
    }, true);

    document.addEventListener('wheel', function (event) {
      if (!insideCard(event.target)) return;
      userHold();
    }, { capture: true, passive: true });

    document.addEventListener('click', function (event) {
      if (!controller.snapshot().active || !event.isTrusted) return;
      if (event.target && event.target.classList && event.target.classList.contains('card-backdrop')) {
        event.preventDefault();
        event.stopPropagation();
        exitTour(true);
        return;
      }
      var expand = event.target && event.target.closest && event.target.closest('.card-expand');
      if (!expand || !insideCard(expand)) return;
      event.preventDefault();
      event.stopPropagation();
      userHold();
    }, true);

    document.addEventListener('orbitly:snapshot', refreshIfActive);
    document.addEventListener('orbitly:feed', function () {
      refreshIfActive();
      reconcileShown();
    });
    document.addEventListener('orbitly:translated', function () {
      paintChrome(controller.snapshot());
      refreshIfActive();
    });
    document.addEventListener('orbitly:card-layout', reconcileShown);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
