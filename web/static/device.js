/* A virtual display. It pairs, heartbeats and releases like a board. */
(function () {
  'use strict';

  var slots = window.OrbitlyDeviceSlots;
  var t = function (key) {
    if (!window.I18n) return key;
    var value = I18n.t.apply(I18n, arguments);
    return value === key ? arguments[1] || key : value;
  };
  if (window.I18n) I18n.apply(document);

  var slotN = slots.parseSlot(new URLSearchParams(location.search).get('slot'));
  var storageKey = slots.stateKey(slotN);
  var tabId = crypto.randomUUID();
  var claimedAt = Date.now();
  var duplicate = false;
  var removed = false;
  var started = false;
  var heard = [];
  var settle = 0;

  function slot() { return slotN; }

  function browserName() {
    return slotN === 0 ? 'Browser' : 'Browser ' + slotN;
  }

  function loadState() {
    try { return JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; }
    catch (e) { return {}; }
  }

  function saveState(next) {
    if (removed) return;
    localStorage.setItem(storageKey, JSON.stringify(next));
  }

  var state = {};
  var heartbeatTimer = 0;
  var pollTimer = 0;
  var presenceTimer = 0;
  var pinned = false;
  var released = false;

  var pairPanel = document.getElementById('pair-panel');
  var waitPanel = document.getElementById('wait-panel');
  var busyPanel = document.getElementById('busy-panel');
  var removedPanel = document.getElementById('removed-panel');
  var stage = document.getElementById('stage');
  var card = document.getElementById('card');
  var caption = document.getElementById('caption');
  var note = document.getElementById('note');

  var channel = null;
  try { channel = new BroadcastChannel(slots.CHANNEL); }
  catch (e) { channel = null; }

  function allRecords() {
    var records = [];
    try { records = slots.readPresence(localStorage); }
    catch (e) { records = []; }
    for (var i = 0; i < heard.length; i++) records.push(heard[i]);
    records.push({ slot: slotN, tabId: tabId, at: claimedAt, seen: Date.now() });
    return records;
  }

  function publish(seen) {
    try {
      localStorage.setItem(slots.openKey(slotN, tabId), JSON.stringify({ at: claimedAt, seen: seen }));
    } catch (e) {}
    if (!channel) return;
    try { channel.postMessage({ type: 'claim', slot: slotN, tabId: tabId, at: claimedAt, seen: seen }); }
    catch (e) {}
  }

  function clearPresence() {
    try { localStorage.removeItem(slots.openKey(slotN, tabId)); }
    catch (e) {}
    if (!channel) return;
    try { channel.postMessage({ type: 'bye', slot: slotN, tabId: tabId }); }
    catch (e) {}
  }

  function nextFree() {
    var stored = [];
    var open = [];
    try { stored = slots.storedSlots(Object.keys(localStorage)); }
    catch (e) { stored = []; }
    try { open = slots.openSlots(allRecords(), Date.now()); }
    catch (e) { open = []; }
    if (open.indexOf(slotN) === -1) open.push(slotN);
    return slots.lowestFree(stored, open);
  }

  function showDuplicate() {
    pairPanel.hidden = true;
    waitPanel.hidden = true;
    stage.hidden = true;
    if (removedPanel) removedPanel.hidden = true;
    busyPanel.hidden = false;
    var free = nextFree();
    var button = document.getElementById('busy-next');
    var none = document.getElementById('busy-none');
    if (free === null) {
      button.hidden = true;
      none.hidden = false;
    } else {
      button.hidden = false;
      none.hidden = true;
      button.onclick = function () { location.assign(slots.href(free)); };
    }
    caption.textContent = browserName();
  }

  function showRemoved() {
    if (removed) return;
    clearTimeout(settle);
    clearInterval(heartbeatTimer);
    clearInterval(pollTimer);
    clearInterval(presenceTimer);
    heartbeatTimer = 0;
    pollTimer = 0;
    presenceTimer = 0;
    if (started && state.secret && !released) release();
    removed = true;
    released = true;
    clearPresence();
    try { localStorage.removeItem(storageKey); } catch (e) {}
    pairPanel.hidden = true;
    waitPanel.hidden = true;
    busyPanel.hidden = true;
    stage.hidden = true;
    if (removedPanel) removedPanel.hidden = false;
    caption.textContent = (state && state.name) || browserName();
  }

  function yieldSlot() {
    if (duplicate || removed) return;
    duplicate = true;
    clearTimeout(settle);
    clearInterval(heartbeatTimer);
    clearInterval(pollTimer);
    clearInterval(presenceTimer);
    released = true;
    clearPresence();
    showDuplicate();
  }

  function onChannel(event) {
    var msg = event.data || {};
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'removed') {
      if (msg.slot === slotN) showRemoved();
      return;
    }
    if (removed) return;
    if (msg.type === 'changed') {
      if (started && !duplicate && state.secret) beat();
      return;
    }
    if (msg.slot !== slotN || !msg.tabId || msg.tabId === tabId) return;
    heard.push({
      slot: msg.slot,
      tabId: msg.tabId,
      at: typeof msg.at === 'number' ? msg.at : Date.now(),
      seen: typeof msg.seen === 'number' ? msg.seen : Date.now()
    });
    if ((msg.type === 'hello' || msg.type === 'claim') && started && !duplicate && channel) {
      try { channel.postMessage({ type: 'busy', slot: slotN, tabId: tabId, at: claimedAt, seen: Date.now() }); }
      catch (e) {}
    }
    if (slots.role(slotN, tabId, allRecords(), Date.now()).duplicate) yieldSlot();
  }

  if (channel) channel.onmessage = onChannel;

  window.addEventListener('storage', function (event) {
    if (!event.key || removed) return;
    if (event.key === storageKey && event.newValue == null) {
      showRemoved();
      return;
    }
    if (event.key === slots.CHANGED_KEY) {
      if (started && !duplicate && !removed && state.secret) beat();
      return;
    }
    var parsed = slots.parseOpenKey(event.key);
    if (!parsed || parsed.slot !== slotN) return;
    if (slots.role(slotN, tabId, allRecords(), Date.now()).duplicate) yieldSlot();
  });

  function deviceHeaders() {
    return { Authorization: 'Device ' + state.deviceId + ' ' + state.secret, 'Content-Type': 'application/json' };
  }

  function captionText() {
    return (state.name || browserName()) + ' · ' + t('dev_virtual');
  }

  function showPair(code) {
    pairPanel.hidden = false;
    waitPanel.hidden = true;
    busyPanel.hidden = true;
    if (removedPanel) removedPanel.hidden = true;
    stage.hidden = true;
    document.getElementById('pair-code').textContent = code;
    drawQr(document.getElementById('pair-qr'), location.origin + '/devices#pair=' + code);
    caption.textContent = captionText();
  }

  function showWait(position) {
    pairPanel.hidden = true;
    waitPanel.hidden = false;
    busyPanel.hidden = true;
    if (removedPanel) removedPanel.hidden = true;
    stage.hidden = true;
    var place = document.getElementById('wait-place');
    place.textContent = position ? t('board_place').replace('%1$d', position) : '';
    caption.textContent = captionText();
  }

  function showCard(body) {
    pairPanel.hidden = true;
    waitPanel.hidden = true;
    busyPanel.hidden = true;
    if (removedPanel) removedPanel.hidden = true;
    stage.hidden = false;
    if (body.micro) card.payload = body.micro;
    pinned = !!body.pinned;
    if (pinned) card.setAttribute('pinned', '');
    else card.removeAttribute('pinned');
    caption.textContent = captionText() + (pinned ? ' · ' + t('dev_pinned') : '');
    if (body.note === 'none_free') flash(t('dev_none_free'));
    else if (body.note === 'pinned') flash(t('dev_pinned'));
  }

  function flash(text) {
    note.hidden = false;
    note.textContent = text;
    clearTimeout(flash.timer);
    flash.timer = setTimeout(function () { note.hidden = true; }, 2200);
  }

  function drawQr(canvas, text) {
    if (typeof qrcode !== 'function') return;
    var qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    var n = qr.getModuleCount();
    var cell = Math.floor(canvas.width / (n + 2));
    var offset = Math.floor((canvas.width - cell * n) / 2);
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#030a1a';
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (qr.isDark(r, c)) ctx.fillRect(offset + c * cell, offset + r * cell, cell, cell);
      }
    }
  }

  function fail(message) {
    caption.textContent = message || t('board_offline');
  }

  function startPair() {
    if (duplicate || removed || !started) return;
    clearInterval(pollTimer);
    var name = state.name || browserName();
    fetch('/api/devices/pair/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: state.deviceId, model: 'virtual', firmware: 'web', name: name })
    }).then(function (response) { return response.json().then(function (body) {
      if (duplicate || removed) return;
      if (response.status === 409 && body.error === 'already_paired') {
        fail(t('board_revoked'));
        return;
      }
      if (!response.ok) { fail(response.status === 429 ? t('dev_pair_rate') : t('board_offline')); return; }
      state.pollToken = body.pollToken;
      state.code = body.code;
      state.name = name;
      delete state.secret;
      saveState(state);
      showPair(body.code);
      pollTimer = setInterval(poll, 2000);
      poll();
    }); }).catch(function () { fail(t('board_offline')); });
  }

  function poll() {
    if (duplicate || removed || !state.pollToken) return;
    fetch('/api/devices/pair/status', { headers: { Authorization: 'Pair ' + state.pollToken }, cache: 'no-store' })
      .then(function (response) { return response.json().then(function (body) {
        if (duplicate || removed) return;
        if (response.status === 410 || response.status === 404) {
          clearInterval(pollTimer);
          delete state.pollToken;
          saveState(state);
          startPair();
          return;
        }
        if (body.secret) {
          clearInterval(pollTimer);
          state.secret = body.secret;
          delete state.pollToken;
          saveState(state);
          openSession();
        }
      }); })
      .catch(function () { fail(t('board_offline')); });
  }

  function openSession() {
    if (duplicate || removed || !started) return;
    post('/api/devices/session').then(apply);
  }

  function beat() {
    if (duplicate || removed || !started || !state.secret || released) return;
    post('/api/devices/session/heartbeat').then(apply);
  }

  var requestGen = 0;

  function post(url, extra) {
    var gen = ++requestGen;
    return fetch(url, {
      method: 'POST',
      headers: deviceHeaders(),
      body: JSON.stringify(extra || {}),
      cache: 'no-store'
    }).then(function (response) {
      if (duplicate || removed || gen !== requestGen) return null;
      if (response.status === 401) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = 0;
        var stored = false;
        try { stored = !!localStorage.getItem(storageKey); } catch (e) { stored = false; }
        if (removed || !stored) {
          showRemoved();
          return null;
        }
        delete state.secret;
        saveState(state);
        startPair();
        return null;
      }
      if (!response.ok) { fail(t('board_offline')); return null; }
      return response.json().then(function (body) {
        return gen === requestGen ? body : null;
      });
    }).catch(function () { if (gen === requestGen) fail(t('board_offline')); return null; });
  }

  function apply(body) {
    if (!body || duplicate || removed) return;
    if (body.state === 'waiting') showWait(body.queuePosition);
    else showCard(body);
    if (!heartbeatTimer && state.secret) schedule(body.heartbeatSeconds || 30);
  }

  function schedule(seconds) {
    clearInterval(heartbeatTimer);
    if (duplicate || removed) return;
    heartbeatTimer = setInterval(beat, Math.max(5, seconds) * 1000);
  }

  function act(action) {
    if (duplicate || removed || !started || !state.secret) return;
    post('/api/devices/session/card', { action: action }).then(apply);
  }

  function release() {
    if (!started || duplicate || removed || !state.secret || released) return;
    released = true;
    var payload = JSON.stringify({ deviceId: state.deviceId, secret: state.secret });
    var blob = new Blob([payload], { type: 'application/json' });
    if (navigator.sendBeacon) navigator.sendBeacon('/api/devices/session/release', blob);
  }

  function recheck() {
    if (duplicate || removed || !started) return;
    publish(Date.now());
    if (slots.role(slotN, tabId, allRecords(), Date.now()).duplicate) yieldSlot();
  }

  function begin() {
    if (duplicate) return;
    if (removed) return;
    if (started) return;
    if (slots.role(slotN, tabId, allRecords(), Date.now()).duplicate) {
      yieldSlot();
      return;
    }
    started = true;
    state = loadState();
    if (!state.deviceId) {
      state.deviceId = crypto.randomUUID();
      state.name = browserName();
      saveState(state);
    } else if (!state.name) {
      state.name = browserName();
      saveState(state);
    }
    caption.textContent = captionText();
    if (state.secret) openSession();
    else if (state.pollToken) { showPair(state.code || ''); pollTimer = setInterval(poll, 2000); poll(); }
    else startPair();
    presenceTimer = setInterval(recheck, 2000);
  }

  var hold = 0;
  document.addEventListener('keydown', function (event) {
    if (event.key === 'ArrowRight') { event.preventDefault(); act('next'); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); act('previous'); }
    else if (event.key === 'Enter' && !event.repeat && !hold) {
      hold = setTimeout(function () { hold = 0; act(pinned ? 'unpin' : 'pin'); }, 600);
    }
  });
  document.addEventListener('keyup', function (event) {
    if (event.key === 'Enter' && hold) { clearTimeout(hold); hold = 0; }
  });

  var touch = null;
  stage.addEventListener('pointerdown', function (event) {
    touch = { x: event.clientX, y: event.clientY, at: Date.now() };
    stage.setPointerCapture && stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointerup', function (event) {
    if (!touch) return;
    var dx = event.clientX - touch.x;
    var dy = event.clientY - touch.y;
    var held = Date.now() - touch.at;
    touch = null;
    if (Math.abs(dx) < 24 && Math.abs(dy) < 24 && held > 550) act(pinned ? 'unpin' : 'pin');
    else if (dx <= -48 && Math.abs(dx) > Math.abs(dy)) act('next');
    else if (dx >= 48 && Math.abs(dx) > Math.abs(dy)) act('previous');
    else if (held < 400) beat();
  });
  stage.addEventListener('pointercancel', function () { touch = null; });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden || duplicate || removed) return;
    recheck();
    if (!started) return;
    if (state.secret) beat();
    else if (state.pollToken) poll();
  });

  window.addEventListener('pagehide', function () {
    clearPresence();
    if (started && !duplicate && !removed) release();
  });

  publish(claimedAt);
  if (channel) {
    try { channel.postMessage({ type: 'hello', slot: slotN, tabId: tabId, at: claimedAt, seen: claimedAt }); }
    catch (e) {}
  }
  if (slots.role(slotN, tabId, allRecords(), Date.now()).duplicate) yieldSlot();
  else settle = setTimeout(begin, 250);
})();
