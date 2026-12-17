(function () {
  'use strict';

  // ── Translations (i18n.js) ─────────────────────────────────────────────────
  var I18n = window.I18n;
  var t = I18n.t;
  var plural = I18n.plural;
  var PHASE_KEYS = {
    'full moon': 'phase_full_moon', 'waning gibbous': 'phase_waning_gibbous', 'last quarter': 'phase_last_quarter',
    'waning crescent': 'phase_waning_crescent', 'new moon': 'phase_new_moon', 'waxing crescent': 'phase_waxing_crescent',
    'first quarter': 'phase_first_quarter', 'waxing gibbous': 'phase_waxing_gibbous'
  };
  /** The server's English phase name in the current language. */
  function phaseLabel(name) {
    var key = PHASE_KEYS[String(name || '').toLowerCase()];
    return key ? t(key) : (name || '—');
  }

  // ── DOM helpers ──────────────────────────────────────────────────────────
  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function flashCard(id) {
    var card = document.getElementById(id);
    if (!card) return;
    card.classList.remove('updated');
    void card.offsetWidth;
    card.classList.add('updated');
  }

  // ── Number formatters ─────────────────────────────────────────────────────
  /** A number with exactly `digits` decimals, using the current language's separators. */
  function fixed(v, digits) {
    return v.toLocaleString(I18n.lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  var KM_PER_AU     = 149597870.7;
  var MILES_PER_AU  = 92955807.273;
  var MILES_PER_KM  = 0.621371;

  function fmtAu(val) {
    return (typeof val === 'number') ? fixed(val, 6) + ' AU' : '—';
  }

  function fmtKm(val) {
    return (typeof val === 'number') ? val.toLocaleString(I18n.lang, { maximumFractionDigits: 0 }) + ' km' : '—';
  }

  function fmtMi(val) {
    return (typeof val === 'number') ? val.toLocaleString(I18n.lang, { maximumFractionDigits: 0 }) + ' mi' : '—';
  }

  /**
   * Format a Solar System–scale distance stored in AU, respecting the unit preference.
   * AU precision defaults to 3 decimals (planets); deep-space probes use 1.
   */
  function fmtDistFromAu(au, decimals) {
    if (typeof au !== 'number') return '—';
    if (currentUnit === 'km') return fmtKm(au * KM_PER_AU);
    if (currentUnit === 'mi') return fmtMi(au * MILES_PER_AU);
    return fixed(au, decimals == null ? 3 : decimals) + ' AU';
  }

  /**
   * Format a near-Earth distance stored in km (Moon, LEO altitudes, JWST).
   * These are never shown in AU — 0.000003 AU is meaningless — so the AU
   * setting falls back to km; only the miles setting converts.
   */
  function fmtNearKm(km) {
    if (typeof km !== 'number' || km <= 0) return '—';
    if (currentUnit === 'mi') return fmtMi(km * MILES_PER_KM);
    return fmtKm(km);
  }

  function helio(sunRelative, fallback) {
    return (typeof sunRelative === 'number' && sunRelative > 0) ? sunRelative : fallback;
  }

  function fmtKmPerSec(val) {
    return (typeof val === 'number') ? fixed(val, 2) + ' km/s' : '—';
  }

  function fmtKmPerHour(val) {
    return (typeof val === 'number') ? val.toLocaleString(I18n.lang, { maximumFractionDigits: 0 }) + ' km/h' : '—';
  }

  /**
   * Format orbital speed (stored in km/s), respecting the current unit preference.
   * AU is not a useful unit for speed, so km/s is used for both 'au' and 'km'.
   */
  function fmtSpeedPerSec(kmPerSec) {
    if (typeof kmPerSec !== 'number') return '—';
    if (currentUnit === 'mi') return fixed(kmPerSec * MILES_PER_KM, 2) + ' mi/s';
    return fixed(kmPerSec, 2) + ' km/s';
  }

  /**
   * Format orbital speed (stored in km/h), respecting the current unit preference.
   */
  function fmtSpeedPerHour(kmPerHour) {
    if (typeof kmPerHour !== 'number') return '—';
    if (currentUnit === 'mi') return (kmPerHour * MILES_PER_KM).toLocaleString(I18n.lang, { maximumFractionDigits: 0 }) + ' mi/h';
    return kmPerHour.toLocaleString(I18n.lang, { maximumFractionDigits: 0 }) + ' km/h';
  }

  function fmtHours(val) {
    return (typeof val === 'number') ? t('w_hours', val.toLocaleString(I18n.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })) : '—';
  }

  function fmtDays(val) {
    if (val === null || val === undefined) return '—';
    return val === 0 ? t('days_today') : plural('days_count', val);
  }

  function fmtKp(val) {
    if (typeof val !== 'number' || val < 0) return '—';
    var label = t(val < 2 ? 'kp_quiet' : val < 4 ? 'kp_unsettled' : val < 5 ? 'kp_active' : 'kp_storm');
    return val.toLocaleString(I18n.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' (' + label + ')';
  }

  // ── Toast notification ────────────────────────────────────────────────────
  var toastTimer = null;
  function showToast(message) {
    var toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove('visible');
      toastTimer = null;
    }, 3000);
  }

  // ── Look and feel ─────────────────────────────────────────────────────────
  var THEME_KEY = 'moonphase-theme';
  var THEMES = {
    dark:   { label: 'theme_classic', color: '#030a1a' },
    light:  { label: 'theme_light',   color: '#f0f4f8' },
    monochrome: { label: 'theme_monochrome', color: '#000000' },
    mission:    { label: 'theme_mission',    color: '#0B3D91' },
    sky:        { label: 'theme_sky',        color: '#00205B' },
    neon:       { label: 'theme_neon',       color: '#000000' },
    daylight:   { label: 'theme_daylight',   color: '#004B87' },
    indigo:     { label: 'theme_indigo',     color: '#001E60' },
    copper:     { label: 'theme_copper',     color: '#1A1410' },
    gold:       { label: 'theme_gold',       color: '#070B16' }
  };
  var themeMenu = document.getElementById('theme-menu');
  var themeCurrent = document.getElementById('theme-current');

  function cssVar(name, fallback) {
    var value = getComputedStyle(document.body).getPropertyValue(name).trim();
    return value || fallback;
  }

  function updateChartTheme() {
    if (monthlyChart && monthlyCache) renderMonthly(monthlyCache.metric, monthlyCache.data);
    if (!historyChart) return;
    var line = cssVar('--chart-line', '#00d4ff');
    var fill = cssVar('--chart-fill', 'rgba(0, 212, 255, 0.08)');
    var tick = cssVar('--chart-tick', '#7aa8cc');
    var grid = cssVar('--chart-grid', 'rgba(13, 42, 74, 0.8)');
    var dataset = historyChart.data.datasets[0];
    dataset.borderColor = line;
    dataset.pointBackgroundColor = line;
    dataset.backgroundColor = fill;
    historyChart.options.scales.x.ticks.color = tick;
    historyChart.options.scales.y.ticks.color = tick;
    historyChart.options.scales.x.grid.color = grid;
    historyChart.options.scales.y.grid.color = grid;
    historyChart.update();
  }

  function applyTheme(theme) {
    if (!THEMES[theme]) theme = 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    document.body.classList.toggle('light-theme', theme === 'light');
    if (themeCurrent) themeCurrent.textContent = t(THEMES[theme].label);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', nightOn() ? '#000000' : THEMES[theme].color);
    if (themeMenu) {
      themeMenu.querySelectorAll('.theme-chip').forEach(function (option) {
        var selected = option.getAttribute('data-theme') === theme;
        option.setAttribute('aria-checked', selected ? 'true' : 'false');
      });
    }
    updateChartTheme();
  }

  applyTheme(localStorage.getItem(THEME_KEY) || document.documentElement.getAttribute('data-theme') || 'dark');

  // ── Night mode: red on black, replacing the theme while it is on (see style.css) ──
  var NIGHT_KEY = 'orbitly.night';
  var nightBtn = document.getElementById('night-btn');

  function nightOn() { return document.documentElement.getAttribute('data-night') === 'on'; }

  function applyNight(on) {
    if (on) document.documentElement.setAttribute('data-night', 'on');
    else document.documentElement.removeAttribute('data-night');
    try { localStorage.setItem(NIGHT_KEY, on ? 'on' : 'off'); } catch (e) {}
    if (nightBtn) nightBtn.setAttribute('aria-checked', on ? 'true' : 'false');
    if (themeMenu) themeMenu.setAttribute('aria-disabled', on ? 'true' : 'false');
    applyTheme(document.documentElement.getAttribute('data-theme') || 'dark');   // theme-color and chart
    document.dispatchEvent(new CustomEvent('orbitly:night', { detail: { on: !!on } }));
  }

  if (nightBtn) {
    nightBtn.setAttribute('aria-checked', nightOn() ? 'true' : 'false');
    if (themeMenu) themeMenu.setAttribute('aria-disabled', nightOn() ? 'true' : 'false');
    nightBtn.addEventListener('click', function () { applyNight(!nightOn()); });
  }

  if (themeMenu) {
    themeMenu.addEventListener('click', function (e) {
      var option = e.target.closest ? e.target.closest('.theme-chip') : null;
      if (!option) return;
      var next = option.getAttribute('data-theme');
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    });
  }

  // ── Distance unit selector ────────────────────────────────────────────────
  var UNIT_KEY = 'moonphase-unit';
  var currentUnit = localStorage.getItem(UNIT_KEY) || 'au';
  var lastSnapshot = null;

  function applyUnit(unit) {
    currentUnit = unit;
    localStorage.setItem(UNIT_KEY, unit);
    document.querySelectorAll('.seg-btn[data-unit]').forEach(function (btn) {
      var on = btn.getAttribute('data-unit') === unit;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    if (lastSnapshot) applySnapshot(lastSnapshot);
  }

  // Set initial active state
  applyUnit(currentUnit);

  document.querySelectorAll('.seg-btn[data-unit]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      applyUnit(btn.getAttribute('data-unit'));
    });
  });

  // ── Apply snapshot to DOM ─────────────────────────────────────────────────
  function applySnapshot(data) {
    lastSnapshot = data;

    // Moon
    setText('moon-phase-name',  phaseLabel(data.moonPhaseName));
    var phaseNode = document.getElementById('moon-phase-name');
    if (phaseNode) {
      if (data.moonPhaseName) phaseNode.setAttribute('data-phase', String(data.moonPhaseName).toLowerCase());
      else phaseNode.removeAttribute('data-phase');
    }
    setText('moon-illumination', data.moonIlluminationPercent != null ? data.moonIlluminationPercent + '%' : '—');
    setText('moon-distance',    fmtNearKm(data.moonDistanceKm));
    renderMoonBadges(data);
    setText('moon-rise',        fmtMoonEvent(data.nextMoonrise));
    setText('moon-set',         fmtMoonEvent(data.nextMoonset));

    var asciiEl = document.getElementById('moon-ascii');
    if (asciiEl && Array.isArray(data.moonAsciiArt)) {
      asciiEl.textContent = data.moonAsciiArt.join('\n');
    }
    syncMoonPhase(data);
    renderMoonCycle(data);

    // Solar System Distances
    setText('dist-mercury',  fmtDistFromAu(data.mercuryDistanceAu));
    setText('dist-venus',    fmtDistFromAu(data.venusDistanceAu));
    setText('dist-sun',      fmtDistFromAu(data.sunDistanceAu));
    // The card is Sun-relative; for Mars/Jupiter/Saturn the plain *DistanceAu fields are
    // Earth-relative (history/Awtrix), so prefer the heliocentric ones when present.
    setText('dist-mars',     fmtDistFromAu(helio(data.marsHelioDistanceAu, data.marsDistanceAu)));
    setText('dist-jupiter',  fmtDistFromAu(helio(data.jupiterHelioDistanceAu, data.jupiterDistanceAu)));
    setText('dist-saturn',   fmtDistFromAu(helio(data.saturnHelioDistanceAu, data.saturnDistanceAu)));
    setText('dist-uranus',   fmtDistFromAu(data.uranusDistanceAu));
    setText('dist-neptune',  fmtDistFromAu(data.neptuneDistanceAu));
    setText('dist-pluto',    fmtDistFromAu(data.plutoDistanceAu));

    // Deep space
    setText('probe-jwst', fmtNearKm(data.jamesWebbDistanceKm));
    setText('probe-v1',   fmtDistFromAu(data.voyager1DistanceAu, 1));
    setText('probe-v2',   fmtDistFromAu(data.voyager2DistanceAu, 1));
    setText('probe-nh',   fmtDistFromAu(data.newHorizonsDistanceAu, 1));

    // Earth
    setText('earth-speed-s',       fmtSpeedPerSec(data.earthSpeedKmPerSec));
    setText('earth-speed-h',       fmtSpeedPerHour(data.earthSpeedKmPerHour));
    setText('earth-daylight', fmtHours(data.daylightHours));
    setText('earth-sunrise',  data.sunriseTime  || '—');
    setText('earth-sunset',   data.sunsetTime   || '—');
    setText('earth-tilt',     typeof data.earthAxialTiltDegrees === 'number' ? fixed(data.earthAxialTiltDegrees, 3) + '°' : '—');
    setText('earth-aurora',   fmtKp(data.auroraKpIndex));

    // Light travel times
    setText('light-sun',     data.lightTimeSunToEarth    || '—');
    setText('light-mercury', data.lightTimeSunToMercury  || '—');
    setText('light-venus',   data.lightTimeSunToVenus    || '—');
    setText('light-mars',    data.lightTimeSunToMars     || '—');
    setText('light-jupiter', data.lightTimeSunToJupiter  || '—');
    setText('light-saturn',  data.lightTimeSunToSaturn   || '—');
    setText('light-uranus',  data.lightTimeSunToUranus   || '—');
    setText('light-neptune', data.lightTimeSunToNeptune  || '—');
    setText('light-pluto',   data.lightTimeSunToPluto    || '—');

    // Near Earth — altitudes always in km (or mi), never AU
    setText('leo-iss',      fmtNearKm(data.issAltitudeKm));
    setText('leo-tiangong', fmtNearKm(data.tiangongAltitudeKm));
    setText('leo-hubble',   fmtNearKm(data.hubbleAltitudeKm));
    setText('leo-starlink', data.starlinkSatelliteCount > 0 ? data.starlinkSatelliteCount.toLocaleString(I18n.lang) : '—');
    setText('leo-kuiper',   data.kuiperSatelliteCount   > 0 ? data.kuiperSatelliteCount.toLocaleString(I18n.lang)   : '—');
    var totalRow = document.getElementById('leo-total-row');
    if (totalRow) totalRow.hidden = !(data.totalSatellitesInOrbit > 0);
    setText('leo-total',    data.totalSatellitesInOrbit > 0 ? data.totalSatellitesInOrbit.toLocaleString(I18n.lang) : '—');
    var crewNote = document.getElementById('iss-crew-note');
    if (crewNote) {
      crewNote.hidden = !(data.issCrew > 0);
      crewNote.textContent = data.issCrew > 0 ? plural('near_iss_note', data.issCrew) : '';
    }

    // People in space
    var peopleTotal = data.totalPeopleInSpace;
    setText('leo-people-total', peopleTotal > 0 ? peopleTotal.toString() : '—');
    var craftTbody = document.getElementById('craft-tbody');
    if (craftTbody) {
      var occupancy = data.craftOccupancy;
      if (occupancy && typeof occupancy === 'object' && Object.keys(occupancy).length > 0) {
        craftTbody.innerHTML = Object.entries(occupancy).map(function (entry) {
          var craft = entry[0];
          var count = entry[1];
          var row = document.createElement('tr');
          var name = document.createElement('td');
          var value = document.createElement('td');
          name.textContent = craft;
          value.className = 'val';
          value.textContent = count;
          row.appendChild(name);
          row.appendChild(value);
          return row.outerHTML;
        }).join('');
      } else {
        craftTbody.innerHTML = '';
      }
    }

    // Events — sorted chronologically by days remaining
    var events = [
      { label: t('ev_summer_solstice'), days: data.daysUntilSummerSolstice },
      { label: t('ev_winter_solstice'), days: data.daysUntilWinterSolstice },
      { label: t('ev_perihelion'),      days: data.daysUntilPerihelion },
      { label: t('ev_aphelion'),        days: data.daysUntilAphelion }
    ];
    events.sort(function (a, b) { return a.days - b.days; });
    var eventsTbody = document.getElementById('events-tbody');
    if (eventsTbody) {
      eventsTbody.innerHTML = events.map(function (e) {
        return '<tr><td>' + e.label + '</td><td class="val">' + fmtDays(e.days) + '</td></tr>';
      }).join('');
    }

    // Last updated
    setText('last-updated', data.lastUpdated ? t('w_updated', data.lastUpdated) : '');

    // Flash all cards
    ['card-moon', 'card-solar', 'card-earth', 'card-near', 'card-deep', 'card-events']
      .forEach(flashCard);
    document.dispatchEvent(new CustomEvent('orbitly:snapshot', { detail: data }));

  }

  // ── Hamburger menu ────────────────────────────────────────────────────────
  var menuBtn = document.getElementById('menu-btn');
  var menuDropdown = document.getElementById('menu-dropdown');

  // The menu holds the settings (theme, units, language, notifications) and the actions
  // (install, refresh, populate, reset). Settings apply at once and leave it open; an action,
  // a click outside or Escape closes it.
  function setMenu(open) {
    if (!menuBtn || !menuDropdown) return;
    menuDropdown.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.classList.toggle('open', open);
    if (open) showNotifyState();      // permission may have changed in the browser's settings
  }

  if (menuBtn && menuDropdown) {
    menuBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      setMenu(menuDropdown.hidden);
    });

    menuDropdown.addEventListener('click', function (e) {
      e.stopPropagation();
      if (e.target.closest && e.target.closest('.menu-item')) setMenu(false);
    });

    document.addEventListener('click', function () { if (!menuDropdown.hidden) setMenu(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !menuDropdown.hidden) {
        setMenu(false);
        menuBtn.focus();
      }
    });

    document.addEventListener('orbitly:open-settings', function (event) {
      setMenu(true);
      if (!event.detail || event.detail.focus !== 'layout') return;
      var section = document.getElementById('layout-setting');
      if (section && section.scrollIntoView) section.scrollIntoView({ block: 'nearest' });
      var first = document.querySelector('#layout-list .layout-switch');
      if (first) first.focus();
    });
  }

  // ── Advanced: refresh / populate / delete, unlocked by the admin key ─────
  // The server keeps only a hash of the key (in MongoDB) and checks it on every action. Once
  // accepted, the key is kept in this browser's local storage until "Lock" or a refusal.
  var ADMIN_KEY_STORE = 'orbitly.adminKey';
  var advancedToggle = document.getElementById('advanced-toggle');
  var advancedBody = document.getElementById('advanced-body');
  var advancedForm = document.getElementById('advanced-unlock');
  var advancedKey = document.getElementById('advanced-key');
  var advancedMsg = document.getElementById('advanced-msg');
  var advancedActions = document.getElementById('advanced-actions');
  var advancedLock = document.getElementById('advanced-lock');

  function readAdminKey() {
    try { return localStorage.getItem(ADMIN_KEY_STORE) || ''; } catch (e) { return ''; }
  }

  function saveAdminKey(key) {
    try {
      if (key) localStorage.setItem(ADMIN_KEY_STORE, key);
      else localStorage.removeItem(ADMIN_KEY_STORE);
    } catch (e) { /* storage blocked: the key is asked for each time the menu opens */ }
  }

  function advancedMessage(key) {
    if (!advancedMsg) return;
    advancedMsg.textContent = key ? t(key) : '';
    advancedMsg.setAttribute('data-i18n', key || '');
    if (!key) advancedMsg.removeAttribute('data-i18n');
  }

  /** Show the unlock form, or the actions once a key has been accepted. */
  function showAdvanced() {
    if (!advancedForm || !advancedActions) return;
    var unlocked = !!readAdminKey();
    advancedForm.hidden = unlocked;
    advancedActions.hidden = !unlocked;
    if (advancedToggle) advancedToggle.classList.toggle('unlocked', unlocked);
  }

  function lockAdvanced(message) {
    saveAdminKey('');
    showAdvanced();
    advancedMessage(message || '');
  }

  if (advancedToggle && advancedBody) {
    advancedToggle.addEventListener('click', function () {
      var open = advancedBody.hidden;
      advancedBody.hidden = !open;
      advancedToggle.setAttribute('aria-expanded', String(open));
      if (!open) return;
      showAdvanced();
      if (!readAdminKey()) {
        fetch('/api/admin/status')
          .then(function (res) { return res.ok ? res.json() : null; })
          .then(function (status) {
            var unset = status && status.configured === false;
            advancedMessage(unset ? 'menu_key_unset' : '');
            if (advancedKey) advancedKey.disabled = unset;
            if (!unset && advancedKey) advancedKey.focus();
          })
          .catch(function () {});
      }
    });
  }

  if (advancedForm && advancedKey) {
    advancedForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var key = advancedKey.value.trim();
      if (!key) { advancedKey.focus(); return; }
      advancedMessage('');
      fetch('/api/admin/verify', { method: 'POST', headers: { Authorization: 'Bearer ' + key } })
        .then(function (res) {
          if (res.status === 204 || res.ok) {
            saveAdminKey(key);
            advancedKey.value = '';
            showAdvanced();
          } else {
            advancedMessage(res.status === 403 ? 'menu_key_unset' : res.status === 429 ? 'menu_key_wait' : 'menu_key_wrong');
            advancedKey.select();
          }
        })
        .catch(function () { advancedMessage('w_unreachable'); });
    });
  }

  if (advancedLock) advancedLock.addEventListener('click', function () { lockAdvanced(''); });
  showAdvanced();

  // fetch() for the Advanced actions, sending the saved key. A refusal forgets it and locks
  // the section again.
  function adminFetch(url, options) {
    var key = readAdminKey();
    var opts = Object.assign({}, options);
    if (key) opts.headers = Object.assign({}, opts.headers, { Authorization: 'Bearer ' + key });
    return fetch(url, opts).then(function (res) {
      if (res.status === 401) lockAdvanced('menu_key_wrong');
      else if (res.status === 403) lockAdvanced('menu_key_unset');
      return res;
    });
  }

  // ── Refresh button ────────────────────────────────────────────────────────
  var refreshBtn = document.getElementById('refresh-btn');
  var refreshPending = false;

  function setRefreshPending(pending) {
    refreshPending = pending;
    if (!refreshBtn) return;
    refreshBtn.disabled = pending;
    if (pending) {
      refreshBtn.classList.add('spinning');
    } else {
      refreshBtn.classList.remove('spinning');
    }
  }

  if (refreshBtn) {
    refreshBtn.addEventListener('click', function () {
      if (refreshPending) return;
      setRefreshPending(true);
      adminFetch('/api/refresh', { method: 'POST' })
        .then(function (res) {
          if (res.status === 429) {
            showToast('⏳ ' + t('w_toast_running'));
            setRefreshPending(false);
          } else if (res.status === 401 || res.status === 403) {
            showToast('🔒 ' + t('w_admin_denied'));
            setRefreshPending(false);
          } else if (!res.ok) {
            console.warn('[Refresh] Server returned', res.status);
            setRefreshPending(false);
          }
          // on 202 keep spinner spinning until SSE update arrives
        })
        .catch(function (err) {
          console.warn('[Refresh] Request failed:', err.message);
          setRefreshPending(false);
        });
    });
  }

  // ── Reset Data button ─────────────────────────────────────────────────────
  var resetBtn = document.getElementById('reset-btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      if (!confirm(t('w_reset_confirm'))) return;
      resetBtn.disabled = true;
      adminFetch('/api/history', { method: 'DELETE' })
        .then(function (r) {
          if (r.ok) { window.location.reload(); }
          else { alert(r.status === 401 || r.status === 403 ? t('w_admin_denied') : t('w_reset_failed', r.status)); resetBtn.disabled = false; }
        })
        .catch(function () { alert(t('w_unreachable')); resetBtn.disabled = false; });
    });
  }

  // ── Populate Past button ──────────────────────────────────────────────────
  var populateBtn = document.getElementById('populate-btn');
  if (populateBtn) {
    populateBtn.addEventListener('click', function () {
      var input = prompt(t('w_populate_prompt'), '30');
      if (input === null) return;
      var days = parseInt(input, 10);
      if (isNaN(days) || days < 1 || days > 80000) {
        alert(t('w_populate_invalid'));
        return;
      }
      populateBtn.disabled = true;
      var populateLabel = document.getElementById('populate-label');
      if (populateLabel) populateLabel.textContent = t('w_populating');
      adminFetch('/api/history/populate?days=' + days, { method: 'POST' })
        .then(function (r) {
          if (r.ok) { window.location.reload(); }
          else {
            alert(r.status === 429 ? t('w_populate_running')
              : r.status === 401 || r.status === 403 ? t('w_admin_denied') : t('w_populate_failed', r.status));
            populateDone();
          }
        })
        .catch(function () { alert(t('w_unreachable')); populateDone(); });
    });
  }

  function populateDone() {
    if (!populateBtn) return;
    populateBtn.disabled = false;
    var populateLabel = document.getElementById('populate-label');
    if (populateLabel) populateLabel.textContent = t('w_populate');
  }

  function retryWait(res, attempt) {
    if (window.OrbitlyMicroCard && OrbitlyMicroCard.retryDelay) return OrbitlyMicroCard.retryDelay(res, attempt);
    var header = res && res.headers && res.headers.get && res.headers.get('Retry-After');
    var seconds = header == null ? NaN : Number(header);
    if (isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 120000);
    return Math.min(1000 * Math.pow(2, attempt), 30000);
  }

  // ── Load initial data (HTTP GET) ──────────────────────────────────────────
  function loadInitialData(attempt) {
    attempt = attempt || 0;
    fetch('/api/data', { cache: 'no-store' })
      .then(function (res) {
        if (res.status === 503) {
          console.log('[Init] No data yet — waiting for first scheduled run.');
          return null;
        }
        if (!res.ok) {
          var error = new Error('HTTP ' + res.status);
          error.response = res;
          throw error;
        }
        return res.json();
      })
      .then(function (data) {
        if (!data || shownStamp !== null) return;
        shownStamp = snapshotStamp(data);
        applySnapshot(data);
        console.log('[Init] Snapshot loaded.');
      })
      .catch(function (err) {
        var status = err && err.response && err.response.status;
        var retry = attempt < 4 && (status == null || status === 429 || status >= 500);
        if (!retry) {
          console.warn('[Init] Could not load snapshot:', err.message);
          return;
        }
        setTimeout(function () { loadInitialData(attempt + 1); }, retryWait(err.response, attempt));
      });
  }

  // ── SSE subscription ──────────────────────────────────────────────────────
  var sseSource = null;
  // The server sends its current snapshot to every new connection (and again on reconnect),
  // so the page has data at once. Only a snapshot newer than the one already shown is an
  // update worth announcing; the first one seen is just the page loading.
  var shownStamp = null;

  function snapshotStamp(data) {
    return data && (data.lastUpdated || data.timestamp) || null;
  }

  function connectSSE() {

    sseSource = new EventSource('/api/events');

    sseSource.addEventListener('update', function (e) {
      try {
        var data = JSON.parse(e.data);
        var stamp = snapshotStamp(data);
        var isNew = shownStamp !== null && stamp !== shownStamp;
        shownStamp = stamp;
        applySnapshot(data);
        setRefreshPending(false);
        if (isNew) {
          // Refresh chart with the latest persisted data point
          if (metricSelect) loadHistory(metricSelect.value);
          showToast('✓ ' + t('w_toast_updated'));
          loadSkyEvents();
        }
        // Browser notifications for notable events
        maybeNotify(data);
        console.log('[SSE] Snapshot received.');
      } catch (err) {
        console.warn('[SSE] Failed to parse event data:', err.message);
      }
    });

    sseSource.onopen = function () {
      console.log('[SSE] Connected.');
    };

    sseSource.onerror = function () {
      console.warn('[SSE] Connection lost — browser will auto-reconnect.');
      // EventSource reconnects automatically
    };
  }

  // ── History chart ─────────────────────────────────────────────────────────
  var historyChart = null;

  function initChart() {
    var ctx = document.getElementById('history-chart');
    if (!ctx || typeof Chart !== 'function') return;
    var line = cssVar('--chart-line', '#00d4ff');
    var tick = cssVar('--chart-tick', '#7aa8cc');
    var grid = cssVar('--chart-grid', 'rgba(13, 42, 74, 0.8)');
    historyChart = new Chart(ctx, {
      type: 'line',
      data: { labels: [], datasets: [{ label: '', data: [],
        borderColor: line,
        backgroundColor: cssVar('--chart-fill', 'rgba(0, 212, 255, 0.08)'),
        fill: true, tension: 0.3, pointRadius: 2,
        pointBackgroundColor: line
      }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 400 },
        plugins: { legend: { display: false } },
        scales: {
          x: {
            ticks: { color: tick, maxTicksLimit: 10, maxRotation: 30 },
            grid: { color: grid }
          },
          y: {
            ticks: { color: tick },
            grid: { color: grid }
          }
        }
      }
    });
  }

  // ── Graph type: "line" (timeline) or "monthly" (grouped bars per month, one per year) ──
  var monthlyChart = null;
  var monthlyCache = null; // { metric, data } — lets a theme change redraw without refetching
  var historyRequest = 0;  // ignore responses that arrive after the user switched view
  var MONTHLY_MAX_YEARS = 8;
  /** Short month names in the current language. */
  function monthNames() {
    var out = [];
    for (var m = 0; m < 12; m++) out.push(new Date(Date.UTC(2001, m, 15)).toLocaleDateString(I18n.lang, { month: 'short', timeZone: 'UTC' }));
    return out;
  }
  var YEAR_COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767'];
  // Mirrors HistoryService.SUMMED_METRICS: months are totals for these, averages otherwise.
  var SUMMED_METRICS = ['daylightHours'];
  var METRIC_UNITS = { daylightHours: ' h', moonIlluminationPercent: '%', moonDistanceKm: ' km', moonAgeDays: ' d' };

  function currentChartType() {
    var sel = document.getElementById('chart-type-select');
    return sel && sel.value === 'monthly' ? 'monthly' : 'line';
  }

  function showChartType(type) {
    var lineWrap = document.getElementById('history-line-wrap');
    var monthlyWrap = document.getElementById('history-monthly-wrap');
    var range = document.getElementById('range-select');
    if (lineWrap) lineWrap.hidden = type !== 'line';
    if (monthlyWrap) monthlyWrap.hidden = type !== 'monthly';
    if (range) {
      range.disabled = type === 'monthly';
      range.title = type === 'monthly' ? t('w_monthly_range') : t('w_date_range');
    }
  }

  function loadHistory(metric) {
    var type = currentChartType();
    showChartType(type);
    historyRequest++;
    if (type === 'monthly') loadMonthly(metric, historyRequest);
    else loadTimeline(metric, historyRequest);
  }

  function isLeapYear(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }

  /** Metrics whose daily changes are smaller than one decimal place shows. */
  var METRIC_DIGITS = { tidalIndex: 3 };

  function formatValue(v, metric) {
    var digits = metric in METRIC_DIGITS ? METRIC_DIGITS[metric] : (Math.abs(v) >= 1000 ? 0 : 1);
    return v.toLocaleString(I18n.lang, { maximumFractionDigits: digits }) + (METRIC_UNITS[metric] || '');
  }

  function loadMonthly(metric, token) {
    var msg = document.getElementById('history-msg');
    fetch('/api/history/monthly?metric=' + encodeURIComponent(metric))
      .then(function (res) {
        if (res.status === 503) {
          if (msg) msg.textContent = t('w_history_unavailable');
          return null;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || token !== historyRequest) return;
        monthlyCache = { metric: metric, data: data };
        renderMonthly(metric, data);
      })
      .catch(function (err) {
        if (token === historyRequest && msg) msg.textContent = t('w_history_error', err.message);
      });
  }

  function renderMonthly(metric, data) {
    var msg = document.getElementById('history-msg');
    var ctx = document.getElementById('history-monthly-chart');
    if (!ctx || typeof Chart === 'undefined') return;
    if (monthlyChart) { monthlyChart.destroy(); monthlyChart = null; }
    if (data.length === 0) {
      if (msg) msg.textContent = t('w_monthly_empty');
      return;
    }

    // year → [12 values or null]; only the newest MONTHLY_MAX_YEARS years get bars.
    var byYear = {};
    var complete = [[], [], [], [], [], [], [], [], [], [], [], []];
    var partial = 0;
    data.forEach(function (p) {
      if (!byYear[p.year]) byYear[p.year] = [null, null, null, null, null, null, null, null, null, null, null, null];
      byYear[p.year][p.month - 1] = p.value;
      if (p.days >= p.daysInMonth) complete[p.month - 1].push(p.value); else partial++;
    });
    var allYears = Object.keys(byYear).map(Number).sort(function (a, b) { return a - b; });
    var years = allYears.slice(-MONTHLY_MAX_YEARS);

    // Dashed line: per-month average over every year with a complete month (partial months
    // would drag summed metrics down); falls back to whatever exists for that month.
    var avg = monthNames().map(function (_, i) {
      var vals = complete[i].length ? complete[i] : allYears.map(function (y) { return byYear[y][i]; }).filter(function (v) { return v !== null; });
      return vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
    });

    var tick = cssVar('--chart-tick', '#7aa8cc');
    var grid = cssVar('--chart-grid', 'rgba(13, 42, 74, 0.8)');
    var avgColor = cssVar('--text-primary', '#ffffff');

    var datasets = [{
      type: 'line', label: t('w_monthly_average'), data: avg, order: 0,
      borderColor: avgColor, backgroundColor: avgColor, borderWidth: 2, borderDash: [6, 4],
      pointRadius: 4, pointStyle: 'circle', pointBackgroundColor: avgColor, tension: 0.35, spanGaps: true
    }];
    years.forEach(function (y) {
      datasets.push({
        type: 'bar', label: y + (isLeapYear(y) ? ' (' + t('w_leap') + ')' : ''), data: byYear[y], order: 1,
        backgroundColor: YEAR_COLORS[y % YEAR_COLORS.length], // keyed on the year so colours don't shift
        pointStyle: 'rect', borderRadius: { topLeft: 2, topRight: 2 }, borderSkipped: 'bottom',
        categoryPercentage: 0.82, barPercentage: 0.92
      });
    });

    monthlyChart = new Chart(ctx, {
      data: { labels: monthNames(), datasets: datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 400 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { color: tick, usePointStyle: true, boxWidth: 10, boxHeight: 10 } },
          tooltip: { callbacks: { label: function (c) {
            return c.parsed.y === null ? null : c.dataset.label + ': ' + formatValue(c.parsed.y, metric);
          } } }
        },
        scales: {
          x: { ticks: { color: tick, autoSkip: false }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: tick, callback: function (v) { return formatValue(v, metric); } }, grid: { color: grid } }
        }
      }
    });

    if (msg) {
      var how = t(SUMMED_METRICS.indexOf(metric) >= 0 ? 'w_monthly_totals' : 'w_monthly_averages');
      var span = years.length === allYears.length
        ? years[0] + '–' + years[years.length - 1]
        : t('w_latest_years', years.length, allYears.length);
      msg.textContent = how + ', ' + span + (partial ? ' · ' + plural('w_partial_months', partial) : '');
    }
  }

  function loadTimeline(metric, token) {
    var msg = document.getElementById('history-msg');
    var rangeSelect = document.getElementById('range-select');
    var limit = rangeSelect ? parseInt(rangeSelect.value, 10) : 60;
    fetch('/api/history?metric=' + encodeURIComponent(metric) + '&limit=' + limit)
      .then(function (res) {
        if (res.status === 503) {
          if (msg) msg.textContent = t('w_history_unavailable');
          return null;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || token !== historyRequest) return;
        if (!historyChart) return;
        if (data.length === 0) {
          if (msg) msg.textContent = t('w_history_empty');
          historyChart.data.labels = [];
          historyChart.data.datasets[0].data = [];
          historyChart.update();
          return;
        }
        if (msg) msg.textContent = plural('w_data_points', data.length);
        // Thousands of points: drop markers and smoothing, skip the animation so it stays responsive.
        var dense = data.length > 500;
        historyChart.data.labels = data.map(function (d) { return d.timestamp; });
        historyChart.data.datasets[0].data = data.map(function (d) { return d.value; });
        historyChart.data.datasets[0].pointRadius = dense ? 0 : 2;
        historyChart.data.datasets[0].tension = dense ? 0 : 0.3;
        historyChart.options.animation = data.length > 2000 ? false : { duration: 400 };
        historyChart.update();
      })
      .catch(function (err) {
        if (msg) msg.textContent = t('w_history_error', err.message);
      });
  }

  // ── Service Worker registration ───────────────────────────────────────────
  if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      regs.forEach(function (reg) { reg.unregister(); });
    }).catch(function () {});
  }

  // ── PWA install prompt ────────────────────────────────────────────────────
  var deferredInstallPrompt = null;
  var installBtn = document.getElementById('install-btn');

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtn) installBtn.hidden = false;
    console.log('[PWA] Install prompt ready.');
  });

  if (installBtn) {
    installBtn.addEventListener('click', function () {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.then(function (result) {
        console.log('[PWA] User choice:', result.outcome);
        deferredInstallPrompt = null;
        installBtn.hidden = true;
      });
    });
  }

  window.addEventListener('appinstalled', function () {
    console.log('[PWA] App installed.');
    if (installBtn) installBtn.hidden = true;
    deferredInstallPrompt = null;
  });

  // ── Meteor showers and eclipses ───────────────────────────────────────────
  var SKY_ICONS = { meteor_shower: '🌠', solar_eclipse: '🌑', lunar_eclipse: '🌕' };
  var skyEvents = null;

  function escapeHtml(v) {
    return String(v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function skyName(e) {
    var key = (e.kind === 'meteor_shower' ? 'shower_' : 'ecl_') + e.key;
    var v = t(key);
    return v === key ? e.name : v;
  }

  function skyDetail(e) {
    if (e.kind !== 'meteor_shower') {
      var key = 'ecl_' + String(e.date).replace(/-/g, '_');
      var v = t(key);
      return v === key ? e.detail : v;
    }
    var sky = t(e.moonLitPercent <= 25 ? 'sky_dark' : e.moonLitPercent <= 60 ? 'sky_some_moon' : 'sky_bright_moon');
    return t('shower_detail', e.zhr, e.moonLitPercent, sky);
  }

  function skyDays(days) {
    return days === 0 ? t('days_today') : days === 1 ? t('days_tomorrow') : t('days_in', days);
  }

  function renderSkyEvents() {
    var list = document.getElementById('sky-list');
    if (!list || !skyEvents) return;
    list.innerHTML = skyEvents.map(function (e) {
      var date = new Date(e.date + 'T00:00:00Z').toLocaleDateString(I18n.lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
      return '<li class="sky-item"><div class="sky-row"><span class="sky-name">' + (SKY_ICONS[e.kind] || '') + ' ' + escapeHtml(skyName(e))
        + '</span><span class="val">' + escapeHtml(date + ' · ' + skyDays(e.daysFromToday)) + '</span></div>'
        + '<div class="sky-detail">' + escapeHtml(skyDetail(e)) + '</div></li>';
    }).join('');
  }

  function loadSkyEvents() {
    fetch('/api/sky-events?count=8')
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function (data) { skyEvents = data; renderSkyEvents(); flashCard('card-sky'); })
      .catch(function (err) { console.warn('[Sky] Could not load events:', err.message); });
  }

  // ── Language ──────────────────────────────────────────────────────────────
  function translateRanges() {
    document.querySelectorAll('#range-select option[data-days]').forEach(function (o) {
      o.textContent = t('range_days', parseInt(o.getAttribute('data-days'), 10));
    });
    document.querySelectorAll('#range-select option[data-years]').forEach(function (o) {
      o.textContent = t('w_range_years', parseInt(o.getAttribute('data-years'), 10));
    });
  }

  function retranslate() {
    I18n.apply(document);
    if (window.OrbitlyLocation) OrbitlyLocation.render();
    translateRanges();
    var theme = document.documentElement.getAttribute('data-theme') || 'dark';
    if (THEMES[theme]) {
      if (themeCurrent) themeCurrent.textContent = t(THEMES[theme].label);
    }
    if (lastSnapshot) applySnapshot(lastSnapshot);
    renderSkyEvents();
    if (typeof loadHistory === 'function' && metricSelect) loadHistory(metricSelect.value);
    document.dispatchEvent(new CustomEvent('orbitly:translated'));
  }

  var langSelect = document.getElementById('lang-select');
  if (langSelect) {
    langSelect.innerHTML = I18n.languages.map(function (l) {
      return '<option value="' + l.code + '">' + l.code.toUpperCase() + ' · ' + l.name + '</option>';
    }).join('');
    langSelect.value = I18n.lang;
    langSelect.addEventListener('change', function () {
      I18n.setLang(langSelect.value);
      retranslate();
    });
  }
  I18n.apply(document);
  if (window.OrbitlyLocation) OrbitlyLocation.render();
  translateRanges();

  // ── Init ──────────────────────────────────────────────────────────────────
  loadSkyEvents();
  setInterval(loadSkyEvents, 6 * 60 * 60 * 1000);
  loadInitialData();
  connectSSE();
  initChart();
  document.addEventListener('orbitly:card-layout', function () {
    var history = document.getElementById('card-history');
    if (!history || history.hidden || history.classList.contains('is-layout-hidden')) return;
    var rect = history.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    if (historyChart) historyChart.resize();
    if (monthlyChart) monthlyChart.resize();
  });

  // ── History metric + date-range pickers (selection remembered per browser) ─
  var METRIC_KEY = 'moonphase-history-metric';
  var RANGE_KEY = 'moonphase-history-range';
  var CHART_TYPE_KEY = 'moonphase-history-chart-type';
  var metricSelect = document.getElementById('metric-select');
  var rangeSelect = document.getElementById('range-select');
  var chartTypeSelect = document.getElementById('chart-type-select');

  function restoreSelect(select, key) {
    if (!select) return;
    var saved = null;
    try { saved = localStorage.getItem(key); } catch (e) {}
    if (saved === null) return;
    if (key === RANGE_KEY && saved === '0') saved = '10000';
    for (var i = 0; i < select.options.length; i++) {
      if (select.options[i].value === saved) { select.value = saved; return; }
    }
  }

  function rememberSelect(select, key) {
    try { localStorage.setItem(key, select.value); } catch (e) {}
  }

  restoreSelect(metricSelect, METRIC_KEY);
  restoreSelect(rangeSelect, RANGE_KEY);
  restoreSelect(chartTypeSelect, CHART_TYPE_KEY);
  loadHistory(metricSelect ? metricSelect.value : 'daylightHours');

  if (metricSelect) {
    metricSelect.addEventListener('change', function () {
      rememberSelect(metricSelect, METRIC_KEY);
      loadHistory(this.value);
    });
  }

  if (chartTypeSelect) {
    chartTypeSelect.addEventListener('change', function () {
      rememberSelect(chartTypeSelect, CHART_TYPE_KEY);
      loadHistory(metricSelect ? metricSelect.value : 'daylightHours');
    });
  }

  if (rangeSelect) {
    rangeSelect.addEventListener('change', function () {
      rememberSelect(rangeSelect, RANGE_KEY);
      loadHistory(metricSelect ? metricSelect.value : 'daylightHours');
    });
  }

  // ── Browser notifications ─────────────────────────────────────────────────
  var notifyBtn = document.getElementById('notify-btn');
  var notificationsEnabled = false;

  // The switch shows whether this browser lets the dashboard notify, and the hint under it
  // says why not when it can't: browsers only allow notifications on secure (https or
  // localhost) pages, and once a site is blocked only the browser's site settings can unblock
  // it. A page can ask for permission but not give it back, so switching off is done there too.
  var notifyRow = document.getElementById('notify-row');
  var notifyHint = document.getElementById('notify-hint');
  var notifySupported = 'Notification' in window;

  /** 'insecure', 'unsupported', 'granted', 'denied' or 'default'. */
  function notifyState() {
    if (!window.isSecureContext) return 'insecure';
    if (!notifySupported) return 'unsupported';
    return Notification.permission;
  }

  function showNotifyState() {
    if (!notifyBtn) return;
    var state = notifyState();
    notificationsEnabled = state === 'granted';
    var hint = { insecure: 'menu_notify_https', unsupported: 'menu_notify_unsupported', granted: 'w_notify_on',
      denied: 'menu_notify_blocked' }[state] || 'w_notify_enable';
    notifyBtn.setAttribute('aria-checked', state === 'granted' ? 'true' : 'false');
    notifyBtn.disabled = state === 'insecure' || state === 'unsupported';
    notifyBtn.title = t(hint);
    if (notifyHint) {
      notifyHint.setAttribute('data-i18n', hint);
      notifyHint.textContent = t(hint);
    }
    if (notifyRow) notifyRow.classList.toggle('settings-row-warn', state === 'insecure' || state === 'denied');
    // Meteor and pass switches (alerts.js) only matter once notifications are allowed.
    var kinds = document.getElementById('notify-kinds');
    if (kinds) kinds.hidden = state !== 'granted';
  }

  if (notifyBtn && notifyRow && (notifySupported || !window.isSecureContext)) {
    notifyRow.hidden = false;
    notificationsEnabled = notifyState() === 'granted';
    showNotifyState();
    notifyBtn.addEventListener('click', function () {
      var state = notifyState();
      if (state === 'granted') { showToast('🔔 ' + t('w_notify_on')); return; }
      if (state === 'denied') { showToast('🔕 ' + t('menu_notify_blocked')); return; }
      if (state !== 'default') return;
      Notification.requestPermission().then(function (perm) {
        notificationsEnabled = perm === 'granted';
        showNotifyState();
        showToast(perm === 'granted' ? '🔔 ' + t('w_notify_on')
          : perm === 'denied' ? '🔕 ' + t('menu_notify_blocked') : '🔕 ' + t('menu_notify_dismissed'));
        if (perm === 'granted') {
          checkSpaceWeather(lastSnapshot && lastSnapshot.auroraKpIndex);
          document.dispatchEvent(new CustomEvent('orbitly:notify-permission'));
        }
      });
    });
  }

  /**
   * Fires a browser notification for a geomagnetic storm or a full moon tonight
   * or tomorrow. Storms follow NOAA's G-scale and 3-hour Kp forecast so a storm
   * that starts after the midnight snapshot is still announced. The same storm
   * window is stored in localStorage and is not repeated on reload. Full moons
   * stay on the six-hour in-memory throttle. No other notification categories.
   */
  var lastNotified = {};
  var STORM_WINDOW_KEY = 'orbitly.notified-storm-window';
  var stormFetch = null;

  function notifiedStormWindow() {
    try { return localStorage.getItem(STORM_WINDOW_KEY) || ''; } catch (e) { return ''; }
  }

  function notifyStorm(kp, windowId) {
    if (!notificationsEnabled || !notifySupported || Notification.permission !== 'granted') return;
    if (!windowId || notifiedStormWindow() === windowId) return;
    var value = typeof kp === 'number' && kp >= 0 ? kp : 5;
    try { localStorage.setItem(STORM_WINDOW_KEY, windowId); } catch (e) {}
    try {
      new Notification(t('notif_aurora_title'), {
        body: t('notif_aurora_body', value),
        icon: '/icon-192.png',
        tag: 'kp-storm'
      });
    } catch (e) {}
  }

  /**
   * Ask the shared NOAA feed. A quiet forecast does not fall back to the midnight Kp.
   * When the feed is missing, the snapshot Kp still alerts, once per UTC day.
   * The alert is the tested G1+ window inside the feed payload, not a second endpoint.
   */
  function checkSpaceWeather(snapshotKp) {
    if (!notificationsEnabled || !notifySupported || Notification.permission !== 'granted') return;
    if (stormFetch) return;
    stormFetch = fetch('/api/space-weather', { headers: { 'Accept': 'application/json' } })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (body) {
        var wx = body && body.data && body.data.alert;
        if (wx && wx.available) {
          if (wx.storm && wx.windowStart) notifyStorm(wx.kp, wx.windowStart);
          return;
        }
        if (typeof snapshotKp === 'number' && snapshotKp >= 5) {
          notifyStorm(snapshotKp, 'snapshot:' + new Date().toISOString().slice(0, 10));
        }
      })
      .catch(function () {
        if (typeof snapshotKp === 'number' && snapshotKp >= 5) {
          notifyStorm(snapshotKp, 'snapshot:' + new Date().toISOString().slice(0, 10));
        }
      })
      .then(function () { stormFetch = null; });
  }

  function maybeNotify(data) {
    if (!notificationsEnabled || !notifySupported || Notification.permission !== 'granted') return;
    var now = Date.now();
    var SIX_HOURS = 6 * 60 * 60 * 1000;
    checkSpaceWeather(data && data.auroraKpIndex);

    if (data.daysUntilFullMoon === 0) {
      var fullKey = 'full-moon-tonight';
      if (!lastNotified[fullKey] || (now - lastNotified[fullKey]) > SIX_HOURS) {
        lastNotified[fullKey] = now;
        new Notification(t('notif_full_tonight_title'), {
          body: t('notif_full_tonight_body', data.moonIlluminationPercent || 0),
          icon: '/icon-192.png',
          tag: fullKey
        });
      }
    } else if (data.daysUntilFullMoon === 1) {
      var tomorrowKey = 'full-moon-tomorrow';
      if (!lastNotified[tomorrowKey] || (now - lastNotified[tomorrowKey]) > SIX_HOURS) {
        lastNotified[tomorrowKey] = now;
        new Notification(t('notif_full_tomorrow_title'), {
          body: t('notif_full_tomorrow_body', data.moonIlluminationPercent || 0),
          icon: '/icon-192.png',
          tag: tomorrowKey
        });
      }
    }
  }

  // While the page is open, look again so a storm that develops later still alerts.
  // The server caches NOAA, so this does not fetch the forecast on every tick from them.
  setInterval(function () {
    checkSpaceWeather(lastSnapshot && lastSnapshot.auroraKpIndex);
  }, 15 * 60 * 1000);

  // Perigee distances are at most ~370,400 km and apogee distances at least ~404,000 km
  // (MoonDistance). A reading inside either band is near that extreme. A supermoon is a
  // full moon inside the perigee band.
  var NEAR_PERIGEE_KM = 370400;
  var NEAR_APOGEE_KM = 404000;

  function moonBadges(data) {
    var km = data && data.moonDistanceKm;
    if (typeof km !== 'number' || !(km > 0)) return [];
    var full = String(data.moonPhaseName || '').toLowerCase() === 'full moon';
    var nearPerigee = km <= NEAR_PERIGEE_KM;
    var nearApogee = km >= NEAR_APOGEE_KM;
    var badges = [];
    if (full && nearPerigee) badges.push('supermoon');
    if (nearPerigee) badges.push('perigee');
    else if (nearApogee) badges.push('apogee');
    return badges;
  }

  function renderMoonBadges(data) {
    var el = document.getElementById('moon-badges');
    if (!el) return;
    var ids = moonBadges(data);
    while (el.firstChild) el.removeChild(el.firstChild);
    if (!ids.length) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    var distance = fmtNearKm(data.moonDistanceKm);
    ids.forEach(function (id) {
      var chip = document.createElement('span');
      chip.className = 'moon-badge moon-badge-' + id;
      chip.textContent = t('moon_badge_' + id);
      chip.title = t('moon_badge_' + id + '_title', distance);
      el.appendChild(chip);
    });
  }

  // ── CSV Export ────────────────────────────────────────────────────────────
  var exportBtn = document.getElementById('export-csv-btn');
  if (exportBtn) {
    exportBtn.addEventListener('click', function () {
      var metric = metricSelect ? metricSelect.value : 'daylightHours';
      var limit = rangeSelect ? rangeSelect.value : '10000';
      var url = '/api/history/export?metric=' + encodeURIComponent(metric) + '&limit=' + limit;
      var a = document.createElement('a');
      a.href = url;
      a.download = metric + '.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    });
  }

  // ── Animated moon graphic ─────────────────────────────────────────────────
  var GRAPHIC_KEY = 'moonphase-graphic';
  var SYNODIC_DAYS = 29.530588853;
  var KNOWN_NEW_MOON_JD = 2451550.1;
  var moonCanvas = document.getElementById('moon-canvas');
  var moonCtx = moonCanvas ? moonCanvas.getContext('2d') : null;
  var phaseOffset = 0;
  var moonPhaseLabel = '';

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var moonRand = mulberry32(0x5eed);
  var moonCraters = [];
  var moonMaria = [];
  var moonStars = [];
  var featureIndex;
  for (featureIndex = 0; featureIndex < 36; featureIndex++) {
    moonCraters.push({
      lon: moonRand() * Math.PI * 2,
      lat: (moonRand() - 0.5) * Math.PI * 0.82,
      r: 0.018 + moonRand() * 0.055,
      shade: 0.72 + moonRand() * 0.28
    });
  }
  for (featureIndex = 0; featureIndex < 5; featureIndex++) {
    moonMaria.push({
      lon: moonRand() * Math.PI * 2,
      lat: (moonRand() - 0.5) * Math.PI * 0.55,
      r: 0.12 + moonRand() * 0.16
    });
  }
  for (featureIndex = 0; featureIndex < 42; featureIndex++) {
    moonStars.push({
      x: moonRand(),
      y: moonRand(),
      s: 0.4 + moonRand() * 1.4,
      p: moonRand() * Math.PI * 2,
      v: 0.6 + moonRand() * 1.8
    });
  }

  function julianDayNumber(date) {
    var day = date.getUTCDate();
    var month = date.getUTCMonth() + 1;
    var year = date.getUTCFullYear();
    var a = Math.floor((14 - month) / 12);
    var y = year + 4800 - a;
    var m = month + 12 * a - 3;
    return day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
  }

  function wrapPhase(fraction) {
    fraction = fraction % 1;
    if (fraction < 0) fraction += 1;
    return fraction;
  }

  function epochPhase(date) {
    var frac = (date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600 + date.getUTCMilliseconds() / 3600000) / 24;
    var jd = julianDayNumber(date) - 0.5 + frac;
    return wrapPhase((jd - KNOWN_NEW_MOON_JD) / SYNODIC_DAYS);
  }

  function phaseFromSnapshot(data) {
    if (!data) return null;
    var illum = data.moonIlluminationPercent;
    var age = typeof data.moonAgeDays === 'number' ? data.moonAgeDays : null;
    // Northern hemisphere, matching NASA: waxing lights the right limb, waning the left.
    // Age is days since new moon, so it — not the phase name — decides which limb is lit.
    // Illumination sets the terminator width (a gibbous is more than half lit, a crescent less).
    if (typeof illum === 'number') {
      var c = 1 - 2 * (Math.max(0, Math.min(100, illum)) / 100);
      c = Math.max(-1, Math.min(1, c));
      var fromNew = Math.acos(c) / (2 * Math.PI);
      var waning = age != null ? age > SYNODIC_DAYS / 2 : waningName(data.moonPhaseName);
      return waning ? wrapPhase(1 - fromNew) : fromNew;
    }
    if (age != null) return wrapPhase(age / SYNODIC_DAYS);
    return phaseFromName(data.moonPhaseName);
  }

  function waningName(name) {
    name = String(name || '').toLowerCase();
    return name.indexOf('waning') !== -1 || name.indexOf('last quarter') !== -1 || name.indexOf('third quarter') !== -1;
  }

  function phaseFromName(name) {
    name = String(name || '').toLowerCase();
    if (!name) return null;
    if (name.indexOf('new') !== -1) return 0;
    if (name.indexOf('waxing crescent') !== -1) return 0.125;
    if (name.indexOf('first quarter') !== -1) return 0.25;
    if (name.indexOf('waxing gibbous') !== -1) return 0.375;
    if (name.indexOf('full') !== -1) return 0.5;
    if (name.indexOf('waning gibbous') !== -1) return 0.625;
    if (name.indexOf('last quarter') !== -1 || name.indexOf('third quarter') !== -1) return 0.75;
    if (name.indexOf('waning crescent') !== -1) return 0.875;
    return null;
  }

  function syncMoonPhase(data) {
    if (data && data.moonPhaseName) moonPhaseLabel = data.moonPhaseName;
    var server = phaseFromSnapshot(data);
    if (server != null) phaseOffset = wrapPhase(server - epochPhase(new Date()));
    if (moonCanvas) {
      moonCanvas.setAttribute('aria-label', t('w_moon_canvas', moonPhaseLabel ? phaseLabel(moonPhaseLabel) : t('w_moon')));
    }
  }

  function currentMoonPhase(date) {
    return wrapPhase(epochPhase(date) + phaseOffset);
  }

  // ── Lunar cycle: progress bar, phase strip, next new / full moon ─────────
  var PHASE_STRIP = [ // [illuminated fraction, waxing?] — New → Full → New
    [0, true], [0.25, true], [0.5, true], [0.75, true],
    [1, true], [0.75, false], [0.5, false], [0.25, false]
  ];

  /** SVG path for the lit part of a disc. Waxing lights the right limb (northern hemisphere). */
  function litPath(cx, cy, r, f, waxing) {
    if (f <= 0.001) return '';
    var top = cx + ' ' + (cy - r), bot = cx + ' ' + (cy + r);
    if (f >= 0.999) return 'M' + top + 'A' + r + ' ' + r + ' 0 1 1 ' + bot + 'A' + r + ' ' + r + ' 0 1 1 ' + top + 'Z';
    var rx = Math.max(Math.abs(r * (2 * f - 1)), 0.01);
    var limb = waxing ? 1 : 0;
    var term = waxing ? (f >= 0.5 ? 1 : 0) : (f >= 0.5 ? 0 : 1);
    return 'M' + top + 'A' + r + ' ' + r + ' 0 0 ' + limb + ' ' + bot + 'A' + rx + ' ' + r + ' 0 0 ' + term + ' ' + top + 'Z';
  }

  var phaseStripIndex = -1;
  function renderPhaseStrip(current) {
    var strip = document.getElementById('phase-strip');
    if (!strip || current === phaseStripIndex) return;
    phaseStripIndex = current;
    strip.innerHTML = PHASE_STRIP.map(function (p, i) {
      var lit = litPath(13, 13, 8, p[0], p[1]);
      return '<svg class="phase-icon' + (i === current ? ' current' : '') + '" viewBox="0 0 26 26">'
        + '<circle class="phase-dark" cx="13" cy="13" r="8"/>'
        + (lit ? '<path class="phase-lit" d="' + lit + '"/>' : '')
        + (i === current ? '<circle class="phase-ring" cx="13" cy="13" r="11.5"/>' : '')
        + '</svg>';
    }).join('');
  }

  /** "24 Dec · 26 days" from an ISO instant (exact, from the server) or a day count (estimate, marked ≈). */
  function fmtMoonDate(when, approxDays) {
    var at = null, approx = false;
    if (typeof when === 'string' && when) {
      at = new Date(when);
      if (isNaN(at.getTime())) at = null;
    }
    if (!at && typeof approxDays === 'number' && approxDays >= 0) {
      at = new Date(Date.now() + approxDays * 86400000);
      approx = true;
    }
    if (!at) return '—';
    var days = Math.round((at.getTime() - Date.now()) / 86400000);
    var date = at.toLocaleDateString(I18n.lang, { day: 'numeric', month: 'short' });
    if (days <= 0) return (approx ? '≈ ' : '') + t('stat_tonight');
    if (days === 1) return (approx ? '≈ ' : '') + t('w_tomorrow_date', date);
    return (approx ? '≈ ' : '') + date + ' · ' + t('days_in', days);
  }

  /** Moonrise / moonset as local "HH:mm", with "+1" when it falls on a later local day. */
  function fmtMoonEvent(when) {
    if (typeof when !== 'string' || !when) return t('w_moon_no_event');
    var at = new Date(when);
    if (isNaN(at.getTime())) return '—';
    var time = at.toLocaleTimeString(I18n.lang, { hour: '2-digit', minute: '2-digit', hour12: false });
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var day = new Date(at.getTime()); day.setHours(0, 0, 0, 0);
    var plus = Math.round((day - today) / 86400000);
    return plus > 0 ? time + ' +' + plus : time;
  }

  function renderMoonCycle(data) {
    var age = typeof data.moonAgeDays === 'number' ? data.moonAgeDays : null;
    setText('moon-cycle-day', age != null ? t('moon_cycle_day', age, SYNODIC_DAYS.toLocaleString(I18n.lang, { maximumFractionDigits: 1 })) : '—');
    var pct = age != null ? Math.max(0, Math.min(100, age / SYNODIC_DAYS * 100)) : 0;
    var fill = document.getElementById('moon-cycle-fill');
    if (fill) fill.style.width = pct.toFixed(1) + '%';
    var track = document.getElementById('moon-cycle-track');
    if (track) track.setAttribute('aria-valuenow', String(Math.round(pct)));

    // Strip index from the server's phase name (authoritative), else from the synced phase.
    var named = phaseFromName(data.moonPhaseName);
    var phase = currentMoonPhase(new Date());
    renderPhaseStrip(Math.round((named != null ? named : phase) * 8) % 8);

    // Exact times from the server's true-phase ephemeris; estimate only for older servers.
    setText('moon-next-full', fmtMoonDate(data.nextFullMoon, data.daysUntilFullMoon));
    setText('moon-next-new', fmtMoonDate(data.nextNewMoon, (1 - phase) * SYNODIC_DAYS));
  }

  // Animated is the default. The choice is saved only when the visitor picks one,
  // so a visitor who never chose follows the default.
  function applyGraphic(mode) {
    if (mode !== 'ascii') mode = 'animated';
    document.documentElement.setAttribute('data-moon-graphic', mode);
    document.querySelectorAll('.graphic-btn').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-graphic') === mode ? 'true' : 'false');
    });
    if (moonCanvas) moonCanvas.setAttribute('aria-hidden', mode === 'ascii' ? 'true' : 'false');
    var asciiEl = document.getElementById('moon-ascii');
    if (asciiEl) asciiEl.setAttribute('aria-hidden', mode === 'animated' ? 'true' : 'false');
  }

  applyGraphic(document.documentElement.getAttribute('data-moon-graphic') || 'animated');
  document.querySelectorAll('.graphic-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      applyGraphic(btn.getAttribute('data-graphic'));
      try { localStorage.setItem(GRAPHIC_KEY, document.documentElement.getAttribute('data-moon-graphic')); } catch (e) {}
    });
  });

  // Shadow the unlit limb. phase 0 = new, 0.25 = first quarter (right half lit),
  // 0.5 = full, 0.75 = third quarter (left half lit). Northern hemisphere / NASA.
  function fillPhaseShadow(ctx, cx, cy, R, phase) {
    var cos = Math.cos(phase * Math.PI * 2);
    var rx = Math.max(Math.abs(cos) * R, 0.5);
    ctx.beginPath();
    if (phase <= 0.5) {
      ctx.arc(cx, cy, R, -Math.PI / 2, Math.PI / 2, true);
      ctx.ellipse(cx, cy, rx, R, 0, Math.PI / 2, -Math.PI / 2, cos > 0);
    } else {
      ctx.arc(cx, cy, R, -Math.PI / 2, Math.PI / 2, false);
      ctx.ellipse(cx, cy, rx, R, 0, Math.PI / 2, -Math.PI / 2, -cos > 0);
    }
    ctx.closePath();
    ctx.fill();
  }

  function smoothstep(u) {
    u = Math.max(0, Math.min(1, u));
    return u * u * (3 - 2 * u);
  }
  function landingPose(t, padX, fromX, fromY, groundedY, shipH) {
    var keys = [
      { t: 0, x: fromX, y: fromY, angle: 0.62, thrust: 0.65 },
      { t: 0.18, x: fromX * 0.62 + padX * 0.38, y: fromY * 0.62 + (groundedY - shipH) * 0.38, angle: 0.3, thrust: 0.8 },
      { t: 0.36, x: padX, y: groundedY - shipH * 0.95, angle: 0.05, thrust: 1 },
      { t: 0.54, x: padX, y: groundedY, angle: 0, thrust: 0.9 },
      { t: 0.62, x: padX, y: groundedY, angle: 0, thrust: 0 },
      { t: 0.8, x: padX, y: groundedY, angle: 0, thrust: 0 },
      { t: 0.9, x: padX + shipH * 0.15, y: groundedY - shipH * 1.15, angle: -0.22, thrust: 1 },
      { t: 1, x: fromX, y: fromY, angle: 0.62, thrust: 0.65 }
    ];
    var i = 0;
    while (i < keys.length - 2 && t > keys[i + 1].t) i++;
    var a = keys[i];
    var b = keys[i + 1];
    var u = smoothstep((t - a.t) / (b.t - a.t));
    return {
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
      angle: a.angle + (b.angle - a.angle) * u,
      thrust: a.thrust + (b.thrust - a.thrust) * u
    };
  }
  function drawMoonBase(ctx, x, y, scale, now, thrustNearby) {
    if (scale < 6) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.ellipse(0, scale * 0.02, scale * 0.62, scale * 0.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40, 36, 32, 0.28)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, 0, scale * 0.46, scale * 0.16, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#3e4450';
    ctx.fill();
    ctx.lineWidth = Math.max(1, scale * 0.035);
    ctx.strokeStyle = thrustNearby > 0.4 ? 'rgba(255, 214, 120, 0.95)' : 'rgba(214, 222, 232, 0.8)';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-scale * 0.3, 0);
    ctx.lineTo(scale * 0.3, 0);
    ctx.moveTo(0, -scale * 0.1);
    ctx.lineTo(0, scale * 0.1);
    ctx.strokeStyle = 'rgba(255, 206, 96, 0.85)';
    ctx.lineWidth = Math.max(1, scale * 0.025);
    ctx.stroke();
    ctx.strokeStyle = '#9aa6b2';
    ctx.lineWidth = Math.max(1, scale * 0.04);
    ctx.beginPath();
    ctx.moveTo(-scale * 0.34, -scale * 0.02);
    ctx.lineTo(-scale * 0.62, -scale * 0.08);
    ctx.stroke();
    ctx.fillStyle = '#e7eef5';
    ctx.beginPath();
    ctx.ellipse(-scale * 0.72, -scale * 0.1, scale * 0.24, scale * 0.11, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7f93a6';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#c5d0dc';
    ctx.fillRect(-scale * 0.9, -scale * 0.12, scale * 0.16, scale * 0.07);
    ctx.beginPath();
    ctx.arc(-scale * 0.28, -scale * 0.08, scale * 0.13, Math.PI, 0);
    ctx.lineTo(-scale * 0.15, -scale * 0.08);
    ctx.fillStyle = 'rgba(186, 224, 255, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#8eb4d0';
    ctx.stroke();
    ctx.save();
    ctx.translate(scale * 0.42, -scale * 0.18);
    ctx.rotate(-0.45);
    ctx.fillStyle = '#16385f';
    ctx.fillRect(0, -scale * 0.07, scale * 0.4, scale * 0.14);
    ctx.strokeStyle = 'rgba(130, 196, 255, 0.7)';
    ctx.strokeRect(0, -scale * 0.07, scale * 0.4, scale * 0.14);
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(scale * 0.16, 0);
    ctx.lineTo(scale * 0.2, -scale * 0.42);
    ctx.strokeStyle = '#d5dbe3';
    ctx.lineWidth = Math.max(1, scale * 0.03);
    ctx.stroke();
    var beaconOn = Math.sin(now / 260) > 0;
    ctx.beginPath();
    ctx.arc(scale * 0.2, -scale * 0.42, scale * 0.04, 0, Math.PI * 2);
    ctx.fillStyle = beaconOn ? '#ff3b3b' : '#6e2424';
    ctx.fill();
    if (beaconOn) {
      ctx.beginPath();
      ctx.arc(scale * 0.2, -scale * 0.42, scale * 0.09, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 60, 60, 0.28)';
      ctx.fill();
    }
    ctx.restore();
  }
  function drawLandingDust(ctx, x, y, scale, amount, now) {
    if (amount < 0.08) return;
    var i;
    ctx.save();
    for (i = 0; i < 12; i++) {
      var ang = (i / 12) * Math.PI * 2 + now / 320;
      var dist = scale * (0.35 + 0.7 * (0.5 + 0.5 * Math.sin(now / 160 + i))) * amount;
      ctx.globalAlpha = 0.18 * amount;
      ctx.fillStyle = '#d9c7aa';
      ctx.beginPath();
      ctx.ellipse(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist * 0.32, scale * 0.08, scale * 0.03, ang, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  function drawRocket(ctx, x, y, height, angle, thrust, now) {
    window.OrbitlySpaceArt.rocket(ctx, x, y, height, angle, thrust, now);
  }
  /**
   * One frame of the animated moon. opts (all optional): loopNow, the landing loop's own clock
   * (it waits while the rocket is out on an outing); rocketAway, leaving the pad empty;
   * lunar, the Earth's shadow on a lunar eclipse day; solar, the Sun behind the Moon on a
   * solar eclipse day (see flight.js).
   */
  function drawAnimatedMoon(now, opts) {
    if (!moonCtx || !moonCanvas) return;
    opts = opts || {};
    var loopNow = opts.loopNow == null ? now : opts.loopNow;
    var solar = opts.solar;
    var rect = moonCanvas.getBoundingClientRect();
    var cssW = Math.max(1, Math.round(rect.width));
    var cssH = Math.max(1, Math.round(rect.height));
    if (cssW < 2 || cssH < 2) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var pw = Math.round(cssW * dpr);
    var ph = Math.round(cssH * dpr);
    if (moonCanvas.width !== pw || moonCanvas.height !== ph) {
      moonCanvas.width = pw;
      moonCanvas.height = ph;
    }
    var ctx = moonCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    var theme = document.documentElement.getAttribute('data-theme') || 'dark';
    var lightTheme = theme === 'light' || theme === 'mission' || theme === 'daylight';
    var starColor = lightTheme ? 'rgba(40, 60, 90, 0.55)' : 'rgba(255, 255, 255, 0.9)';
    var starIndex;
    for (starIndex = 0; starIndex < moonStars.length; starIndex++) {
      var starDot = moonStars[starIndex];
      var twinkle = 0.25 + 0.75 * Math.abs(Math.sin(now / 700 * starDot.v + starDot.p));
      ctx.globalAlpha = twinkle;
      ctx.fillStyle = starColor;
      ctx.beginPath();
      ctx.arc(((starDot.x + now / 90000) % 1) * cssW, starDot.y * cssH, starDot.s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    var cx = cssW / 2;
    var cy = cssH / 2 + Math.sin(now / 2400) * 2;
    var radius = Math.min(cssW, cssH) * 0.36;
    var phase = currentMoonPhase(new Date());
    var pulse = 0.65 + 0.35 * Math.sin(now / 1100);
    var glow = cssVar('--moon-glow', 'rgba(240, 230, 140, 0.45)');
    if (!glow || glow === 'transparent') glow = lightTheme ? 'rgba(90, 110, 140, 0.28)' : 'rgba(240, 230, 140, 0.4)';

    var halo = ctx.createRadialGradient(cx, cy, radius * 0.7, cx, cy, radius * 1.7);
    halo.addColorStop(0, glow);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.55 + 0.45 * pulse;
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (solar) {
      // The Sun behind the Moon: the Moon stays put, so the Sun moves the other way. Its glare
      // and corona are kept inside the canvas, so they fade out rather than being cut off.
      var sunR = radius / solar.moon;
      var sunX = cx - solar.dx * sunR, sunY = cy - solar.dy * sunR;
      var room = Math.min(sunX, cssW - sunX, sunY, cssH - sunY) / sunR;
      window.OrbitlySpaceArt.sun(ctx, sunX, sunY, sunR, solar, Math.max(1.1, room));
    }

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    var lightX = Math.sin(phase * Math.PI * 2) * radius * 0.42;
    var disc = ctx.createRadialGradient(cx + lightX * 0.3, cy - radius * 0.28, radius * 0.08, cx, cy, radius);
    disc.addColorStop(0, '#fffdf8');
    disc.addColorStop(0.5, '#e7dcc0');
    disc.addColorStop(1, '#b6a684');
    ctx.fillStyle = disc;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

    var rot = Math.sin(now / 4200) * 0.28;
    var tilt = Math.sin(now / 6100) * 0.08;
    function project(lon, lat) {
      var x = Math.cos(lat) * Math.sin(lon + rot);
      var y = Math.sin(lat + tilt);
      var z = Math.cos(lat) * Math.cos(lon + rot);
      return { x: cx + x * radius, y: cy - y * radius, z: z };
    }

    var feature;
    ctx.fillStyle = 'rgba(120, 110, 96, 0.28)';
    for (feature = 0; feature < moonMaria.length; feature++) {
      var mare = moonMaria[feature];
      var marePoint = project(mare.lon, mare.lat);
      if (marePoint.z <= 0.05) continue;
      ctx.beginPath();
      ctx.ellipse(marePoint.x, marePoint.y, mare.r * radius * marePoint.z, mare.r * radius * 0.72 * marePoint.z, rot, 0, Math.PI * 2);
      ctx.fill();
    }
    for (feature = 0; feature < moonCraters.length; feature++) {
      var crater = moonCraters[feature];
      var craterPoint = project(crater.lon, crater.lat);
      if (craterPoint.z <= 0.08) continue;
      var craterRadius = crater.r * radius * craterPoint.z;
      ctx.beginPath();
      ctx.arc(craterPoint.x, craterPoint.y, craterRadius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(90, 82, 70, ' + (0.35 * crater.shade) + ')';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(craterPoint.x - craterRadius * 0.2, craterPoint.y - craterRadius * 0.2, craterRadius * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 250, 236, 0.18)';
      ctx.fill();
    }

    var sheen = now / 2600;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(sheen) * radius * 0.34, cy + Math.sin(sheen * 0.8) * radius * 0.18, radius * 0.09, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fill();

    ctx.fillStyle = 'rgba(7, 10, 20, 0.84)';
    fillPhaseShadow(ctx, cx, cy, radius, phase);

    var limb = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius);
    limb.addColorStop(0, 'rgba(0,0,0,0)');
    limb.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = limb;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    if (solar && solar.covered > 0) {
      // Against the Sun the Moon is a black disc, its night side towards us.
      ctx.fillStyle = 'rgba(10, 11, 16, ' + Math.min(1, solar.appear * (0.55 + 0.45 * solar.covered)) + ')';
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    }

    var base = project(0.22, -0.38);
    var baseScale = radius * 0.34 * Math.max(base.z, 0.35);
    var shipH = Math.max(26, radius * 0.46);
    var groundedY = base.y - shipH * 0.4;
    var fromX = Math.min(cssW - 18, cx + radius * 0.95);
    var fromY = Math.max(14, cy - radius * 0.95);
    var loopMs = window.OrbitlyFlight.LANDING_LOOP_MS;
    var pose = landingPose((((loopNow % loopMs) + loopMs) % loopMs) / loopMs, base.x, fromX, fromY, groundedY, shipH);
    var closeness = opts.rocketAway ? 0 : 1 - Math.min(1, Math.hypot(pose.x - base.x, pose.y - groundedY) / (shipH * 1.4));
    drawMoonBase(ctx, base.x, base.y, baseScale, now, pose.thrust * closeness);
    if (opts.lunar) window.OrbitlySpaceArt.earthShadow(ctx, cx, cy, radius, opts.lunar);
    ctx.restore();

    if (!opts.rocketAway) {
      drawLandingDust(ctx, base.x, base.y, baseScale, pose.thrust * closeness, now);
      drawRocket(ctx, pose.x, pose.y, shipH, pose.angle, pose.thrust, now);
    }

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 248, 230, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // ── Outings, spacecraft passes and Sky Calendar events ────────────────────
  // Now and then the rocket leaves its landing loop for an outing over the whole page (a
  // tour, the catch tower, or a planet or probe), spacecraft from low Earth orbit drift
  // across, and on Sky Calendar days meteors streak past or an eclipse plays on the moon.
  // Paths are in flight.js and drawings in spaceart.js. They are drawn on #flight-layer, a
  // see-through canvas over the page that never takes clicks. Only while the animated moon
  // is showing, and not with reduced motion.
  var Flight = window.OrbitlyFlight;
  var Art = window.OrbitlySpaceArt;
  var flightCanvas = document.getElementById('flight-layer');
  var flightCtx = flightCanvas ? flightCanvas.getContext('2d') : null;
  var reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var outing = {
    schedule: new Flight.Schedule(),
    homeMs: 0,          // time spent with the rocket at home, for the schedule
    loopOffset: 0,      // landing-loop clock = now - loopOffset while at home
    trip: null, tripStart: 0, tripLoop: 0,
    pass: null, passStart: 0, passMs: 0,
    passSchedule: new Flight.Schedule(30000, [40000, 80000], Flight.PASS_SHARES),
    forceKind: null, forceCraft: null, demoDay: null,
    day: null, events: null, shower: null, lunar: null, solar: null, meteors: null,
    planetCache: null, drawn: false, prev: 0
  };

  // Flyby switches in the menu: planets (the rocket's trips to the planets, Pluto and the
  // deep-space probes), satellites (the near-Earth passes) and sky (meteor showers and
  // eclipses on their days). All on unless turned off.
  var FLYBY_KEY = 'orbitly.flybys';
  var flybys = { planets: true, satellites: true, sky: true };
  try {
    var savedFlybys = JSON.parse(localStorage.getItem(FLYBY_KEY) || '{}');
    Object.keys(flybys).forEach(function (k) { if (typeof savedFlybys[k] === 'boolean') flybys[k] = savedFlybys[k]; });
  } catch (e) {}
  document.querySelectorAll('.switch[data-flyby]').forEach(function (sw) {
    var key = sw.getAttribute('data-flyby');
    sw.setAttribute('aria-checked', flybys[key] ? 'true' : 'false');
    sw.addEventListener('click', function () {
      flybys[key] = !flybys[key];
      sw.setAttribute('aria-checked', flybys[key] ? 'true' : 'false');
      try { localStorage.setItem(FLYBY_KEY, JSON.stringify(flybys)); } catch (e) {}
      if (key === 'satellites' && !flybys.satellites) endPass();   // clear the sky now
    });
  });

  function animationsAllowed() { return !(reducedMotion && reducedMotion.matches); }
  function outingsAllowed() {
    return !!flightCtx && animationsAllowed() && !document.hidden
      && document.documentElement.getAttribute('data-moon-graphic') === 'animated';
  }

  function localDay(d) {
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /** Look up today's showers and eclipses once a day (from two days back, as a shower stays
   *  active for two nights after its peak). */
  function skyEventsToday() {
    var today = outing.demoDay || localDay(new Date());
    if (today === outing.day) return;
    outing.day = today;
    outing.shower = outing.lunar = outing.solar = outing.meteors = null;
    var from = new Date(today + 'T12:00:00');
    from.setDate(from.getDate() - 2);
    fetch('/api/sky-events?count=40&from=' + localDay(from))
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function (events) {
        if (outing.day !== today) return;
        outing.shower = Flight.showerToday(today, events);
        outing.lunar = Flight.eclipseToday(today, events, 'lunar_eclipse');
        outing.solar = Flight.eclipseToday(today, events, 'solar_eclipse');
      })
      .catch(function (err) {
        console.warn('[Sky] Could not load today\'s events:', err.message);
        setTimeout(function () { if (outing.day === today) outing.day = null; }, 600000);
      });
  }

  function layerSize() {
    var el = document.documentElement;
    return [el.clientWidth || window.innerWidth, el.clientHeight || window.innerHeight];
  }

  function endTrip(now) {
    if (!outing.trip) return;
    outing.trip = null;
    outing.planetCache = null;
    outing.loopOffset = now - outing.tripLoop;   // the loop carries on with its descent
    outing.schedule.flown(outing.homeMs);
  }

  function endPass() {
    if (!outing.pass) return;
    outing.pass = null;
    outing.passSchedule.flown(outing.passMs);
  }

  /** Move everything on by a frame and return what to draw. */
  function fly(prev, now, moonRect, mw, mh) {
    var allowed = outingsAllowed();
    var size = layerSize(), lw = size[0], lh = size[1];
    var ship = Flight.shipHeight(mw, mh);
    var scene = { meteors: [], crafts: null, trip: null, ship: ship };
    var step = Math.min(Math.max(now - prev, 0), 100);
    skyEventsToday();

    if (allowed && flybys.sky && outing.shower) {
      var shower = outing.shower;
      if (!outing.meteors || outing.meteors.key !== shower.event.key) {
        outing.meteors = new Flight.MeteorStream(shower.event.key, shower.perMinute);
      }
      outing.meteors.update(now, lw, lh);
      scene.meteors = outing.meteors.meteors(now);
    }

    if (outing.pass) {
      var passed = now - outing.passStart;
      if (!allowed || outing.pass.done(passed)) endPass();
      else scene.crafts = { name: outing.pass.name, size: outing.pass.size, poses: outing.pass.crafts(passed) };
    } else {
      outing.passMs += step;
      if (allowed && (outing.forceCraft || (flybys.satellites && outing.passSchedule.due(outing.passMs)))
          && lw >= 6 * ship && lh >= 4 * ship) {
        var craft = outing.forceCraft || outing.passSchedule.nextKind();
        outing.forceCraft = null;
        outing.pass = new Flight.CraftPass(craft, lw, lh, ship);
        outing.passStart = now;
      }
    }

    var lp = Flight.launchPoint(mw, mh, now);
    var launch = [moonRect.left + lp[0], moonRect.top + lp[1]];
    if (outing.trip) {
      var elapsed = now - outing.tripStart, trip = outing.trip;
      if (!allowed || trip.done(elapsed)) {
        endTrip(now);
      } else {
        scene.trip = { kind: trip.kind, pose: trip.pose(elapsed, launch), tower: trip.tower(elapsed),
          spot: trip.spot, planet: trip.planet(elapsed), behind: trip.behind(elapsed) };
      }
      return scene;
    }

    outing.homeMs += step;
    if (!allowed || !(outing.forceKind || outing.schedule.due(outing.homeMs))) return scene;
    var loopMs = Flight.LANDING_LOOP_MS;
    var loop = now - outing.loopOffset, before = prev - outing.loopOffset;
    if (Math.floor(loop / loopMs) === Math.floor(before / loopMs)) return scene;   // leave only as the loop sends the rocket away
    if (launch[0] < 0 || launch[0] > lw || launch[1] < 0 || launch[1] > lh || lw < 4 * ship || lh < 4 * ship) {
      return scene;    // the moon is scrolled out of sight or the window is too small: try next loop
    }
    var kind = outing.forceKind || outing.schedule.nextKind();
    if (!outing.forceKind && !flybys.planets && Flight.PLANETS[kind]) {
      kind = Math.random() < 0.4 ? 'tour' : 'tower';    // keep the tours and tower trips in their usual mix
    }
    outing.forceKind = null;
    var roomy = lw >= 10 * ship && lh >= 7 * ship;
    if (kind === 'tower' && roomy) {
      outing.trip = new Flight.TowerTrip(launch, lw, lh, Flight.towerFor(lw, lh, ship));
    } else if (kind === 'mars' && roomy && lh >= 8 * ship) {
      outing.trip = new Flight.MarsTrip(launch, lw, lh, ship);
    } else if (Flight.PLANETS[kind] && kind !== 'mars' && roomy) {
      outing.trip = new Flight.PlanetTrip(kind, launch, lw, lh, ship);
    } else {
      outing.trip = new Flight.Tour(launch, lw, lh, 1.4 * ship);
    }
    outing.tripStart = now;
    outing.tripLoop = Math.floor(loop / loopMs) * loopMs;
    return scene;
  }

  /** The planet through an offscreen canvas, redrawn only when it has turned or faded a
   *  step, and faded as a whole. */
  function drawPlanet(ctx, p, dpr) {
    if (p.appear <= 0) return;
    var reach = p.radius * Art.planetReach(p.name);
    var key = [p.name, p.x.toFixed(1), p.y.toFixed(1), p.radius.toFixed(1), p.appear.toFixed(2),
      Math.floor(p.spin / 0.02), dpr].join('|');
    var cache = outing.planetCache;
    if (!cache || cache.key !== key) {
      var px = Math.ceil(2 * reach * dpr);
      var canvas = cache ? cache.canvas : document.createElement('canvas');
      canvas.width = px;
      canvas.height = px;
      var c = canvas.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.translate(reach - p.x, reach - p.y);
      Art.planet(c, p.name, p.x, p.y, p.radius, p.appear, p.spin);
      cache = outing.planetCache = { key: key, canvas: canvas };
    }
    ctx.save();
    ctx.globalAlpha = p.appear;
    ctx.drawImage(cache.canvas, p.x - reach, p.y - reach, 2 * reach, 2 * reach);
    ctx.restore();
  }

  function drawTower(ctx, trip, now, part) {
    var spot = trip.spot, state = trip.tower;
    if (state.rise <= 0) return;
    // The whole tower slides up from below the bottom of the window.
    var total = (Flight.TOWER.MAST_H + 1.0) * spot.shipH;
    ctx.save();
    ctx.translate(0, (1 - state.rise) * total);
    Art.tower(ctx, spot, state, now, part);
    ctx.restore();
  }

  function drawFlightLayer(scene, now) {
    if (!flightCtx) return;
    var busy = scene.meteors.length || scene.crafts || scene.trip;
    if (!busy && !outing.drawn) return;
    var size = layerSize(), lw = size[0], lh = size[1];
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var pw = Math.round(lw * dpr), ph = Math.round(lh * dpr);
    if (flightCanvas.width !== pw || flightCanvas.height !== ph) {
      flightCanvas.width = pw;
      flightCanvas.height = ph;
    }
    var ctx = flightCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, lw, lh);
    outing.drawn = !!busy;
    if (!busy) return;

    var theme = document.documentElement.getAttribute('data-theme') || 'dark';
    var light = theme === 'light' || theme === 'mission' || theme === 'daylight';
    scene.meteors.forEach(function (m) { Art.meteor(ctx, m, light); });   // the sky, behind everything
    if (scene.crafts) {
      scene.crafts.poses.forEach(function (c) {
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.angle);
        Art.craft(ctx, scene.crafts.name, 0, 0, scene.crafts.size, c.glint);
        ctx.restore();
      });
    }
    var trip = scene.trip;
    if (!trip) return;
    if (trip.tower) drawTower(ctx, trip, now, 'back');
    if (trip.planet && !trip.behind) drawPlanet(ctx, trip.planet, dpr);
    drawRocket(ctx, trip.pose.x, trip.pose.y, scene.ship, trip.pose.angle, trip.pose.thrust, now);
    if (trip.planet && trip.behind) drawPlanet(ctx, trip.planet, dpr);   // on the far side of the orbit
    if (trip.tower) drawTower(ctx, trip, now, 'front');
  }

  // For demos and checks, from the browser console: orbitlyDemo.outing('saturn') (at the
  // rocket's next take-off), orbitlyDemo.pass('starlink'), orbitlyDemo.day('2026-12-14').
  window.orbitlyDemo = {
    outing: function (kind) { outing.forceKind = kind || 'tour'; },
    pass: function (name) { outing.forceCraft = name || 'iss'; },
    day: function (iso) { outing.demoDay = iso || null; outing.day = null; },
    state: function () {
      return { outing: outing.trip && outing.trip.kind, pass: outing.pass && outing.pass.name, allowed: outingsAllowed(),
        shower: outing.shower && outing.shower.event.key, lunar: outing.lunar && outing.lunar.key,
        solar: outing.solar && outing.solar.key };
    }
  };

  var moonRaf = 0;
  var moonTimer = 0;
  function moonTick() {
    var now = performance.now();
    var prev = outing.prev || now;
    outing.prev = now;
    if (!moonCanvas) return;
    var rect = moonCanvas.getBoundingClientRect();
    var scene = fly(prev, now, rect, Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)));
    var eclipses = animationsAllowed() && flybys.sky;
    drawAnimatedMoon(now, {
      loopNow: outing.trip ? outing.tripLoop : now - outing.loopOffset,
      rocketAway: !!outing.trip,
      lunar: eclipses && outing.lunar ? Flight.lunarShadow(now, Flight.eclipseKind(outing.lunar)) : null,
      solar: eclipses && outing.solar ? Flight.solarEclipse(now, Flight.eclipseKind(outing.solar)) : null
    });
    drawFlightLayer(scene, now);
  }
  function startMoonLoop() {
    if (moonRaf) return;
    (function frame() {
      moonTick();
      moonRaf = requestAnimationFrame(frame);
    })();
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (moonRaf) {
        cancelAnimationFrame(moonRaf);
        moonRaf = 0;
      }
      if (!moonTimer) moonTimer = setInterval(moonTick, 33);
    } else if (moonTimer) {
      clearInterval(moonTimer);
      moonTimer = 0;
      startMoonLoop();
    } else {
      startMoonLoop();
    }
  });
  if (document.hidden) moonTimer = setInterval(moonTick, 33);
  else startMoonLoop();
  window.addEventListener('resize', moonTick);

  // Visit analytics are omitted from the desktop app. Nothing is reported.
  (function reportVisit() {})();

  // Compact view: one micro-card per dashboard card, in the reader's order, skipping
  // cards they hid and feeds that have nothing to show. Remembered only in this browser.
  (function compactView() {
    var KEY = 'orbitly-compact';
    var button = document.getElementById('compact-btn');
    var grid = document.getElementById('compact-grid');
    if (!button || !grid) return;
    var on = false;
    var queued = 0;

    function readDashboard() {
      var main = document.querySelector('main.card-grid');
      if (!main) return [];
      return Array.prototype.map.call(main.querySelectorAll('.card[id]'), function (card) {
        return {
          id: card.id,
          hidden: !!card.hidden,
          layoutHidden: card.classList.contains('is-layout-hidden')
        };
      });
    }

    function sync() {
      if (!window.OrbitlyCompact) return;
      var wanted = OrbitlyCompact.sequence(readDashboard());
      var current = [];
      var byId = {};
      Array.prototype.forEach.call(grid.children, function (el) {
        var id = el.getAttribute && el.getAttribute('data-dashboard');
        if (!id) return;
        current.push(id);
        byId[id] = el;
      });
      var plan = OrbitlyCompact.reconcile(current, wanted.map(function (item) { return item.id; }));
      if (plan.unchanged) return;
      // Remove only cards that left the set. Moving every child through a
      // fragment disconnects them, and each reconnect fetches again.
      plan.remove.forEach(function (id) {
        if (byId[id] && byId[id].parentNode) byId[id].parentNode.removeChild(byId[id]);
      });
      var cursor = grid.firstElementChild;
      var missing = false;
      wanted.forEach(function (item) {
        var el = byId[item.id];
        if (!el) {
          el = document.createElement('orbitly-micro-card');
          el.setAttribute('live', '');
          el.setAttribute('card', item.card);
          el.setAttribute('data-dashboard', item.id);
          byId[item.id] = el;
          missing = true;
        }
        if (el !== cursor) grid.insertBefore(el, cursor);
        cursor = el.nextElementSibling;
      });
      if (!missing || !on || !window.OrbitlyMicroCard) return;
      var gap = false;
      wanted.forEach(function (item) {
        var el = byId[item.id];
        if (!el || el.payload) return;
        if (OrbitlyMicroCard.fill && OrbitlyMicroCard.fill(el)) return;
        gap = true;
      });
      if (gap && OrbitlyMicroCard.loadAll) OrbitlyMicroCard.loadAll();
    }

    function schedule() {
      if (queued) return;
      queued = requestAnimationFrame(function () { queued = 0; sync(); });
    }

    function apply(next) {
      on = next;
      if (on) {
        document.documentElement.setAttribute('data-compact', 'on');
        grid.hidden = false;
        button.setAttribute('aria-pressed', 'true');
        button.textContent = t('dev_compact_on');
        sync();
        if (window.OrbitlyMicroCard && OrbitlyMicroCard.loadAll) OrbitlyMicroCard.loadAll();
      } else {
        document.documentElement.removeAttribute('data-compact');
        grid.hidden = true;
        button.setAttribute('aria-pressed', 'false');
        button.textContent = t('dev_compact');
      }
    }

    var main = document.querySelector('main.card-grid');
    if (main && window.MutationObserver) {
      var observer = new MutationObserver(schedule);
      observer.observe(main, { childList: true });
      var band = main.querySelector('.space-weather-band');
      if (band) observer.observe(band, { childList: true });
      main.querySelectorAll('.card[id]').forEach(function (card) {
        observer.observe(card, { attributes: true, attributeFilter: ['hidden', 'class'] });
      });
    }

    try { on = localStorage.getItem(KEY) === 'on'; } catch (e) {}
    sync();
    apply(on);
    button.addEventListener('click', function () {
      on = !on;
      try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) {}
      apply(on);
    });
    var tour = document.getElementById('tour-btn');
    if (tour) tour.addEventListener('click', function () { if (on) { on = false; try { localStorage.setItem(KEY, 'off'); } catch (e) {} apply(false); } });
    document.addEventListener('orbitly:translated', function () { apply(on); });
  })();

})();
