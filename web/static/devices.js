/* Devices page: the owner key, pairing, and a preview of each display's card. */
(function () {
  'use strict';

  var t = function (key) {
    if (!window.I18n) return key;
    return I18n.t.apply(I18n, arguments);
  };
  if (window.I18n) I18n.apply(document);

  var shown = false;
  var keyStatus = document.getElementById('key-status');
  var pairStatus = document.getElementById('pair-status');
  var virtualStatus = document.getElementById('virtual-status');
  var lastDevices = [];
  var devicesLoaded = false;
  var chain = Promise.resolve();

  function enqueue(task) {
    chain = chain.then(task, task);
    return chain;
  }

  function key() { return OrbitlyOwner.ensure(); }

  function headers() {
    return { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' };
  }

  function paintKey() {
    var value = key();
    document.getElementById('key-value').textContent = shown ? value : '••••••••-••••-••••-••••-••••••••••••';
    document.getElementById('key-show').textContent = shown ? t('dev_key_hide') : t('dev_key_show');
    var wrap = document.getElementById('key-qr');
    wrap.hidden = !shown;
    if (shown) drawQr(document.getElementById('key-qr-canvas'), location.origin + '/devices#key=' + value);
  }

  function drawQr(canvas, text) {
    if (typeof qrcode !== 'function' || !canvas) return;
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

  var ERRORS = {
    code_rejected: 'dev_pair_bad',
    too_many_devices: 'dev_pair_full',
    too_many_virtual: 'dev_pair_virtual_full',
    too_many_requests: 'dev_pair_rate',
    invalid_key: 'dev_key_bad',
    already_paired: 'dev_pair_bad',
    not_found: 'dev_pair_bad'
  };

  function explain(body) {
    var code = body && body.error;
    return t(ERRORS[code] || 'dev_pair_bad');
  }

  function importHash() {
    var hash = location.hash || '';
    var keyMatch = hash.match(/^#key=([0-9a-f-]{36})$/i);
    if (keyMatch && OrbitlyOwner.valid(keyMatch[1])) {
      OrbitlyOwner.set(keyMatch[1]);
      history.replaceState(null, '', location.pathname + location.search);
      keyStatus.textContent = t('dev_saved');
    }
    var pair = hash.match(/^#pair=([23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8})$/i);
    if (pair) {
      document.getElementById('pair-code').value = pair[1].toUpperCase();
      history.replaceState(null, '', location.pathname + location.search);
      claim(pair[1]);
    }
  }

  function claim(code) {
    pairStatus.textContent = '';
    fetch('/api/devices/pair/claim', { method: 'POST', headers: headers(), body: JSON.stringify({ code: code }) })
      .then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (body) {
          if (!response.ok) throw body;
          pairStatus.textContent = t('dev_pair_ok');
          document.getElementById('pair-code').value = '';
          load();
        });
      })
      .catch(function (body) { pairStatus.textContent = explain(body); });
  }

  function load() {
    return fetch('/api/devices', { headers: headers(), cache: 'no-store' })
      .then(function (response) {
        return response.json().then(function (body) {
          if (!response.ok) throw body;
          lastDevices = body.devices || [];
          devicesLoaded = true;
          render(body);
        });
      })
      .catch(function (body) {
        if (body && body.error) pairStatus.textContent = explain(body);
      });
  }

  function readSlot(key) {
    try { return JSON.parse(localStorage.getItem(key) || '{}'); }
    catch (e) { return {}; }
  }

  function ownerNames(devices) {
    if (!devicesLoaded) return null;
    var names = {};
    (devices || []).forEach(function (device) {
      if (device && device.id) names[device.id] = device.name || '';
    });
    return names;
  }

  function slotEntry(slot) {
    var entries = [];
    try {
      entries = OrbitlyDeviceSlots.entries(Object.keys(localStorage), readSlot, ownerNames(lastDevices));
    } catch (e) { return null; }
    for (var i = 0; i < entries.length; i++) if (entries[i].slot === slot) return entries[i];
    return null;
  }

  function renderVirtual(devices) {
    if (!window.OrbitlyDeviceSlots) return;
    var names = ownerNames(devices);
    var list = document.getElementById('virtual-list');
    var heading = document.getElementById('virtual-heading');
    var entries = [];
    try {
      entries = OrbitlyDeviceSlots.entries(Object.keys(localStorage), readSlot, names);
    } catch (e) { entries = []; }
    var empty = entries.length === 0;
    list.hidden = empty;
    heading.hidden = empty;
    list.textContent = '';
    entries.forEach(function (entry) {
      var item = document.createElement('li');
      var slotLabel = document.createElement('span');
      slotLabel.className = 'virtual-slot';
      slotLabel.textContent = t('dev_virtual_slot', entry.slot);
      var name = document.createElement('span');
      name.className = 'virtual-name';
      name.textContent = entry.name;
      item.appendChild(slotLabel);
      item.appendChild(name);
      if (entry.onOwner === false) {
        var badge = document.createElement('span');
        badge.className = 'virtual-badge';
        badge.textContent = t('dev_virtual_unpaired');
        item.appendChild(badge);
      }
      var actions = document.createElement('span');
      actions.className = 'virtual-actions';
      var link = document.createElement('a');
      link.href = entry.href;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = t('dev_virtual_open');
      var removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'danger';
      removeBtn.textContent = t('dev_virtual_remove');
      removeBtn.addEventListener('click', function () { forgetSlot(entry); });
      actions.appendChild(link);
      actions.appendChild(removeBtn);
      item.appendChild(actions);
      list.appendChild(item);
    });
  }

  function clearLocalSlot(slot) {
    var keys = [];
    try { keys = OrbitlyDeviceSlots.keysForSlot(slot, Object.keys(localStorage)); }
    catch (e) { keys = [OrbitlyDeviceSlots.stateKey(slot)]; }
    keys.forEach(function (key) {
      try { localStorage.removeItem(key); } catch (e) {}
    });
  }

  function tellRemoved(slot) {
    try {
      var channel = new BroadcastChannel(OrbitlyDeviceSlots.CHANNEL);
      channel.postMessage({ type: 'removed', slot: slot });
      channel.close();
    } catch (e) {}
  }

  function dropSlot(slot, revokeId) {
    clearLocalSlot(slot);
    tellRemoved(slot);
    renderVirtual(lastDevices);
    if (!revokeId) return;
    fetch('/api/devices/' + encodeURIComponent(revokeId), { method: 'DELETE', headers: headers() })
      .then(function () { return load(); })
      .catch(function () { return load(); });
  }

  function forgetSlot(entry) {
    if (!window.confirm(t('dev_virtual_remove_confirm'))) return;
    var ready = devicesLoaded ? Promise.resolve() : load();
    Promise.resolve(ready).then(function () {
      var fresh = slotEntry(entry.slot) || entry;
      var revokeId = devicesLoaded && OrbitlyDeviceSlots.shouldRevoke(fresh) ? fresh.deviceId : '';
      dropSlot(entry.slot, revokeId);
    }).catch(function () {
      dropSlot(entry.slot, '');
    });
  }

  function openVirtual() {
    var stored = [];
    var open = [];
    try { stored = OrbitlyDeviceSlots.storedSlots(Object.keys(localStorage)); }
    catch (e) { stored = []; }
    try { open = OrbitlyDeviceSlots.openSlots(OrbitlyDeviceSlots.readPresence(localStorage), Date.now()); }
    catch (e) { open = []; }
    var slot = OrbitlyDeviceSlots.lowestFree(stored, open);
    if (slot === null) {
      virtualStatus.textContent = t('dev_virtual_full');
      return;
    }
    virtualStatus.textContent = '';
    var opened = window.open(OrbitlyDeviceSlots.href(slot), '_blank');
    if (opened) opened.opener = null;
    else location.assign(OrbitlyDeviceSlots.href(slot));
  }

  function tellDisplays() {
    try { localStorage.setItem(OrbitlyDeviceSlots.CHANGED_KEY, String(Date.now())); }
    catch (e) {}
    try {
      var channel = new BroadcastChannel(OrbitlyDeviceSlots.CHANNEL);
      channel.postMessage({ type: 'changed' });
      channel.close();
    } catch (e) {}
  }

  function cardNote(body) {
    if (body && body.note === 'none_free') pairStatus.textContent = t('dev_none_free');
    else if (body && body.note === 'pinned') pairStatus.textContent = t('dev_pinned');
    else if (pairStatus.textContent === t('dev_pinned') || pairStatus.textContent === t('dev_none_free')) {
      pairStatus.textContent = '';
    }
  }

  function render(body) {
    var list = document.getElementById('device-list');
    var empty = document.getElementById('device-empty');
    var devices = body.devices || [];
    empty.hidden = devices.length > 0;
    var seen = {};
    devices.forEach(function (device) {
      seen[device.id] = true;
      var card = document.getElementById('device-' + device.id);
      if (!card) {
        card = document.createElement('article');
        card.className = 'device';
        card.id = 'device-' + device.id;
        card.innerHTML = '<div class="device-preview"></div><div><h2></h2><p class="meta"></p><div class="device-actions"></div></div>';
        list.appendChild(card);
      }
      var preview = card.querySelector('.device-preview');
      preview.classList.toggle('is-stale', !!device.previewStale || !device.online);
      var micro = preview.querySelector('orbitly-micro-card');
      if (device.preview) {
        if (!micro) {
          micro = document.createElement('orbitly-micro-card');
          preview.appendChild(micro);
        }
        micro.payload = device.preview;
        if (device.pinnedCard) micro.setAttribute('pinned', '');
        else micro.removeAttribute('pinned');
      } else if (micro) {
        micro.remove();
      }
      var title = card.querySelector('h2');
      var input = title.querySelector('.device-name');
      if (!input) {
        title.textContent = '';
        input = document.createElement('input');
        input.className = 'device-name';
        input.setAttribute('aria-label', t('dev_rename'));
        input.addEventListener('change', function () { rename(device.id, input.value); });
        title.appendChild(input);
      }
      if (document.activeElement !== input && input.value !== (device.name || '')) input.value = device.name || '';
      var badge = title.querySelector('.badge');
      if (device.virtual && !badge) {
        badge = document.createElement('span');
        badge.className = 'badge';
        title.appendChild(badge);
      }
      if (badge) badge.textContent = device.virtual ? t('dev_virtual') : '';
      if (badge && !device.virtual) badge.remove();
      var meta = [];
      meta.push(device.online ? t('dev_online') : t('dev_offline'));
      if (device.state === 'waiting') meta.push(t('dev_place').replace('%1$d', device.queuePosition || 1));
      else if (device.card) meta.push(device.preview && device.preview.title ? device.preview.title : device.card);
      else if (device.lastCard) meta.push(device.lastCard);
      if (device.pinnedCard) meta.push(t('dev_pinned'));
      card.querySelector('.meta').textContent = meta.join(' · ');
      var actions = card.querySelector('.device-actions');
      actions.textContent = '';
      if (device.card || device.pinnedCard) {
        button(actions, device.pinnedCard ? t('dev_unpin') : t('dev_pin'), function () {
          pin(device.id, device.pinnedCard ? null : device.card);
        });
      }
      button(actions, t('dev_next'), function () { act(device.id, 'next'); });
      var revoke = button(actions, t('dev_revoke'), function () {
        if (window.confirm(t('dev_revoke_confirm'))) remove(device.id);
      });
      revoke.classList.add('danger');
    });
    Array.prototype.forEach.call(list.children, function (child) {
      var id = child.id.replace(/^device-/, '');
      if (!seen[id]) child.remove();
    });
    renderVirtual(devices);
  }

  function button(parent, label, onClick) {
    var node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.addEventListener('click', onClick);
    parent.appendChild(node);
    return node;
  }

  function rename(id, name) {
    fetch('/api/devices/' + encodeURIComponent(id), {
      method: 'PATCH', headers: headers(), body: JSON.stringify({ name: name })
    }).then(load);
  }

  function pin(id, card) {
    enqueue(function () {
      return fetch('/api/devices/' + encodeURIComponent(id), {
        method: 'PATCH', headers: headers(), body: JSON.stringify({ pinnedCard: card })
      }).then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (body) {
          if (!response.ok && body && body.error) pairStatus.textContent = explain(body);
          tellDisplays();
          return load();
        });
      }).catch(function () { return load(); });
    });
  }

  function act(id, action) {
    enqueue(function () {
      return fetch('/api/devices/' + encodeURIComponent(id) + '/card', {
        method: 'POST', headers: headers(), body: JSON.stringify({ action: action })
      }).then(function (response) {
        return response.json().then(function (body) {
          cardNote(body);
          tellDisplays();
          return load();
        });
      }).catch(function () { return load(); });
    });
  }

  function remove(id) {
    var slot = null;
    try { slot = OrbitlyDeviceSlots.slotForDevice(Object.keys(localStorage), readSlot, id); }
    catch (e) { slot = null; }
    if (slot != null) {
      clearLocalSlot(slot);
      tellRemoved(slot);
      renderVirtual(lastDevices);
    }
    fetch('/api/devices/' + encodeURIComponent(id), { method: 'DELETE', headers: headers() })
      .then(function () { return load(); })
      .catch(function () { return load(); });
  }

  document.getElementById('key-show').addEventListener('click', function () {
    shown = !shown;
    paintKey();
  });
  document.getElementById('key-copy').addEventListener('click', function () {
    var value = key();
    var done = function () { keyStatus.textContent = t('dev_key_copied'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(value).then(done).catch(done);
    else done();
  });
  document.getElementById('key-rotate').addEventListener('click', function () {
    if (!window.confirm(t('dev_key_rotate_confirm'))) return;
    fetch('/api/devices/owner/rotate', { method: 'POST', headers: headers() })
      .then(function (response) { return response.json(); })
      .then(function (body) {
        if (body.ownerKey) {
          OrbitlyOwner.set(body.ownerKey);
          shown = true;
          paintKey();
          keyStatus.textContent = t('dev_saved');
          load();
        }
      });
  });
  document.getElementById('key-use').addEventListener('click', function () {
    var value = document.getElementById('key-paste').value;
    if (!OrbitlyOwner.set(value)) {
      keyStatus.textContent = t('dev_key_bad');
      return;
    }
    document.getElementById('key-paste').value = '';
    shown = false;
    paintKey();
    keyStatus.textContent = t('dev_saved');
    load();
  });
  document.getElementById('pair-form').addEventListener('submit', function (event) {
    event.preventDefault();
    claim(document.getElementById('pair-code').value.trim());
  });
  document.getElementById('virtual-add').addEventListener('click', openVirtual);
  window.addEventListener('storage', function (event) {
    if (!event.key || event.key.indexOf('orbitly-device-') !== 0) return;
    renderVirtual(lastDevices);
  });

  paintKey();
  importHash();
  renderVirtual([]);
  load();
  setInterval(load, 5000);
})();
