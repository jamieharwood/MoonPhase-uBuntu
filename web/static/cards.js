/* Maximize / restore and data-source popup for every dashboard card.
 *
 * Sources match the code that fills each card (server modules and browser
 * calculations). Feed cards also show the attribution string from /api/*
 * once that response has arrived. Copy stays on Orbitly: almost live, never
 * a claim of continuous tracking.
 */
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var CHROME_KEYS = ['card_maximize', 'card_restore', 'src_button', 'src_title', 'src_close', 'src_feed_line'];

  function item(label, href, text) {
    return { label: label, href: href, text: text };
  }

  var SCHLYTER = 'https://stjarnhimlen.se/comp/ppcomp.html';
  var ASTRO_ENGINE = 'https://github.com/cosinekitty/astronomy';
  var JPL_PLANETS = 'https://ssd.jpl.nasa.gov/planets/approx_pos.html';
  var NOAA_SUN = 'https://gml.noaa.gov/grad/solcalc/calcdetails.html';
  var NOAA_SWPC = 'https://www.swpc.noaa.gov/';
  var DONKI = 'https://ccmc.gsfc.nasa.gov/tools/DONKI/';
  var TLE = 'https://tle.ivanstanojevic.me/';
  var PEOPLE = 'https://github.com/corquaid/international-space-station-APIs';
  var SPACE_DEVS = 'https://thespacedevs.com/';
  var CELESTRAK = 'https://celestrak.org/';
  var SATELLITE_JS = 'https://github.com/shashwatak/satellite-js';
  var NATURAL_EARTH = 'https://www.naturalearthdata.com/';
  var HORIZONS = 'https://ssd.jpl.nasa.gov/horizons/';
  var IMO = 'https://www.imo.net/resources/';
  var NASA_ECLIPSE = 'https://eclipse.gsfc.nasa.gov/eclipse.html';
  var OPEN_METEO = 'https://open-meteo.com/';
  var CNEOS = 'https://ssd-api.jpl.nasa.gov/doc/cad.html';
  var COBS = 'https://cobs.si/';

  function listed(rows) {
    return function () { return rows; };
  }

  function solarSources(live) {
    var donki = live && live.donki;
    var donkiText = donki === true ? 'src_solar_donki_on'
      : donki === false ? 'src_solar_donki_off'
      : 'src_solar_donki_unknown';
    return [
      item('NOAA SWPC', NOAA_SWPC, 'src_solar_noaa'),
      item('NASA DONKI', DONKI, donkiText)
    ];
  }

  var CATALOGUE = {
    'card-moon': listed([
      item('Paul Schlyter', SCHLYTER, 'src_moon')
    ]),
    'card-tides': listed([
      item('Paul Schlyter', SCHLYTER, 'src_tides')
    ]),
    'card-tonight': listed([
      item('astronomy-engine', ASTRO_ENGINE, 'src_tonight')
    ]),
    'card-solar': listed([
      item('JPL', JPL_PLANETS, 'src_planets'),
      item('Orbitly', '', 'src_sun'),
      item('astronomy-engine', ASTRO_ENGINE, 'src_orrery')
    ]),
    'card-earth': listed([
      item('NOAA', NOAA_SUN, 'src_earth_sun'),
      item('IAU', 'https://www.iau.org/', 'src_earth_tilt'),
      item('Orbitly', '', 'src_earth_speed')
    ]),
    'swx': listed([
      item('NOAA SWPC', NOAA_SWPC, 'src_aurora')
    ]),
    'solar-activity': solarSources,
    'card-near': listed([
      item('TLE API', TLE, 'src_near_tle'),
      item('satellite.js', SATELLITE_JS, 'src_near_orbits'),
      item('people-in-space', PEOPLE, 'src_near_people'),
      item('The Space Devs', SPACE_DEVS, 'src_near_crew')
    ]),
    'card-passes': listed([
      item('CelesTrak', CELESTRAK, 'src_passes_celestrak'),
      item('satellite.js', SATELLITE_JS, 'src_passes_sat'),
      item('astronomy-engine', ASTRO_ENGINE, 'src_passes_astro'),
      item('Natural Earth', NATURAL_EARTH, 'src_passes_land')
    ]),
    'card-deep': listed([
      item('JPL Horizons', HORIZONS, 'src_deep_jwst'),
      item('JPL Horizons', HORIZONS, 'src_deep_probes')
    ]),
    'card-events': listed([
      item('Orbitly', '', 'src_events')
    ]),
    'card-sky': listed([
      item('International Meteor Organization', IMO, 'src_sky_imo'),
      item('NASA', NASA_ECLIPSE, 'src_sky_nasa'),
      item('Paul Schlyter', SCHLYTER, 'src_sky_moon'),
      item('astronomy-engine', ASTRO_ENGINE, 'src_sky_astro'),
      item('Open-Meteo', OPEN_METEO, 'src_sky_meteo')
    ]),
    'card-radiant': listed([
      item('International Meteor Organization', IMO, 'src_radiant_imo'),
      item('IAU Meteor Data Center', 'https://www.iaumeteordatacenter.org/', 'src_radiant_mdc'),
      item('Orbitly', '', 'src_radiant_moon')
    ]),
    'card-launches': listed([
      item('The Space Devs', SPACE_DEVS, 'src_launches')
    ]),
    'card-asteroids': listed([
      item('NASA/JPL CNEOS', CNEOS, 'src_asteroids')
    ]),
    'card-comets': listed([
      item('COBS', COBS, 'src_comets')
    ]),
    'card-history': listed([
      item('Orbitly', '', 'src_history')
    ])
  };

  function sourcesFor(key, live) {
    var build = CATALOGUE[key];
    if (!build) return [];
    return build(live || {}).filter(Boolean);
  }

  /** Escape closes the attribution popup before it restores a maximized card. */
  function escapeTarget(state) {
    state = state || {};
    if (state.attribution) return 'attribution';
    if (state.card) return 'card';
    return '';
  }

  function feedCard(url) {
    var path = String(url || '').split('?')[0];
    if (path.endsWith('/api/space-weather') || path.endsWith('/api/aurora/oval')) return 'swx';
    if (path.endsWith('/api/solar-activity')) return 'solar-activity';
    if (path.endsWith('/api/launches')) return 'card-launches';
    if (path.endsWith('/api/satellites/elements')) return 'card-passes';
    if (path.endsWith('/api/asteroids')) return 'card-asteroids';
    if (path.endsWith('/api/comets')) return 'card-comets';
    if (path.endsWith('/api/tides')) return 'card-tides';
    if (path.endsWith('/api/meteor-showers')) return 'card-radiant';
    return '';
  }

  function cardKey(card) {
    if (!card) return '';
    if (card.id && CATALOGUE[card.id]) return card.id;
    if (card.classList && card.classList.contains('swx-card')) return 'swx';
    return '';
  }

  /**
   * Link names for cards: the element id without "card-", plus friendlier names
   * for the two cards whose ids say less. Every card in CATALOGUE gets one.
   */
  var LINK_NAMES = { swx: 'space-weather', 'card-passes': 'overhead' };

  function linkName(id) {
    if (!id) return '';
    if (LINK_NAMES[id]) return LINK_NAMES[id];
    return id.indexOf('card-') === 0 ? id.slice(5) : id;
  }

  /** The URL hash that opens a card, e.g. "#tides". */
  function hashForCard(id) {
    return CATALOGUE[id] ? '#' + linkName(id) : '';
  }

  /** The card a URL hash names: "#tides", "#card-tides" and "#Tides" all mean card-tides. */
  function cardForHash(hash) {
    var name = decodeURIComponent(String(hash || '').replace(/^#/, '')).trim().toLowerCase();
    if (!name) return '';
    var ids = Object.keys(CATALOGUE);
    for (var i = 0; i < ids.length; i++) {
      if (name === ids[i] || name === linkName(ids[i])) return ids[i];
    }
    return '';
  }

  var api = {
    hashForCard: hashForCard,
    cardForHash: cardForHash,
    sourcesFor: sourcesFor,
    escapeTarget: escapeTarget,
    feedCard: feedCard,
    cardIds: function () { return Object.keys(CATALOGUE); },
    chromeKeys: function () { return CHROME_KEYS.slice(); }
  };
  if (typeof window !== 'undefined') window.OrbitlyCards = api;

  if (typeof document === 'undefined' || !document.querySelector) return;

  var liveByCard = {};
  var current = null;
  var spots = new WeakMap();
  var scrollY = 0;
  var pageLocked = false;
  var attributionCard = null;
  var attributionButton = null;
  var backdrop = null;
  var layer = null;
  var dialog = null;
  var listEl = null;
  var whichEl = null;
  var feedEl = null;
  var closeBtn = null;

  function t(key) {
    if (window.I18n && typeof I18n.t === 'function') return I18n.t.apply(I18n, arguments);
    return key;
  }

  function svg(name, attrs) {
    var el = document.createElementNS(SVG_NS, name);
    Object.keys(attrs).forEach(function (key) { el.setAttribute(key, attrs[key]); });
    return el;
  }

  function stroke(path) {
    return {
      d: path, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    };
  }

  function expandIcon() {
    var icon = svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true', class: 'card-expand-icon' });
    var max = svg('g', { class: 'icon-max' });
    max.appendChild(svg('path', stroke('M3 6.2V3.2H6.2M9.8 3.2H13V6.2M13 9.8V13H9.8M6.2 13H3V9.8')));
    var restore = svg('g', { class: 'icon-restore' });
    restore.appendChild(svg('path', stroke('M6.2 3.2V6.2H3M9.8 6.2H13V3.2M9.8 13V9.8H13M6.2 9.8H3V13')));
    icon.appendChild(max);
    icon.appendChild(restore);
    return icon;
  }

  function infoIcon() {
    var icon = svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    icon.appendChild(svg('circle', { cx: '8', cy: '8', r: '5.25', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5' }));
    icon.appendChild(svg('path', stroke('M8 7.2V11.1')));
    icon.appendChild(svg('circle', { cx: '8', cy: '5.05', r: '0.75', fill: 'currentColor' }));
    return icon;
  }

  function labelExpand(btn, expanded) {
    var key = expanded ? 'card_restore' : 'card_maximize';
    btn.setAttribute('data-i18n-aria', key);
    btn.setAttribute('data-i18n-title', key);
    btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    var text = t(key);
    btn.setAttribute('aria-label', text);
    btn.title = text;
  }

  function labelSource(btn) {
    btn.setAttribute('data-i18n-aria', 'src_button');
    btn.setAttribute('data-i18n-title', 'src_button');
    var text = t('src_button');
    btn.setAttribute('aria-label', text);
    btn.title = text;
  }

  function refit(card) {
    var detail = { id: card.id || '', maximized: card.classList.contains('is-maximized') };
    document.dispatchEvent(new CustomEvent('orbitly:card-layout', { detail: detail }));
    requestAnimationFrame(function () {
      window.dispatchEvent(new Event('resize'));
      document.dispatchEvent(new CustomEvent('orbitly:card-layout', { detail: detail }));
    });
  }

  function lockPage() {
    if (pageLocked) return;
    scrollY = window.scrollY || document.documentElement.scrollTop || 0;
    document.documentElement.classList.add('card-maximized');
    pageLocked = true;
  }

  function unlockPage() {
    if (!pageLocked) return;
    document.documentElement.classList.remove('card-maximized');
    pageLocked = false;
    window.scrollTo(0, scrollY);
  }

  function showBackdrop() {
    if (!backdrop) return;
    backdrop.hidden = false;
  }

  function hideBackdrop() {
    if (backdrop) backdrop.hidden = true;
  }

  function holdPlace(card) {
    var spot = document.createElement('div');
    spot.className = 'card-placeholder';
    if (card.classList.contains('history-card')) spot.classList.add('history-card');
    if (card.classList.contains('moon-card')) spot.classList.add('moon-card');
    if (card.classList.contains('near-card')) spot.classList.add('near-card');
    spot.style.height = card.getBoundingClientRect().height + 'px';
    spot.setAttribute('aria-hidden', 'true');
    card.parentNode.insertBefore(spot, card);
    spots.set(card, spot);
  }

  function releasePlace(card) {
    var spot = spots.get(card);
    if (spot && spot.parentNode) spot.parentNode.removeChild(spot);
    spots.delete(card);
  }

  function setInert(on) {
    ['header', 'main', 'footer'].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el) return;
      if (on) el.setAttribute('inert', '');
      else el.removeAttribute('inert');
    });
  }

  // ── Card links (#tides opens Earth–Moon Tides maximized) ──────────────────

  /** The tour maximizes cards too, but those steps are not links. */
  function linking() {
    return !document.documentElement.classList.contains('tour-active');
  }

  function bareUrl() {
    return location.pathname + location.search;
  }

  /** replaceState so maximizing and restoring do not fill the Back history. */
  function writeHash(card) {
    if (!linking() || !window.history || !history.replaceState) return;
    var hash = hashForCard(cardKey(card));
    if (hash && location.hash !== hash) history.replaceState(history.state, '', bareUrl() + hash);
  }

  function clearHash(card) {
    if (!linking() || !window.history || !history.replaceState) return;
    if (location.hash && cardForHash(location.hash) === cardKey(card)) {
      history.replaceState(history.state, '', bareUrl());
    }
  }

  var linkWait = null;

  function stopWaiting() {
    if (!linkWait) return;
    linkWait.observer.disconnect();
    clearTimeout(linkWait.timer);
    linkWait = null;
  }

  /**
   * Opens the card the hash names. A feed card that has nothing to show yet is
   * waited for (up to 30 s); a card the reader hid in Dashboard layout stays hidden.
   */
  function openFromHash() {
    stopWaiting();
    var id = cardForHash(location.hash);
    if (!id) {
      if (current && !location.hash) restore(current, false);
      return;
    }
    var card = document.getElementById(id) || (id === 'swx' ? document.querySelector('.swx-card') : null);
    if (!card || card.classList.contains('is-layout-hidden')) return;
    if (!card.hidden) {
      maximize(card);
      return;
    }
    var observer = new MutationObserver(function () {
      if (card.hidden) return;
      stopWaiting();
      if (cardForHash(location.hash) === id) maximize(card);
    });
    observer.observe(card, { attributes: true, attributeFilter: ['hidden'] });
    linkWait = { observer: observer, timer: setTimeout(stopWaiting, 30000) };
  }

  function restore(card, focus) {
    if (!card || !card.classList.contains('is-maximized')) return;
    clearHash(card);
    releasePlace(card);
    card.classList.remove('is-maximized');
    var btn = card.querySelector('.card-expand');
    if (btn) labelExpand(btn, false);
    if (current === card) {
      current = null;
      hideBackdrop();
      unlockPage();
    }
    refit(card);
    if (focus && btn) btn.focus();
  }

  function maximize(card) {
    if (!card || card.classList.contains('is-maximized')) return;
    if (current && current !== card) restore(current, false);
    holdPlace(card);
    card.classList.add('is-maximized');
    current = card;
    showBackdrop();
    lockPage();
    var btn = card.querySelector('.card-expand');
    if (btn) labelExpand(btn, true);
    writeHash(card);
    refit(card);
  }

  function cardTitle(card) {
    var heading = card.querySelector('h2');
    if (heading && heading.textContent.trim()) return heading.textContent.trim();
    var label = card.querySelector('.stat-label');
    return label ? label.textContent.trim() : '';
  }

  function fillAttribution(card) {
    if (!listEl || !whichEl || !feedEl) return;
    var key = cardKey(card);
    var live = liveByCard[key] || {};
    whichEl.textContent = cardTitle(card);
    listEl.textContent = '';
    sourcesFor(key, live).forEach(function (source) {
      var li = document.createElement('li');
      li.className = 'source-item';
      var name;
      if (source.href) {
        name = document.createElement('a');
        name.href = source.href;
        name.target = '_blank';
        name.rel = 'noopener noreferrer';
      } else {
        name = document.createElement('span');
      }
      name.className = 'source-name';
      name.textContent = source.label;
      var detail = document.createElement('p');
      detail.className = 'source-text';
      detail.textContent = t(source.text);
      li.appendChild(name);
      li.appendChild(detail);
      listEl.appendChild(li);
    });
    if (live.attribution) {
      feedEl.hidden = false;
      feedEl.textContent = t('src_feed_line', live.attribution);
    } else {
      feedEl.hidden = true;
      feedEl.textContent = '';
    }
  }

  function closeAttribution(focus) {
    var btn = attributionButton;
    attributionCard = null;
    attributionButton = null;
    if (layer) layer.hidden = true;
    setInert(false);
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      if (focus) btn.focus();
    }
  }

  function openAttribution(card, btn) {
    if (!layer || !dialog) return;
    if (attributionButton && attributionButton !== btn) {
      attributionButton.setAttribute('aria-expanded', 'false');
    }
    attributionCard = card;
    attributionButton = btn;
    fillAttribution(card);
    layer.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    setInert(true);
    if (closeBtn) closeBtn.focus();
  }

  function focusableIn(root) {
    return Array.prototype.slice.call(root.querySelectorAll('a[href], button:not([disabled])'))
      .filter(function (el) { return !el.hidden && el.offsetParent !== null; });
  }

  function onDialogTab(event) {
    if (event.key !== 'Tab' || !dialog || layer.hidden) return;
    var items = focusableIn(dialog);
    if (!items.length) return;
    var first = items[0];
    var last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function onKey(event) {
    if (event.key !== 'Escape') return;
    var which = escapeTarget({ attribution: !!attributionCard, card: !!current });
    if (document.documentElement.classList.contains('tour-active')) {
      if (which === 'attribution') {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeAttribution(true);
      }
      return;
    }
    if (!which) return;
    event.preventDefault();
    event.stopPropagation();
    if (which === 'attribution') closeAttribution(true);
    else if (current) restore(current, true);
  }

  function noteFeed(url, body) {
    var key = feedCard(url);
    if (!key || !body || typeof body !== 'object') return;
    var prev = liveByCard[key] || {};
    if (typeof body.attribution === 'string' && body.attribution) prev.attribution = body.attribution;
    if (body.data && typeof body.data.donkiConfigured === 'boolean') prev.donki = body.data.donkiConfigured;
    liveByCard[key] = prev;
    if (attributionCard && cardKey(attributionCard) === key) fillAttribution(attributionCard);
  }

  function makeTools(card) {
    var tools = document.createElement('div');
    tools.className = 'card-head-tools';

    var source = document.createElement('button');
    source.type = 'button';
    source.className = 'card-icon-btn card-source';
    source.setAttribute('aria-haspopup', 'dialog');
    source.setAttribute('aria-expanded', 'false');
    source.setAttribute('aria-controls', 'source-dialog');
    labelSource(source);
    source.appendChild(infoIcon());
    source.addEventListener('click', function (event) {
      event.stopPropagation();
      if (attributionCard === card) closeAttribution(true);
      else openAttribution(card, source);
    });

    var expand = document.createElement('button');
    expand.type = 'button';
    expand.className = 'card-icon-btn card-expand';
    labelExpand(expand, false);
    expand.appendChild(expandIcon());
    expand.addEventListener('click', function (event) {
      event.stopPropagation();
      if (card.classList.contains('is-maximized')) restore(card, true);
      else maximize(card);
    });

    tools.appendChild(source);
    tools.appendChild(expand);
    return tools;
  }

  function placeTools(head, tools) {
    if (head.classList.contains('moon-card-head')) {
      var cluster = document.createElement('div');
      cluster.className = 'card-head-tools';
      var graphic = head.querySelector('.moon-graphic-switch');
      if (graphic) cluster.appendChild(graphic);
      while (tools.firstChild) cluster.appendChild(tools.firstChild);
      head.appendChild(cluster);
      return;
    }
    if (head.classList.contains('swx-head') || head.classList.contains('sol-head')) {
      var cluster = document.createElement('div');
      cluster.className = 'card-head-tools';
      var updated = head.querySelector('.swx-updated, .sol-updated');
      if (updated) cluster.appendChild(updated);
      while (tools.firstChild) cluster.appendChild(tools.firstChild);
      head.appendChild(cluster);
      return;
    }
    head.appendChild(tools);
  }

  function headFor(card) {
    var head = card.querySelector(':scope > .moon-card-head, :scope > .history-header, :scope > .sol-head, :scope > .card-head');
    if (!head) head = card.querySelector(':scope > .swx > .swx-head');
    if (head) return head;
    var heading = card.querySelector(':scope > h2');
    if (!heading) return null;
    head = document.createElement('div');
    head.className = 'card-head';
    heading.parentNode.insertBefore(head, heading);
    head.appendChild(heading);
    return head;
  }

  function mount(card) {
    if (card.querySelector('.card-expand')) return;
    var head = headFor(card);
    if (!head) return;
    placeTools(head, makeTools(card));
  }

  function buildDialog() {
    backdrop = document.createElement('div');
    backdrop.className = 'card-backdrop';
    backdrop.hidden = true;
    backdrop.addEventListener('click', function () {
      if (attributionCard) return;
      if (document.documentElement.classList.contains('tour-active')) return;
      if (current) restore(current, true);
    });

    layer = document.createElement('div');
    layer.className = 'source-layer';
    layer.hidden = true;

    var shade = document.createElement('div');
    shade.className = 'source-backdrop';
    shade.addEventListener('click', function () { closeAttribution(true); });

    dialog = document.createElement('div');
    dialog.className = 'source-dialog';
    dialog.id = 'source-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'source-title');
    dialog.addEventListener('keydown', onDialogTab);

    var head = document.createElement('div');
    head.className = 'source-head';
    var title = document.createElement('h2');
    title.id = 'source-title';
    title.setAttribute('data-i18n', 'src_title');
    title.textContent = t('src_title');
    closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'source-close';
    closeBtn.setAttribute('data-i18n', 'src_close');
    closeBtn.setAttribute('data-i18n-aria', 'src_close');
    closeBtn.textContent = t('src_close');
    closeBtn.addEventListener('click', function () { closeAttribution(true); });
    head.appendChild(title);
    head.appendChild(closeBtn);

    whichEl = document.createElement('p');
    whichEl.className = 'source-which';
    whichEl.id = 'source-which';

    listEl = document.createElement('ul');
    listEl.className = 'source-list';

    feedEl = document.createElement('p');
    feedEl.className = 'source-feed';
    feedEl.hidden = true;

    dialog.appendChild(head);
    dialog.appendChild(whichEl);
    dialog.appendChild(listEl);
    dialog.appendChild(feedEl);
    layer.appendChild(shade);
    layer.appendChild(dialog);
    document.body.appendChild(backdrop);
    document.body.appendChild(layer);
  }

  function init() {
    buildDialog();
    document.querySelectorAll('main .card').forEach(mount);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('orbitly:feed', function (event) {
      var detail = event.detail || {};
      noteFeed(detail.url, detail.body);
    });
    document.addEventListener('orbitly:translated', function () {
      if (attributionCard) fillAttribution(attributionCard);
    });
    document.addEventListener('orbitly:layout-prepare', function (event) {
      var detail = event.detail || {};
      var hidden = detail.hidden || [];
      if (current) restore(current, false);
      if (detail.reason === 'drag' || (attributionCard && hidden.indexOf(cardKey(attributionCard)) !== -1)) {
        closeAttribution(false);
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // After every script has run: layout.js restores maximized cards while it applies the saved order.
  function openLinkedCard() { requestAnimationFrame(openFromHash); }
  if (document.readyState === 'complete') openLinkedCard();
  else window.addEventListener('load', openLinkedCard);
  window.addEventListener('hashchange', openFromHash);
})();
