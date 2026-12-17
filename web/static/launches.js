/* Upcoming launches and the next crewed flight.
 * Polls through feeds.js. The snapshot, history, and notifications stay elsewhere.
 */
(function () {
  'use strict';

  var POLL_MS = 30 * 60 * 1000;
  var FINE = { SEC: true, MIN: true, HR: true };
  var STATUS_KEYS = {
    go: 'launch_status_go',
    tbc: 'launch_status_tbc',
    tbd: 'launch_status_tbd',
    hold: 'launch_status_hold',
    success: 'launch_status_success',
    failure: 'launch_status_failure',
    inflight: 'launch_status_inflight',
    partial: 'launch_status_partial',
    partialfailure: 'launch_status_partial'
  };

  function tr(key) {
    if (!window.I18n) return key;
    return I18n.t.apply(I18n, arguments);
  }

  function lang() {
    return window.I18n ? I18n.lang : undefined;
  }

  function statusLabel(status) {
    var abbrev = status && status.abbrev ? String(status.abbrev) : 'TBD';
    var code = abbrev.toLowerCase().replace(/[^a-z]/g, '');
    var key = STATUS_KEYS[code];
    if (!key) return abbrev;
    var label = tr(key);
    return label === key ? abbrev : label;
  }

  function isFine(precision) {
    return !!FINE[precision];
  }

  function whenLabel(launch) {
    var precision = launch && launch.netPrecision ? launch.netPrecision : 'TBD';
    var time = Date.parse(launch && launch.net);
    if (!isFinite(time) || precision === 'TBD') return tr('launch_tbd');
    if (isFine(precision)) return countdown(time);
    if (precision === 'DAY') return formatUtc(time, { day: 'numeric', month: 'long', year: 'numeric' });
    if (precision === 'MONTH') return formatUtc(time, { month: 'long', year: 'numeric' });
    if (precision === 'QUARTER') {
      var date = new Date(time);
      return tr('launch_quarter', String(Math.floor(date.getUTCMonth() / 3) + 1), String(date.getUTCFullYear()));
    }
    if (precision === 'YEAR') return String(new Date(time).getUTCFullYear());
    return tr('launch_tbd');
  }

  function countdown(time) {
    var diff = time - Date.now();
    if (diff <= 0) return tr('launch_past');
    var total = Math.floor(diff / 1000);
    var days = Math.floor(total / 86400);
    var hours = Math.floor((total % 86400) / 3600);
    var mins = Math.floor((total % 3600) / 60);
    var secs = total % 60;
    var clock = pad(hours) + ':' + pad(mins) + ':' + pad(secs);
    if (days > 0) clock = String(days) + ':' + clock;
    return tr('launch_countdown', clock);
  }

  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function formatUtc(time, options) {
    var spec = {};
    Object.keys(options).forEach(function (key) { spec[key] = options[key]; });
    spec.timeZone = 'UTC';
    return new Intl.DateTimeFormat(lang(), spec).format(new Date(time));
  }

  function localClock(time) {
    return new Intl.DateTimeFormat(lang(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(time));
  }

  function utcClock(time) {
    var text = new Intl.DateTimeFormat(lang(), {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC'
    }).format(new Date(time));
    return tr('launch_utc', text);
  }

  function placeLine(launch) {
    var bits = [];
    if (launch.provider) bits.push(launch.provider);
    var where = [launch.padName, launch.padLocation].filter(Boolean).join(', ');
    if (where) bits.push(where);
    return bits.join(' · ');
  }

  function isWebUrl(url) {
    if (!url || typeof url !== 'string') return false;
    var trimmed = url.trim();
    if (!trimmed || /\s/.test(trimmed)) return false;
    var lower = trimmed.toLowerCase();
    return lower.indexOf('https://') === 0 || lower.indexOf('http://') === 0;
  }

  var last = null;
  var timer = null;

  function render() {
    var card = document.getElementById('card-launches');
    var list = document.getElementById('launch-list');
    var launches = last && last.data && last.data.launches;
    var has = !!(launches && launches.length);
    if (card) card.hidden = !has;
    if (!has) {
      if (list) list.textContent = '';
      hideChip();
      stopTimer();
      return;
    }
    if (list) {
      list.textContent = '';
      launches.forEach(function (launch) {
        if (launch) list.appendChild(row(launch));
      });
    }
    paintUpdated();
    paintChip();
    armTimer();
  }

  function row(launch) {
    var item = document.createElement('li');
    item.className = 'launch-row';

    var head = document.createElement('div');
    head.className = 'launch-head';
    var name = document.createElement('span');
    name.className = 'launch-name';
    name.textContent = launch.name || launch.missionName || '';
    head.appendChild(name);

    var chips = document.createElement('span');
    chips.className = 'launch-chips';
    var status = document.createElement('span');
    status.className = 'launch-chip';
    var abbrev = launch.status && launch.status.abbrev ? String(launch.status.abbrev) : 'TBD';
    status.setAttribute('data-status', abbrev.toLowerCase().replace(/[^a-z]/g, '') || 'tbd');
    status.textContent = statusLabel(launch.status);
    chips.appendChild(status);
    if (launch.crewed) {
      var badge = document.createElement('span');
      badge.className = 'launch-chip is-crewed';
      badge.textContent = tr('launch_crewed');
      chips.appendChild(badge);
    }
    head.appendChild(chips);
    item.appendChild(head);

    var when = document.createElement('div');
    when.className = 'launch-when';
    when.setAttribute('data-net', launch.net || '');
    when.setAttribute('data-precision', launch.netPrecision || 'TBD');
    when.textContent = whenLabel(launch);
    item.appendChild(when);

    var time = Date.parse(launch.net);
    if (isFine(launch.netPrecision) && isFinite(time)) {
      var clocks = document.createElement('div');
      clocks.className = 'launch-clocks';
      var local = document.createElement('span');
      local.className = 'launch-local';
      local.textContent = localClock(time);
      var utc = document.createElement('span');
      utc.className = 'launch-utc';
      utc.textContent = utcClock(time);
      clocks.appendChild(local);
      clocks.appendChild(utc);
      item.appendChild(clocks);
    }

    var place = placeLine(launch);
    if (place) {
      var line = document.createElement('div');
      line.className = 'launch-place';
      line.textContent = place;
      item.appendChild(line);
    }

    if (isWebUrl(launch.streamUrl)) {
      var link = document.createElement('a');
      link.className = 'launch-stream';
      link.href = launch.streamUrl.trim();
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = tr('launch_watch');
      item.appendChild(link);
    }
    return item;
  }

  function paintUpdated() {
    var updated = document.getElementById('launch-updated');
    if (!updated) return;
    if (window.OrbitlyFeeds && last && last.fetchedAt) updated.textContent = OrbitlyFeeds.updatedAgo(last.fetchedAt);
    else updated.textContent = '';
  }

  function hideChip() {
    var chip = document.getElementById('next-crew');
    var text = document.getElementById('next-crew-text');
    if (chip) chip.hidden = true;
    if (text) {
      text.textContent = '';
      text.removeAttribute('data-net');
      text.removeAttribute('data-precision');
    }
  }

  function paintChip() {
    var chip = document.getElementById('next-crew');
    var text = document.getElementById('next-crew-text');
    var next = last && last.data && last.data.nextCrewed;
    if (!chip || !text) return;
    if (!next || !next.name) {
      hideChip();
      return;
    }
    chip.hidden = false;
    var when = whenLabel(next);
    text.textContent = when ? next.name + ' · ' + when : next.name;
    text.setAttribute('data-net', next.net || '');
    text.setAttribute('data-precision', next.netPrecision || 'TBD');
  }

  function paintClocks() {
    document.querySelectorAll('.launch-when[data-precision]').forEach(function (el) {
      el.textContent = whenLabel({
        net: el.getAttribute('data-net'),
        netPrecision: el.getAttribute('data-precision')
      });
    });
    paintChip();
    paintUpdated();
  }

  function armTimer() {
    stopTimer();
    var card = document.getElementById('card-launches');
    if (!card || card.hidden) return;
    timer = setInterval(paintClocks, 1000);
  }

  function stopTimer() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function onData(body) {
    var launches = body && body.data && body.data.launches;
    last = launches && launches.length ? body : null;
    render();
  }

  function onError() {
    render();
  }

  function start() {
    if (!document.getElementById('card-launches') || !window.OrbitlyFeeds) return;
    OrbitlyFeeds.poll('/api/launches?limit=8', {
      intervalMs: POLL_MS,
      onData: onData,
      onError: onError
    });
    document.addEventListener('orbitly:translated', render);
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
