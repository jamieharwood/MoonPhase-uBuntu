/* Card order and visibility, stored only in this browser.
 *
 * One versioned localStorage record keeps the order and the ids the user
 * hid. Cards a future release adds, and any id missing from a saved order,
 * are appended and shown. Feed cards still use the hidden attribute while
 * they have nothing to show; that stays separate from the user's choice.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'orbitly.card-layout';
  var VERSION = 1;
  var BAND = { swx: true, 'solar-activity': true };
  var HEADS = '.card-head, .moon-card-head, .history-header, .swx-head, .sol-head';
  var SKIP_DRAG = 'button, a, input, select, textarea, label, summary, [role="tab"], [role="radio"], [role="switch"], .card-head-tools, .history-controls';
  var DRAG_THRESHOLD = 8;
  var DRAG_SETTLE_MS = 180;
  var DRAG_DWELL_MS = 36;
  var DRAG_MOVE_PX = 8;
  var BAND_TARGET = '__band__';
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function parseStored(raw) {
    if (typeof raw !== 'string' || !raw) return null;
    var data;
    try { data = JSON.parse(raw); } catch (e) { return null; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    if (data.v !== VERSION) return null;
    if (!Array.isArray(data.order) || !Array.isArray(data.hidden)) return null;
    return { v: VERSION, order: data.order, hidden: data.hidden };
  }

  /** Saved order, plus any current card the record does not mention (shown). */
  function normalize(saved, domIds) {
    var seenDom = {};
    var dom = [];
    (domIds || []).forEach(function (id) {
      if (typeof id !== 'string' || !id || seenDom[id]) return;
      seenDom[id] = true;
      dom.push(id);
    });
    var hiddenMap = {};
    if (saved && Array.isArray(saved.hidden)) {
      saved.hidden.forEach(function (id) {
        if (typeof id === 'string' && seenDom[id]) hiddenMap[id] = true;
      });
    }
    var order = [];
    var seen = {};
    if (saved && Array.isArray(saved.order)) {
      saved.order.forEach(function (id) {
        if (typeof id !== 'string' || !seenDom[id] || seen[id]) return;
        seen[id] = true;
        order.push(id);
      });
    }
    dom.forEach(function (id) {
      if (seen[id]) return;
      order.push(id);
      delete hiddenMap[id];
    });
    return {
      v: VERSION,
      order: order,
      hidden: order.filter(function (id) { return hiddenMap[id]; })
    };
  }

  function move(order, id, delta) {
    var next = (order || []).slice();
    var from = next.indexOf(id);
    var to = from + delta;
    if (from < 0 || to < 0 || to >= next.length) return next;
    var item = next.splice(from, 1)[0];
    next.splice(to, 0, item);
    return next;
  }

  /** Place movingId before beforeId, or at the end when beforeId is empty. */
  function dropBefore(order, movingId, beforeId) {
    var next = (order || []).filter(function (id) { return id !== movingId; });
    if (!beforeId) {
      next.push(movingId);
      return next;
    }
    var at = next.indexOf(beforeId);
    if (at < 0) next.push(movingId);
    else next.splice(at, 0, movingId);
    return next;
  }

  function withHidden(hidden, id, hide) {
    var next = (hidden || []).filter(function (item) { return item !== id; });
    if (hide) next.push(id);
    return next;
  }

  function readStorage(storage) {
    if (!storage) return null;
    try { return parseStored(storage.getItem(STORAGE_KEY)); } catch (e) { return null; }
  }

  function writeStorage(storage, state) {
    if (!storage || !state) return false;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({
        v: VERSION,
        order: state.order,
        hidden: state.hidden
      }));
      return true;
    } catch (e) { return false; }
  }

  function removeStorage(storage) {
    if (!storage) return false;
    try { storage.removeItem(STORAGE_KEY); return true; } catch (e) { return false; }
  }

  function innerInset(rect) {
    var width = rect.right - rect.left;
    var height = rect.bottom - rect.top;
    var ix = Math.min(20, width * 0.2);
    var iy = Math.min(20, height * 0.2);
    if (ix * 2 > width - 8) ix = Math.max(0, (width - 8) / 2);
    if (iy * 2 > height - 8) iy = Math.max(0, (height - 8) / 2);
    return { x: ix, y: iy };
  }

  function rectContains(rect, x, y, insetX, insetY) {
    return x >= rect.left + insetX && x <= rect.right - insetX
      && y >= rect.top + insetY && y <= rect.bottom - insetY;
  }

  /** Card under the pointer, or null while the pointer is still inside the hole. */
  function dragTarget(x, y, placeholderRect, cards) {
    if (placeholderRect && rectContains(placeholderRect, x, y, 0, 0)) return null;
    var hit = null;
    (cards || []).forEach(function (card) {
      if (hit || !card || card.right <= card.left || card.bottom <= card.top) return;
      var inset = innerInset(card);
      if (rectContains(card, x, y, inset.x, inset.y)) hit = card.id;
    });
    return hit;
  }

  /**
   * `stay` leaves the hole where it is. `wait` is a card the pointer has
   * entered but not rested on. `move` is allowed only after that rest.
   * A swap also waits out the settle window, and ignores a pointer that
   * has not moved, so a layout shift cannot throw the hole back.
   */
  function dragIntent(state) {
    if (state.now < state.settleUntil) {
      return { action: 'stay', id: null, hoverId: null, hoverSince: 0, away: !!state.away };
    }
    var id = dragTarget(state.x, state.y, state.placeholder, state.cards);
    if (!id) {
      return { action: 'stay', id: null, hoverId: null, hoverSince: 0, away: true };
    }
    if (!state.moved) {
      return {
        action: 'stay',
        id: null,
        hoverId: state.hoverId || null,
        hoverSince: state.hoverSince || 0,
        away: !!state.away
      };
    }
    if (state.hoverId !== id) {
      return { action: 'wait', id: id, hoverId: id, hoverSince: state.now, away: !!state.away };
    }
    if (state.now - (state.hoverSince || 0) < DRAG_DWELL_MS) {
      return {
        action: 'wait',
        id: id,
        hoverId: id,
        hoverSince: state.hoverSince || 0,
        away: !!state.away
      };
    }
    return { action: 'move', id: id, hoverId: null, hoverSince: 0, away: false };
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    VERSION: VERSION,
    parseStored: parseStored,
    normalize: normalize,
    move: move,
    dropBefore: dropBefore,
    withHidden: withHidden,
    readStorage: readStorage,
    writeStorage: writeStorage,
    removeStorage: removeStorage,
    dragTarget: dragTarget,
    dragIntent: dragIntent,
    DRAG_SETTLE_MS: DRAG_SETTLE_MS,
    DRAG_DWELL_MS: DRAG_DWELL_MS,
    BAND_TARGET: BAND_TARGET
  };
  if (typeof window !== 'undefined') window.OrbitlyLayout = api;
  if (typeof document === 'undefined' || !document.querySelector) return;

  var mainEl = null;
  var bandEl = null;
  var defaults = [];
  var state = { v: VERSION, order: [], hidden: [] };
  var drag = null;
  var placeholder = null;
  var flipGen = 0;

  function t(key) {
    if (window.I18n && typeof I18n.t === 'function') return I18n.t.apply(I18n, arguments);
    return key;
  }

  function storage() {
    try { return window.localStorage; } catch (e) { return null; }
  }

  function cssEscape(value) {
    if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(value);
    return String(value).replace(/[^a-zA-Z0-9_-]/g, '');
  }

  function focusEl(el) {
    if (!el || typeof el.focus !== 'function') return;
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  }

  function cardElements() {
    if (!mainEl) return [];
    return Array.prototype.filter.call(mainEl.querySelectorAll('.card'), function (card) {
      return card.id;
    });
  }

  function cardTitle(card) {
    var heading = card.querySelector('h2');
    if (heading && heading.textContent.trim()) return heading.textContent.trim();
    var label = card.querySelector('.stat-label');
    return label && label.textContent.trim() ? label.textContent.trim() : card.id;
  }

  function gripIcon() {
    var icon = document.createElementNS(SVG_NS, 'svg');
    icon.setAttribute('viewBox', '0 0 16 16');
    icon.setAttribute('aria-hidden', 'true');
    [[5, 3.2], [11, 3.2], [5, 8], [11, 8], [5, 12.8], [11, 12.8]].forEach(function (xy) {
      var dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('cx', String(xy[0]));
      dot.setAttribute('cy', String(xy[1]));
      dot.setAttribute('r', '1.15');
      dot.setAttribute('fill', 'currentColor');
      icon.appendChild(dot);
    });
    return icon;
  }

  function headFor(card) {
    return card.querySelector(':scope > .moon-card-head, :scope > .history-header, :scope > .sol-head, :scope > .card-head, :scope > .swx > .swx-head');
  }

  function onHandleKey(event) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    var card = event.currentTarget.closest('.card');
    if (!card || !card.id) return;
    event.preventDefault();
    var delta = event.key === 'ArrowUp' ? -1 : 1;
    var next = move(state.order, card.id, delta);
    if (next.join('\n') === state.order.join('\n')) return;
    state.order = next;
    apply({ focus: { id: card.id, kind: 'handle' } });
  }

  function mountHandles() {
    cardElements().forEach(function (card) {
      if (card.querySelector('.card-drag')) return;
      var head = headFor(card);
      if (!head) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'card-drag';
      btn.setAttribute('data-i18n-aria', 'layout_drag');
      btn.setAttribute('data-i18n-title', 'layout_drag');
      btn.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown');
      var label = t('layout_drag');
      btn.setAttribute('aria-label', label);
      btn.title = label;
      btn.appendChild(gripIcon());
      btn.addEventListener('keydown', onHandleKey);
      btn.addEventListener('dragstart', function (event) { event.preventDefault(); });
      head.insertBefore(btn, head.firstChild);
    });
  }

  function moveButton(id, dir, name, disabled) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'layout-move';
    btn.setAttribute('data-move', dir);
    btn.setAttribute('data-id', id);
    var key = dir === 'up' ? 'layout_move_up_card' : 'layout_move_down_card';
    var label = t(key, name);
    btn.setAttribute('aria-label', label);
    btn.title = label;
    if (disabled) btn.disabled = true;
    btn.addEventListener('mousedown', function (event) { event.preventDefault(); });
    var icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = dir === 'up' ? '↑' : '↓';
    btn.appendChild(icon);
    btn.addEventListener('click', function () {
      var delta = dir === 'up' ? -1 : 1;
      var next = move(state.order, id, delta);
      if (next.join('\n') === state.order.join('\n')) return;
      state.order = next;
      apply({ focus: { id: id, kind: dir } });
    });
    return btn;
  }

  function showSwitch(id, name, shown) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'switch layout-switch';
    btn.setAttribute('role', 'switch');
    btn.setAttribute('data-id', id);
    btn.setAttribute('aria-checked', shown ? 'true' : 'false');
    var label = t('layout_show_card', name);
    btn.setAttribute('aria-label', label);
    btn.title = shown ? t('layout_hide_card', name) : label;
    var knob = document.createElement('span');
    knob.className = 'switch-knob';
    knob.setAttribute('aria-hidden', 'true');
    btn.appendChild(knob);
    btn.addEventListener('mousedown', function (event) { event.preventDefault(); });
    btn.addEventListener('click', function () {
      var hide = btn.getAttribute('aria-checked') === 'true';
      state.hidden = withHidden(state.hidden, id, hide);
      apply({ focus: { id: id, kind: 'show' } });
    });
    return btn;
  }

  function renderSettings(focus) {
    var list = document.getElementById('layout-list');
    if (!list) return;
    list.textContent = '';
    state.order.forEach(function (id, index) {
      var card = document.getElementById(id);
      if (!card || !mainEl.contains(card)) return;
      var name = cardTitle(card);
      var row = document.createElement('li');
      row.className = 'layout-row';
      row.setAttribute('data-id', id);
      var label = document.createElement('span');
      label.className = 'layout-name';
      label.textContent = name;
      label.title = name;
      var actions = document.createElement('span');
      actions.className = 'layout-actions';
      actions.appendChild(moveButton(id, 'up', name, index === 0));
      actions.appendChild(moveButton(id, 'down', name, index === state.order.length - 1));
      actions.appendChild(showSwitch(id, name, state.hidden.indexOf(id) === -1));
      row.appendChild(label);
      row.appendChild(actions);
      list.appendChild(row);
    });
    if (!focus || !focus.id) return;
    if (focus.kind === 'handle') {
      focusEl(document.querySelector('#' + cssEscape(focus.id) + ' .card-drag'));
      return;
    }
    var menu = document.getElementById('menu-dropdown');
    if (menu && menu.hidden) return;
    var row = list.querySelector('.layout-row[data-id="' + cssEscape(focus.id) + '"]');
    if (!row) return;
    var target = null;
    if (focus.kind === 'show') target = row.querySelector('.layout-switch');
    else target = row.querySelector('.layout-move[data-move="' + focus.kind + '"]');
    if (target && target.disabled) target = row.querySelector('button:not(:disabled)');
    focusEl(target);
  }

  function flattenBand() {
    if (!bandEl || !bandEl.parentNode) return;
    var scrollY = window.scrollY || document.documentElement.scrollTop || 0;
    var parent = bandEl.parentNode;
    while (bandEl.firstChild) parent.insertBefore(bandEl.firstChild, bandEl);
    bandEl.remove();
    if ((window.scrollY || 0) !== scrollY) window.scrollTo(0, scrollY);
  }

  function placeCards() {
    var scrollY = window.scrollY || document.documentElement.scrollTop || 0;
    var byId = {};
    cardElements().forEach(function (card) { byId[card.id] = card; });
    flattenBand();
    var sequence = [];
    state.order.forEach(function (id) {
      if (byId[id]) sequence.push(byId[id]);
    });
    cardElements().forEach(function (card) {
      if (state.order.indexOf(card.id) === -1) sequence.push(card);
    });
    var i = 0;
    while (i < sequence.length) {
      if (BAND[sequence[i].id]) {
        var run = [];
        while (i < sequence.length && BAND[sequence[i].id]) run.push(sequence[i++]);
        var bandVisible = run.some(function (card) {
          return !card.classList.contains('is-layout-hidden') && !card.hidden;
        });
        if (run.length >= 2 && bandEl && bandVisible) {
          run.forEach(function (card) { bandEl.appendChild(card); });
          mainEl.appendChild(bandEl);
        } else {
          run.forEach(function (card) { mainEl.appendChild(card); });
        }
      } else {
        mainEl.appendChild(sequence[i++]);
      }
    }
    var empty = document.getElementById('layout-empty');
    if (empty) mainEl.appendChild(empty);
    if ((window.scrollY || 0) !== scrollY) window.scrollTo(0, scrollY);
  }

  function refit(ids) {
    if (!ids.length) return;
    function fire() {
      ids.forEach(function (id) {
        var card = document.getElementById(id);
        if (!card || card.hidden || card.classList.contains('is-layout-hidden')) return;
        document.dispatchEvent(new CustomEvent('orbitly:card-layout', {
          detail: { id: id, maximized: card.classList.contains('is-maximized'), shown: true }
        }));
      });
    }
    requestAnimationFrame(function () {
      fire();
      requestAnimationFrame(fire);
    });
  }

  function apply(opts) {
    opts = opts || {};
    document.dispatchEvent(new CustomEvent('orbitly:layout-prepare', {
      detail: { hidden: state.hidden.slice(), reason: opts.reason || 'apply' }
    }));
    var revealed = [];
    state.order.forEach(function (id) {
      var card = document.getElementById(id);
      if (!card) return;
      var hide = state.hidden.indexOf(id) !== -1;
      var wasHidden = card.classList.contains('is-layout-hidden');
      card.classList.toggle('is-layout-hidden', hide);
      if (hide) card.setAttribute('aria-hidden', 'true');
      else card.removeAttribute('aria-hidden');
      if (wasHidden && !hide) revealed.push(id);
    });
    placeCards();
    var anyShown = state.order.some(function (id) { return state.hidden.indexOf(id) === -1; });
    var empty = document.getElementById('layout-empty');
    if (empty) empty.hidden = anyShown;
    renderSettings(opts.focus);
    if (opts.save !== false) writeStorage(storage(), state);
    if (opts.refit !== false) {
      var visible = state.order.filter(function (id) { return state.hidden.indexOf(id) === -1; });
      refit(revealed.length ? revealed : visible);
    }
  }

  function resetLayout() {
    state = normalize(null, defaults.slice());
    removeStorage(storage());
    var menu = document.getElementById('menu-dropdown');
    var focus = menu && !menu.hidden
      ? { id: state.order[0], kind: 'show' }
      : { id: state.order[0], kind: 'handle' };
    apply({ save: false, focus: focus });
  }

  function openSettings() {
    document.dispatchEvent(new CustomEvent('orbitly:open-settings', { detail: { focus: 'layout' } }));
  }

  function mountEmpty() {
    if (document.getElementById('layout-empty')) return;
    var box = document.createElement('div');
    box.id = 'layout-empty';
    box.className = 'layout-empty';
    box.hidden = true;
    var title = document.createElement('p');
    title.className = 'layout-empty-title';
    title.setAttribute('data-i18n', 'layout_empty');
    title.textContent = t('layout_empty');
    var hint = document.createElement('p');
    hint.className = 'settings-row-hint';
    hint.setAttribute('data-i18n', 'layout_empty_hint');
    hint.textContent = t('layout_empty_hint');
    var actions = document.createElement('div');
    actions.className = 'layout-empty-actions';
    var open = document.createElement('button');
    open.type = 'button';
    open.className = 'location-btn';
    open.id = 'layout-empty-settings';
    open.setAttribute('data-i18n', 'layout_open_settings');
    open.textContent = t('layout_open_settings');
    open.addEventListener('click', function (event) {
      event.stopPropagation();
      openSettings();
    });
    var reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'location-btn';
    reset.id = 'layout-empty-reset';
    reset.setAttribute('data-i18n', 'layout_reset');
    reset.textContent = t('layout_reset');
    reset.addEventListener('click', function (event) {
      event.stopPropagation();
      resetLayout();
    });
    actions.appendChild(open);
    actions.appendChild(reset);
    box.appendChild(title);
    box.appendChild(hint);
    box.appendChild(actions);
    mainEl.appendChild(box);
  }

  function bindReset() {
    var button = document.getElementById('layout-reset');
    if (!button) return;
    button.addEventListener('mousedown', function (event) { event.preventDefault(); });
    button.addEventListener('click', function (event) {
      event.stopPropagation();
      resetLayout();
    });
  }

  function visibleCards() {
    return cardElements().filter(function (card) {
      return card !== drag.card && !card.hidden && !card.classList.contains('is-layout-hidden');
    });
  }

  function slotRects() {
    var skipInner = !BAND[drag.card.id];
    var list = [];
    visibleCards().forEach(function (card) {
      if (skipInner && card.closest('.space-weather-band')) return;
      var rect = card.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      list.push({ id: card.id, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    });
    if (!skipInner || !bandEl || !bandEl.parentNode || bandEl.classList.contains('is-band-parked')) return list;
    var shown = false;
    Array.prototype.forEach.call(bandEl.children, function (child) {
      if (!child.classList || !child.classList.contains('card') || child === drag.card) return;
      if (!child.hidden && !child.classList.contains('is-layout-hidden')) shown = true;
    });
    var band = bandEl.getBoundingClientRect();
    if (shown && band.width >= 2 && band.height >= 2) {
      list.push({ id: BAND_TARGET, left: band.left, top: band.top, right: band.right, bottom: band.bottom });
    }
    return list;
  }

  function spansFullWidth(node) {
    if (!node || !node.classList) return false;
    if (node.classList.contains('history-card') || node.classList.contains('space-weather-band')) return true;
    var style = window.getComputedStyle(node);
    return style.gridColumnStart === '1' && style.gridColumnEnd === '-1';
  }

  function wantsBefore(node, x, y) {
    var rect = node.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    var midX = rect.left + rect.width / 2;
    var midY = rect.top + rect.height / 2;
    var nx = (x - midX) / (rect.width / 2);
    var ny = (y - midY) / (rect.height / 2);
    var vertical = spansFullWidth(node);
    if (!vertical && placeholder) {
      var hole = placeholder.getBoundingClientRect();
      var sameRow = Math.abs((hole.top + hole.height / 2) - midY) < Math.min(rect.height, hole.height) * 0.55;
      vertical = !(sameRow && Math.abs(nx) >= Math.abs(ny));
    } else {
      vertical = true;
    }
    if ((vertical ? Math.abs(ny) : Math.abs(nx)) < 0.18) return null;
    return vertical ? ny < 0 : nx < 0;
  }

  function nextVisibleSlot(node) {
    var el = node.nextElementSibling;
    while (el) {
      if (el === placeholder) return el;
      if (el !== drag.card && !el.classList.contains('is-dragging') && !el.hidden && !el.classList.contains('is-layout-hidden')
          && (el.classList.contains('card') || el.classList.contains('space-weather-band'))) return el;
      el = el.nextElementSibling;
    }
    return null;
  }

  function flipNodes(extraParent) {
    var parents = [];
    if (placeholder && placeholder.parentNode) parents.push(placeholder.parentNode);
    if (extraParent && parents.indexOf(extraParent) === -1) parents.push(extraParent);
    var nodes = [];
    parents.forEach(function (parent) {
      Array.prototype.forEach.call(parent.children, function (el) {
        if (!el.classList || el === drag.card || el.classList.contains('is-dragging')) return;
        if (el !== placeholder && !el.classList.contains('card') && !el.classList.contains('space-weather-band')) return;
        if (el === placeholder || el.getClientRects().length) nodes.push(el);
      });
    });
    return nodes;
  }

  function clearFlipStyles() {
    flipGen += 1;
    if (!mainEl) return;
    Array.prototype.forEach.call(mainEl.querySelectorAll('.card, .layout-placeholder, .space-weather-band'), function (el) {
      if (el.classList.contains('is-dragging')) return;
      el.style.transition = '';
      el.style.transform = '';
    });
  }

  function playFlip(nodes, first) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var gen = flipGen;
    nodes.forEach(function (el, i) {
      var origin = first[i];
      if (!origin || !el.isConnected) return;
      var next = el.getBoundingClientRect();
      if (next.width < 1 && next.height < 1) return;
      var dx = origin.left - next.left;
      var dy = origin.top - next.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      el.style.transition = 'none';
      el.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0)';
    });
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (gen !== flipGen) return;
        nodes.forEach(function (el) {
          if (!el.isConnected || !el.style.transform) return;
          el.style.transition = 'transform 120ms ease';
          el.style.transform = '';
          el.addEventListener('transitionend', function done(event) {
            if (event.propertyName !== 'transform') return;
            el.removeEventListener('transitionend', done);
            if (gen !== flipGen) return;
            el.style.transition = '';
          });
        });
      });
    });
  }

  function parkEmptyBand() {
    if (!bandEl || !bandEl.parentNode) return;
    var alive = false;
    Array.prototype.forEach.call(bandEl.children, function (child) {
      if (child === placeholder) alive = true;
      else if (child.classList && child.classList.contains('card') && child !== drag.card
          && !child.hidden && !child.classList.contains('is-layout-hidden')) alive = true;
    });
    bandEl.classList.toggle('is-band-parked', !alive);
  }

  function releaseBand() {
    if (bandEl) bandEl.classList.remove('is-band-parked');
  }

  function shiftPlaceholderTo(node, x, y) {
    var parent = node.parentNode;
    if (!parent || !placeholder) return false;
    var before = wantsBefore(node, x, y);
    if (before === null) return false;
    if (placeholder.parentNode === parent) {
      if (before && nextVisibleSlot(placeholder) === node) return false;
      if (!before && nextVisibleSlot(node) === placeholder) return false;
    }
    var ref = before ? node : node.nextSibling;
    if (ref === placeholder) return false;
    clearFlipStyles();
    var watch = flipNodes(parent);
    var first = watch.map(function (el) { return el.getBoundingClientRect(); });
    parent.insertBefore(placeholder, ref);
    parkEmptyBand();
    playFlip(watch, first);
    return true;
  }

  function considerPlaceholder() {
    if (!drag || !drag.started || !placeholder || !placeholder.parentNode) return;
    var hole = placeholder.getBoundingClientRect();
    var intent = dragIntent({
      now: performance.now(),
      settleUntil: drag.settleUntil,
      moved: !!(drag.movedSinceSwap || drag.scrolledSinceSwap),
      x: drag.lastX,
      y: drag.lastY,
      placeholder: { left: hole.left, top: hole.top, right: hole.right, bottom: hole.bottom },
      cards: slotRects(),
      hoverId: drag.hoverId,
      hoverSince: drag.hoverSince,
      away: drag.away
    });
    if (intent.action !== 'move') {
      drag.hoverId = intent.hoverId;
      drag.hoverSince = intent.hoverSince;
      drag.away = intent.away;
      return;
    }
    var node = intent.id === BAND_TARGET ? bandEl : document.getElementById(intent.id);
    if (!node || node === drag.card) {
      drag.hoverId = null;
      return;
    }
    var movedHole = shiftPlaceholderTo(node, drag.lastX, drag.lastY);
    if (!movedHole) return;
    drag.away = false;
    drag.hoverId = null;
    drag.hoverSince = 0;
    drag.movedSinceSwap = false;
    drag.scrolledSinceSwap = false;
    drag.anchorX = drag.lastX;
    drag.anchorY = drag.lastY;
    drag.settleUntil = performance.now() + DRAG_SETTLE_MS;
  }

  function positionFloat(clientX, clientY) {
    drag.card.style.transform = 'translate3d(' + (clientX - drag.offsetX) + 'px,' + (clientY - drag.offsetY) + 'px,0)';
  }

  function startLoop() {
    function tick() {
      if (!drag || !drag.started) return;
      var y = drag.lastY;
      var view = window.innerHeight || 0;
      var edge = 80;
      if (view > edge * 2) {
        var dir = 0;
        if (y < edge) dir = -1;
        else if (y > view - edge) dir = 1;
        if (dir) {
          var depth = dir < 0 ? (edge - y) / edge : (y - (view - edge)) / edge;
          var before = window.scrollY || 0;
          window.scrollBy(0, dir * Math.round(3 + Math.min(1, Math.max(0, depth)) * 14));
          if ((window.scrollY || 0) !== before) drag.scrolledSinceSwap = true;
        }
      }
      considerPlaceholder();
      drag.raf = requestAnimationFrame(tick);
    }
    drag.raf = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (!drag || !drag.raf) return;
    cancelAnimationFrame(drag.raf);
    drag.raf = 0;
  }

  function beginDrag(event) {
    var card = drag.card;
    document.dispatchEvent(new CustomEvent('orbitly:layout-prepare', {
      detail: { hidden: state.hidden.slice(), reason: 'drag' }
    }));
    var rect = card.getBoundingClientRect();
    placeholder = document.createElement('div');
    placeholder.className = 'layout-placeholder';
    placeholder.setAttribute('aria-hidden', 'true');
    ['history-card', 'moon-card', 'near-card', 'tides-card'].forEach(function (name) {
      if (card.classList.contains(name)) placeholder.classList.add(name);
    });
    placeholder.style.height = Math.max(72, Math.round(rect.height)) + 'px';
    drag.offsetX = event.clientX - rect.left;
    drag.offsetY = event.clientY - rect.top;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    drag.anchorX = event.clientX;
    drag.anchorY = event.clientY;
    drag.movedSinceSwap = false;
    drag.scrolledSinceSwap = false;
    drag.hoverId = null;
    drag.hoverSince = 0;
    drag.away = true;
    drag.settleUntil = performance.now();
    card.classList.add('is-dragging');
    card.style.width = Math.round(rect.width) + 'px';
    card.style.height = Math.round(rect.height) + 'px';
    positionFloat(event.clientX, event.clientY);
    document.documentElement.classList.add('is-card-dragging');
    if (card.parentNode) card.parentNode.insertBefore(placeholder, card);
    if (mainEl) mainEl.appendChild(card);
    parkEmptyBand();
    drag.started = true;
    var cap = event.target;
    if (cap && cap.setPointerCapture) {
      try {
        cap.setPointerCapture(event.pointerId);
        drag.cap = cap;
      } catch (err) {}
    }
    startLoop();
  }

  function clearDragStyles(card) {
    card.classList.remove('is-dragging');
    card.style.width = '';
    card.style.height = '';
    card.style.left = '';
    card.style.top = '';
    card.style.transform = '';
    document.documentElement.classList.remove('is-card-dragging');
  }

  function removePlaceholder() {
    if (placeholder && placeholder.parentNode) placeholder.parentNode.removeChild(placeholder);
    placeholder = null;
  }

  function idsFromDom() {
    var ids = [];
    var seen = {};
    cardElements().forEach(function (card) {
      if (!card.id || seen[card.id]) return;
      seen[card.id] = true;
      ids.push(card.id);
    });
    state.order.forEach(function (id) {
      if (!seen[id]) ids.push(id);
    });
    return ids;
  }

  function swallowClick(event) {
    event.preventDefault();
    event.stopPropagation();
    document.removeEventListener('click', swallowClick, true);
  }

  function finishDrag(event, commit) {
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    var card = drag.card;
    var started = drag.started;
    var cap = drag.cap;
    var pointerId = drag.pointerId;
    stopLoop();
    if (cap && cap.releasePointerCapture) {
      try { cap.releasePointerCapture(pointerId); } catch (err) {}
    }
    drag = null;
    clearFlipStyles();
    releaseBand();
    if (!started) return;
    if (commit && placeholder && placeholder.parentNode) {
      placeholder.replaceWith(card);
      placeholder = null;
      clearDragStyles(card);
      state.order = idsFromDom();
      document.addEventListener('click', swallowClick, true);
      setTimeout(function () { document.removeEventListener('click', swallowClick, true); }, 0);
      apply({ reason: 'drop' });
      return;
    }
    clearDragStyles(card);
    removePlaceholder();
    apply({ save: false, reason: 'cancel' });
  }

  function onPointerDown(event) {
    if (drag) return;
    if (event.button != null && event.button !== 0) return;
    if (!event.target || !event.target.closest) return;
    var handle = event.target.closest('.card-drag');
    var head = event.target.closest(HEADS);
    if (!head || !mainEl || !mainEl.contains(head)) return;
    var card = head.closest('.card');
    if (!card || !card.id || card.classList.contains('is-maximized')) return;
    if (card.classList.contains('is-layout-hidden') || card.hidden) return;
    if (!handle) {
      if (event.pointerType && event.pointerType !== 'mouse') return;
      if (event.target.closest(SKIP_DRAG)) return;
    }
    drag = {
      card: card,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      started: false,
      handle: handle
    };
  }

  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.started) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_THRESHOLD) return;
      beginDrag(event);
    }
    if (!drag || !drag.started) return;
    event.preventDefault();
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (Math.hypot(event.clientX - drag.anchorX, event.clientY - drag.anchorY) >= DRAG_MOVE_PX) {
      drag.movedSinceSwap = true;
    }
    positionFloat(event.clientX, event.clientY);
    considerPlaceholder();
  }

  function onPointerUp(event) {
    finishDrag(event, event.type !== 'pointercancel');
  }

  function onKeyDown(event) {
    if (!drag || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    finishDrag(null, false);
  }

  function init() {
    mainEl = document.querySelector('main.card-grid');
    if (!mainEl) return;
    bandEl = document.querySelector('.space-weather-band');
    defaults = cardElements().map(function (card) { return card.id; });
    mountHandles();
    mountEmpty();
    bindReset();
    state = normalize(readStorage(storage()), defaults);
    apply({ save: false, refit: false });
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointermove', onPointerMove, { passive: false });
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerUp);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('orbitly:translated', function () { renderSettings(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
