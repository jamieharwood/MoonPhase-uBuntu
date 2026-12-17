/* Orbitly on a television.
 *
 * The page rotates the compact card order (all 17 dashboard micro-cards) and
 * reads them from one GET /api/micro-cards. A thin WebView wrapper turns the
 * page on with ?tv=1 or a user agent containing OrbitlyTV.
 *
 * Wrapper bridge, read when Exit is confirmed (assign onto the object, do not
 * replace it):
 *   window.OrbitlyTV.exit()     close the wrapper activity
 *   window.OrbitlyTV.keepAwake  this page sets true; hold a screen wake lock
 * The page also fires orbitly:tv with { keepAwake: true } and requests the
 * Screen Wake Lock when the WebView provides one.
 */
(function (root) {
  'use strict';

  var ROTATE_MS = 15000;
  var HOLD_MS = 60000;
  var REFRESH_MS = 60000;
  var UPCOMING = 4;
  var SESSION_KEY = 'orbitly.tv';
  var FALLBACK = [
    'moon', 'radiant', 'tides', 'tonight', 'system', 'earth', 'aurora', 'solar',
    'near', 'passes', 'deep', 'seasons', 'sky', 'launches', 'asteroids', 'comets', 'history'
  ];

  function stepIndex(index, delta, count) {
    if (!count || count < 1) return 0;
    return ((index + delta) % count + count) % count;
  }

  function clone(state) {
    return {
      count: state.count,
      index: state.index,
      focus: state.focus,
      detail: state.detail,
      prompt: state.prompt,
      paused: state.paused,
      holdUntil: state.holdUntil,
      rotateAt: state.rotateAt,
      exit: false
    };
  }

  function tvWanted(input) {
    input = input || {};
    if (input.session === '1') return true;
    if (/(?:^|[?&])tv=1(?:&|$)/.test(String(input.search || ''))) return true;
    return String(input.userAgent || '').indexOf('OrbitlyTV') !== -1;
  }

  function cardOrder() {
    var order = root.OrbitlyCompact && root.OrbitlyCompact.ORDER;
    if (order && order.length) {
      return order.map(function (row) { return row[1]; });
    }
    return FALLBACK.slice();
  }

  function upcoming(count, index, window) {
    var out = [];
    var take = Math.min(window || 0, Math.max(0, (count || 0) - 1));
    for (var i = 1; i <= take; i++) out.push(stepIndex(index, i, count));
    return out;
  }

  function create(count, now) {
    var n = count > 0 ? count : 1;
    return {
      count: n,
      index: 0,
      focus: 'stage',
      detail: false,
      prompt: false,
      paused: false,
      holdUntil: 0,
      rotateAt: (now || 0) + ROTATE_MS,
      exit: false
    };
  }

  function keyAction(event) {
    var code = typeof event === 'number' ? event : ((event && (event.keyCode || event.which)) || 0);
    var key = typeof event === 'object' && event ? (event.key || '') : '';
    if (code === 37 || key === 'ArrowLeft') return 'left';
    if (code === 39 || key === 'ArrowRight') return 'right';
    if (code === 38 || key === 'ArrowUp') return 'up';
    if (code === 40 || key === 'ArrowDown') return 'down';
    if (code === 13 || code === 23 || key === 'Enter' || key === 'Select') return 'enter';
    if (code === 32 || code === 179 || key === ' ' || key === 'MediaPlayPause') return 'pause';
    if (code === 4 || code === 8 || code === 27 || key === 'Escape' || key === 'Backspace' || key === 'GoBack' || key === 'BrowserBack') return 'back';
    return '';
  }

  function apply(state, command, now) {
    if (command === 'tick') {
      if (state.paused || state.detail || state.prompt) return state;
      if (now < state.holdUntil || now < state.rotateAt) return state;
      var stepped = clone(state);
      stepped.index = stepIndex(state.index, 1, state.count);
      stepped.rotateAt = now + ROTATE_MS;
      return stepped;
    }
    var next = clone(state);
    if (command === 'left' || command === 'right' || command === 'up' || command === 'down') {
      if (next.prompt) {
        next.focus = (command === 'left' || command === 'up') ? 'stay' : 'leave';
        return next;
      }
    }
    if (command === 'left' || command === 'right') {
      next.index = stepIndex(next.index, command === 'left' ? -1 : 1, next.count);
      next.holdUntil = now + HOLD_MS;
      next.rotateAt = now + HOLD_MS;
      return next;
    }
    if (command === 'up' || command === 'down') {
      next.focus = command === 'up' ? 'stage' : 'pause';
      return next;
    }
    if (command === 'enter') {
      if (next.prompt) {
        if (next.focus === 'leave') next.exit = true;
        else {
          next.prompt = false;
          next.focus = 'stage';
        }
        return next;
      }
      next.detail = !next.detail;
      if (!next.detail) next.rotateAt = Math.max(next.rotateAt, now + ROTATE_MS);
      return next;
    }
    if (command === 'pause') {
      if (next.paused || now < next.holdUntil) {
        next.paused = false;
        next.holdUntil = 0;
        next.rotateAt = now + ROTATE_MS;
      } else {
        next.paused = true;
      }
      return next;
    }
    if (command === 'back') {
      if (next.prompt) {
        next.prompt = false;
        next.focus = 'stage';
        return next;
      }
      if (next.detail) {
        next.detail = false;
        next.rotateAt = Math.max(next.rotateAt, now + ROTATE_MS);
        return next;
      }
      next.prompt = true;
      next.focus = 'stay';
      return next;
    }
    return state;
  }

  function handle(state, key, now) {
    var command = keyAction(key);
    if (!command) return state;
    return apply(state, command, now);
  }

  function retryDelayMs(attempt, retryAfter, now) {
    if (retryAfter != null && retryAfter !== '') {
      var text = String(retryAfter).trim();
      if (/^\d+(\.\d+)?$/.test(text)) return Math.min(Number(text) * 1000, 120000);
      var when = Date.parse(text);
      if (!isNaN(when)) return Math.min(Math.max(0, when - (now || 0)), 120000);
    }
    var exp = 1000 * Math.pow(2, attempt || 0);
    if (!isFinite(exp) || exp < 0) exp = 1000;
    return Math.min(exp, 30000);
  }

  function scheduleAfter(outcome, now) {
    outcome = outcome || {};
    if (outcome.ok) return { attempt: 0, delay: REFRESH_MS };
    var attempt = outcome.attempt || 0;
    var delay = retryDelayMs(attempt, outcome.retryAfter, now);
    if (delay < 1000) delay = 1000;
    return { attempt: attempt + 1, delay: delay };
  }

  function confirmExit(bridge) {
    if (!bridge || typeof bridge.exit !== 'function') return false;
    bridge.exit();
    return true;
  }

  function byCard(list) {
    var map = {};
    if (!Array.isArray(list)) return map;
    list.forEach(function (item) {
      if (item && typeof item.card === 'string') map[item.card] = item;
    });
    return map;
  }

  var api = {
    ROTATE_MS: ROTATE_MS,
    HOLD_MS: HOLD_MS,
    REFRESH_MS: REFRESH_MS,
    UPCOMING: UPCOMING,
    SESSION_KEY: SESSION_KEY,
    tvWanted: tvWanted,
    cardOrder: cardOrder,
    upcoming: upcoming,
    create: create,
    apply: apply,
    handle: handle,
    keyAction: keyAction,
    retryDelayMs: retryDelayMs,
    scheduleAfter: scheduleAfter,
    confirmExit: confirmExit,
    byCard: byCard
  };
  root.OrbitlyTVMode = api;
  if (typeof module === 'object' && module.exports) module.exports = api;

  function text(key, fallback) {
    if (root.I18n && root.I18n.t) {
      var value = root.I18n.t(key);
      if (value && value !== key) return value;
    }
    return fallback;
  }

  function bridgeObject() {
    var current = root.OrbitlyTV;
    if (!current || typeof current !== 'object') {
      current = {};
      root.OrbitlyTV = current;
    }
    current.keepAwake = true;
    return current;
  }

  function boot() {
    var shell = document.getElementById('tv');
    if (!shell || shell.getAttribute('data-tv-ready') === '1') return;
    shell.setAttribute('data-tv-ready', '1');
    document.documentElement.classList.add('tv-mode');
    try { sessionStorage.setItem(SESSION_KEY, '1'); } catch (e) {}

    var bridge = bridgeObject();
    try {
      document.dispatchEvent(new CustomEvent('orbitly:tv', { detail: { keepAwake: true } }));
    } catch (e) {}
    function requestWake() {
      try {
        if (navigator.wakeLock && navigator.wakeLock.request) {
          navigator.wakeLock.request('screen').catch(function () {});
        }
      } catch (e) {}
    }
    requestWake();
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') requestWake();
    });

    if (root.I18n && root.I18n.apply) root.I18n.apply(document);

    var order = cardOrder();
    var state = create(order.length, Date.now());
    var payloads = {};
    var shown = -1;
    var refreshing = false;
    var heroWrap = document.getElementById('tv-hero');
    var hero = document.createElement('orbitly-micro-card');
    hero.setAttribute('card', order[0] || 'moon');
    heroWrap.appendChild(hero);
    var row = document.getElementById('tv-upcoming-row');
    var upcomingEls = [];
    for (var i = 0; i < UPCOMING; i++) {
      var card = document.createElement('orbitly-micro-card');
      card.setAttribute('card', order[0] || 'moon');
      row.appendChild(card);
      upcomingEls.push(card);
    }

    function setCard(el, id) {
      if (!el) return;
      if (el.getAttribute('card') !== id) el.setAttribute('card', id);
      el.payload = payloads[id] || { card: id, ready: false, footer: 'Orbitly', kicker: '' };
    }

    function holding(now) {
      return !state.paused && now < state.holdUntil;
    }

    function render(fade) {
      order = cardOrder();
      if (state.count !== order.length) state = clone(Object.assign({}, state, { count: order.length }));
      var index = stepIndex(state.index, 0, order.length);
      var id = order[index] || order[0];
      if (fade && shown !== index) {
        heroWrap.classList.add('is-fading');
        window.setTimeout(function () { heroWrap.classList.remove('is-fading'); }, 240);
      }
      shown = index;
      setCard(hero, id);
      var nextIds = upcoming(order.length, index, UPCOMING);
      for (var n = 0; n < upcomingEls.length; n++) {
        var nextId = order[nextIds[n]];
        upcomingEls[n].hidden = !nextId;
        if (nextId) setCard(upcomingEls[n], nextId);
      }
      shell.classList.toggle('is-detail', !!state.detail);
      shell.classList.toggle('is-stage', !state.prompt && state.focus === 'stage');
      shell.classList.toggle('is-pause', !state.prompt && state.focus === 'pause');
      shell.classList.toggle('is-stay', !!state.prompt && state.focus !== 'leave');
      shell.classList.toggle('is-leave', !!state.prompt && state.focus === 'leave');
      var dialog = document.getElementById('tv-exit');
      if (state.prompt) dialog.removeAttribute('hidden');
      else dialog.setAttribute('hidden', '');
      var paused = state.paused || holding(Date.now());
      var pause = document.getElementById('tv-pause');
      pause.setAttribute('data-i18n', paused ? 'tv_resume' : 'tv_pause');
      pause.textContent = text(paused ? 'tv_resume' : 'tv_pause', paused ? 'Resume' : 'Pause');
      pause.setAttribute('aria-pressed', paused ? 'true' : 'false');
      var count = document.getElementById('tv-count');
      count.textContent = (index + 1) + ' / ' + order.length;
      var focusId = 'tv-hero';
      if (state.prompt) focusId = state.focus === 'leave' ? 'tv-leave' : 'tv-stay';
      else if (state.focus === 'pause') focusId = 'tv-pause';
      var focusEl = document.getElementById(focusId);
      if (focusEl && document.activeElement !== focusEl) {
        try { focusEl.focus({ preventScroll: true }); }
        catch (e) { focusEl.focus(); }
      }
    }

    function commit(next, fade) {
      if (next === state && !fade) return;
      state = next;
      if (state.exit) confirmExit(bridgeObject());
      render(!!fade);
    }

    window.addEventListener('keydown', function (event) {
      if (event.repeat) return;
      var command = keyAction(event);
      if (!command) return;
      event.preventDefault();
      event.stopPropagation();
      commit(apply(state, command, Date.now()), false);
    }, true);

    document.getElementById('tv-pause').addEventListener('click', function () {
      commit(apply(state, 'pause', Date.now()), false);
    });
    document.getElementById('tv-stay').addEventListener('click', function () {
      if (!state.prompt) return;
      commit(apply(Object.assign({}, state, { focus: 'stay' }), 'enter', Date.now()), false);
    });
    document.getElementById('tv-leave').addEventListener('click', function () {
      if (!state.prompt) return;
      commit(apply(Object.assign({}, state, { focus: 'leave' }), 'enter', Date.now()), false);
    });
    document.addEventListener('orbitly:translated', function () { render(false); });

    function tickClock() {
      var node = document.getElementById('tv-clock');
      if (!node) return;
      var date = new Date();
      var lang = (root.I18n && root.I18n.lang) || 'en';
      var locale = { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR', pt: 'pt-PT' }[lang] || 'en-GB';
      node.dateTime = date.toISOString();
      try {
        node.textContent = new Intl.DateTimeFormat(locale, {
          hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        }).format(date);
      } catch (e) {
        node.textContent = '';
      }
    }
    tickClock();
    window.setInterval(tickClock, 1000);
    window.setInterval(function () {
      var next = apply(state, 'tick', Date.now());
      if (next === state) return;
      commit(next, true);
    }, 500);

    function refresh(attempt) {
      if (refreshing) return;
      refreshing = true;
      fetch('/api/micro-cards', { cache: 'no-store' }).then(function (response) {
        var retryAfter = response.headers && response.headers.get ? response.headers.get('Retry-After') : null;
        if (!response.ok) return { ok: false, attempt: attempt, retryAfter: retryAfter };
        return response.json().then(function (list) {
          return { ok: true, list: list };
        }, function () {
          return { ok: false, attempt: attempt, retryAfter: null };
        });
      }, function () {
        return { ok: false, attempt: attempt, retryAfter: null };
      }).then(function (outcome) {
        refreshing = false;
        if (!outcome) outcome = { ok: false, attempt: attempt, retryAfter: null };
        if (outcome.ok) {
          payloads = byCard(outcome.list);
          render(false);
        }
        var plan = scheduleAfter(outcome.ok
          ? { ok: true }
          : { ok: false, attempt: outcome.attempt, retryAfter: outcome.retryAfter }, Date.now());
        window.setTimeout(function () { refresh(plan.attempt); }, plan.delay);
      });
    }

    render(false);
    refresh(0);
    bridge.keepAwake = true;
  }

  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('tv')) boot();
})(typeof globalThis !== 'undefined' ? globalThis : this);
