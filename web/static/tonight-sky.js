/* Tonight sky: altitude through the dark window, drawn on this device.
 *
 * Samples come from tonight.js (astronomy-engine). Meteor showers and eclipses
 * come from /api/sky-events. Passes, when the overhead card has them, come from
 * OrbitlyPasses. Nothing here is invented. The Sun's altitude only names
 * twilight; it is not shown as a clock time.
 */
(function (root) {
  'use strict';

  var STAR_SEED = 20261214;
  var HIT_PX = 16;
  var PASS_NEAR_MS = 90 * 60 * 1000;

  var PHASE_KEY = {
    day: 'tonight_day',
    civil: 'tonight_civil',
    nautical: 'tonight_nautical',
    astro: 'tonight_astro'
  };

  var scene = null;
  var events = [];
  var hoverTime = null;
  var scrubTime = null;
  var pinned = false;
  var focusId = null;
  var hits = [];
  var stars = [];
  var starKey = '';
  var canvas = null;
  var ctx = null;
  var viewW = 0;
  var viewH = 0;
  var raf = 0;
  var clock = 0;
  var reduced = false;
  var offscreen = false;
  var dragging = false;

  function tr(key) {
    var i18n = root.I18n;
    if (i18n && typeof i18n.t === 'function') return i18n.t.apply(null, arguments);
    return key;
  }

  function locale() {
    return root.I18n && root.I18n.lang ? root.I18n.lang : undefined;
  }

  function nightOn() {
    return typeof document !== 'undefined' && document.documentElement &&
      document.documentElement.getAttribute('data-night') === 'on';
  }

  /**
   * Day keeps a deep blue sky. Night is grey only: the page filter turns grey
   * into dim red, so a white or blue stroke here would glare once it is tinted.
   */
  function palette(night) {
    if (night) {
      return {
        sky: ['#000000', '#0c0c0c', '#161616'],
        star: '#a8a8a8',
        starCap: 0.72,
        wash: { day: 'rgba(70,70,70,0.18)', civil: 'rgba(108,108,108,0.16)', nautical: 'rgba(86,86,86,0.14)', astro: 'rgba(28,28,28,0.2)' },
        grid: 'rgba(150,150,150,0.28)',
        horizon: 'rgba(196,196,196,0.55)',
        now: '#d0d0d0',
        nowSoft: 'rgba(208,208,208,0.28)',
        scrub: '#e0e0e0',
        label: '#c8c8c8',
        muted: 'rgba(154,154,154,0.85)',
        moon: '#dcdcdc',
        planet: '#b0b0b0',
        pass: '#989898',
        meteor: '#c4c4c4',
        focus: '#e4e4e4'
      };
    }
    return {
      sky: ['#07111f', '#0c1c30', '#10243a'],
      star: '#ecf4fc',
      starCap: 0,
      wash: {
        day: 'rgba(70,90,110,0.18)',
        civil: 'rgba(150,120,70,0.16)',
        nautical: 'rgba(50,80,120,0.18)',
        astro: 'rgba(8,16,36,0.12)'
      },
      grid: 'rgba(170,196,214,0.22)',
      horizon: 'rgba(214,228,238,0.7)',
      now: '#f4f7fb',
      nowSoft: 'rgba(244,247,251,0.28)',
      scrub: '#ffffff',
      label: '#d5e2ee',
      muted: 'rgba(186,206,220,0.8)',
      moon: '#f3e7b2',
      planet: '#8ec8ff',
      pass: '#d5e4f2',
      meteor: '#f7f1e4',
      focus: '#ffffff'
    };
  }

  function twilightPhase(sunAlt) {
    if (!isFinite(sunAlt)) return 'day';
    if (sunAlt >= 0) return 'day';
    if (sunAlt >= -6) return 'civil';
    if (sunAlt >= -12) return 'nautical';
    return 'astro';
  }

  /** Moon-phase name key. Boundaries match tonight.js. */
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

  function bandsFrom(samples) {
    if (!samples || !samples.length) return [];
    var bands = [];
    var phase = twilightPhase(samples[0].sun);
    var start = samples[0].t;
    for (var i = 1; i < samples.length; i++) {
      var next = twilightPhase(samples[i].sun);
      if (next === phase) continue;
      bands.push({ start: start, end: samples[i].t, phase: phase });
      phase = next;
      start = samples[i].t;
    }
    bands.push({ start: start, end: samples[samples.length - 1].t, phase: phase });
    return bands;
  }

  function fraction(t, start, end) {
    if (!(end > start) || !isFinite(t)) return 0;
    var f = (t - start) / (end - start);
    if (f < 0) return 0;
    if (f > 1) return 1;
    return f;
  }

  function layoutBox(width, height) {
    return {
      left: 28,
      right: 10,
      top: 12,
      bottom: 22,
      width: width,
      height: height
    };
  }

  function xOf(t, start, end, box) {
    var span = box.width - box.left - box.right;
    return box.left + fraction(t, start, end) * span;
  }

  function timeOf(x, start, end, box) {
    var span = box.width - box.left - box.right;
    if (!(span > 0) || !(end > start)) return start;
    var f = (x - box.left) / span;
    if (f < 0) f = 0;
    if (f > 1) f = 1;
    return start + f * (end - start);
  }

  /** Higher altitude is higher on the canvas. The horizon sits near the lower third. */
  function yOf(alt, box) {
    var plotTop = box.top;
    var plotBottom = box.height - box.bottom;
    var clamped = alt;
    if (clamped < -8) clamped = -8;
    if (clamped > 90) clamped = 90;
    var f = (clamped + 8) / 98;
    return plotBottom - f * (plotBottom - plotTop);
  }

  function horizonY(box) {
    return yOf(0, box);
  }

  function altAt(points, t) {
    if (!points || !points.length || !isFinite(t)) return null;
    if (t <= points[0].t) return points[0].alt;
    var last = points[points.length - 1];
    if (t >= last.t) return last.alt;
    for (var i = 1; i < points.length; i++) {
      if (points[i].t < t) continue;
      var a = points[i - 1];
      var b = points[i];
      var span = b.t - a.t;
      var u = span === 0 ? 0 : (t - a.t) / span;
      return a.alt + (b.alt - a.alt) * u;
    }
    return last.alt;
  }

  function fieldAt(points, t, key) {
    if (!points || !points.length || !isFinite(t)) return null;
    var best = points[0];
    var bestGap = Math.abs(points[0].t - t);
    for (var i = 1; i < points.length; i++) {
      var gap = Math.abs(points[i].t - t);
      if (gap < bestGap) {
        best = points[i];
        bestGap = gap;
      }
    }
    return best[key] == null ? null : best[key];
  }

  function peakPoint(points) {
    var best = null;
    for (var i = 0; i < (points ? points.length : 0); i++) {
      if (!isFinite(points[i].alt)) continue;
      if (!best || points[i].alt > best.alt) best = points[i];
    }
    return best;
  }

  function clockSpan(ms) {
    var s = Math.round(Number(ms) / 1000);
    if (!isFinite(s) || s < 0) s = 0;
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    if (h > 0) return h + 'h ' + pad(m) + 'm';
    if (m > 0) return m + 'm ' + pad(sec) + 's';
    return sec + 's';
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function starfield(count, seed) {
    var rng = mulberry32(seed || 1);
    var out = [];
    var n = count > 0 ? count : 0;
    for (var i = 0; i < n; i++) {
      out.push({
        x: rng(),
        y: rng(),
        r: rng() < 0.1 ? 1.25 : 0.55,
        a: 0.28 + rng() * 0.55,
        phase: rng() * Math.PI * 2,
        twinkle: rng() < 0.4
      });
    }
    return out;
  }

  function hitTest(dots, x, y, slop) {
    var best = null;
    var bestD = slop;
    for (var i = 0; i < (dots ? dots.length : 0); i++) {
      var d = Math.hypot(dots[i].x - x, dots[i].y - y);
      if (d <= bestD) {
        best = dots[i];
        bestD = d;
      }
    }
    return best;
  }

  function sunAt(samples, t) {
    if (!samples || !samples.length) return null;
    if (t <= samples[0].t) return samples[0].sun;
    var last = samples[samples.length - 1];
    if (t >= last.t) return last.sun;
    for (var i = 1; i < samples.length; i++) {
      if (samples[i].t < t) continue;
      var a = samples[i - 1];
      var b = samples[i];
      var span = b.t - a.t;
      var u = span === 0 ? 0 : (t - a.t) / span;
      return a.sun + (b.sun - a.sun) * u;
    }
    return last.sun;
  }

  function darkest(samples) {
    var best = null;
    for (var i = 0; i < (samples ? samples.length : 0); i++) {
      if (!best || samples[i].sun < best.sun) best = samples[i];
    }
    return best;
  }

  function activeShowers(list) {
    return (list || []).filter(function (event) {
      if (!event || event.kind !== 'meteor_shower') return false;
      var days = Number(event.daysFromToday);
      return isFinite(days) && days >= -2 && days <= 2;
    }).sort(function (a, b) { return (b.zhr || 0) - (a.zhr || 0); });
  }

  function eclipsesToday(list) {
    return (list || []).filter(function (event) {
      if (!event) return false;
      if (event.kind !== 'solar_eclipse' && event.kind !== 'lunar_eclipse') return false;
      return Number(event.daysFromToday) === 0;
    });
  }

  function eventName(event) {
    if (!event) return '';
    var key = (event.kind === 'meteor_shower' ? 'shower_' : 'ecl_') + event.key;
    var value = tr(key);
    return value === key ? (event.name || '') : value;
  }

  function passesInWindow(passes, start, end) {
    var byCraft = {};
    (passes || []).forEach(function (pass) {
      if (!pass) return;
      var t = pass.start && pass.start.getTime ? pass.start.getTime() : Number(pass.start);
      if (!isFinite(t) || t < start || t > end) return;
      var endMs = pass.end && pass.end.getTime ? pass.end.getTime() : Number(pass.end);
      var row = {
        id: 'pass:' + pass.key + ':' + t,
        craft: pass.key,
        t: t,
        end: isFinite(endMs) ? endMs : null,
        maxEl: pass.maxEl,
        kind: 'pass'
      };
      if (!byCraft[pass.key] || row.t < byCraft[pass.key].t) byCraft[pass.key] = row;
    });
    return Object.keys(byCraft).map(function (key) { return byCraft[key]; });
  }

  function upcomingPasses() {
    if (!root.OrbitlyPasses || typeof root.OrbitlyPasses.upcoming !== 'function') return [];
    try {
      return root.OrbitlyPasses.upcoming() || [];
    } catch (e) {
      return [];
    }
  }

  function shown() {
    if (typeof document === 'undefined') return false;
    if (document.visibilityState === 'hidden') return false;
    var card = document.getElementById('card-tonight');
    if (!card || card.hidden || card.classList.contains('is-layout-hidden')) return false;
    if (offscreen) return false;
    return true;
  }

  function viewTime() {
    if (hoverTime != null) return hoverTime;
    if (pinned && scrubTime != null) return scrubTime;
    return Date.now();
  }

  function trackingNow() {
    return hoverTime == null && !(pinned && scrubTime != null);
  }

  function inkFor(kind, ink) {
    if (kind === 'moon') return ink.moon;
    if (kind === 'pass') return ink.pass;
    if (kind === 'meteor' || kind === 'eclipse') return ink.meteor;
    return ink.planet;
  }

  function curvesFor(model) {
    var list = [];
    (model.tracks || []).forEach(function (track) {
      var peak = peakPoint(track.points);
      if (!peak || !(peak.alt > 0)) return;
      list.push({ track: track, peak: peak });
    });
    list.sort(function (a, b) { return b.peak.alt - a.peak.alt; });
    var kept = [];
    var planets = 0;
    for (var i = 0; i < list.length; i++) {
      var kind = list[i].track.kind;
      var id = list[i].track.id;
      if (id === focusId || kind === 'moon') {
        kept.push(list[i]);
        continue;
      }
      if (kind === 'planet' && planets < 4 && list[i].peak.alt >= 5) {
        kept.push(list[i]);
        planets++;
      }
    }
    return kept;
  }

  function markersFor(model, when) {
    var box = layoutBox(viewW, viewH);
    var out = [];
    curvesFor(model).forEach(function (row) {
      var peak = row.peak;
      out.push({
        id: row.track.id,
        kind: row.track.kind,
        label: row.track.label,
        t: peak.t,
        alt: peak.alt,
        x: xOf(peak.t, model.start, model.end, box),
        y: yOf(peak.alt, box)
      });
    });
    var dark = darkest(model.sun);
    if (dark) {
      activeShowers(events).forEach(function (shower) {
        out.push({
          id: 'meteor:' + shower.key,
          kind: 'meteor',
          label: eventName(shower),
          t: dark.t,
          alt: 0,
          x: xOf(dark.t, model.start, model.end, box),
          y: horizonY(box)
        });
      });
      eclipsesToday(events).forEach(function (eclipse) {
        out.push({
          id: 'eclipse:' + eclipse.key,
          kind: 'eclipse',
          label: eventName(eclipse),
          t: dark.t,
          alt: 0,
          x: xOf(dark.t, model.start, model.end, box),
          y: horizonY(box)
        });
      });
    }
    passesInWindow(upcomingPasses(), model.start, model.end).forEach(function (pass) {
      var name = tr(pass.craft === 'tiangong' ? 'sat_tiangong' : pass.craft === 'hubble' ? 'sat_hubble' : 'sat_iss');
      out.push({
        id: pass.id,
        kind: 'pass',
        label: name,
        t: pass.t,
        alt: 0,
        maxEl: pass.maxEl,
        x: xOf(pass.t, model.start, model.end, box),
        y: horizonY(box)
      });
    });
    return out;
  }

  function ensureStars() {
    var count = Math.max(18, Math.min(64, Math.round(viewW / 16)));
    var key = count + ':' + viewW;
    if (key === starKey && stars.length) return;
    starKey = key;
    stars = starfield(count, STAR_SEED);
  }

  function drawFrame(nowMs) {
    if (!ctx || viewW < 2 || viewH < 2) return;
    var ink = palette(nightOn());
    var sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, ink.sky[0]);
    sky.addColorStop(0.55, ink.sky[1]);
    sky.addColorStop(1, ink.sky[2]);
    ctx.clearRect(0, 0, viewW, viewH);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);
    ensureStars();
    var box = layoutBox(viewW, viewH);
    var ground = horizonY(box);

    if (scene && scene.end > scene.start) {
      bandsFrom(scene.sun).forEach(function (band) {
        var x0 = xOf(band.start, scene.start, scene.end, box);
        var x1 = xOf(band.end, scene.start, scene.end, box);
        ctx.fillStyle = ink.wash[band.phase] || ink.wash.day;
        ctx.fillRect(x0, box.top, Math.max(1, x1 - x0), ground - box.top + 8);
      });
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, viewW, ground);
    ctx.clip();
    stars.forEach(function (star) {
      var alpha = star.a;
      if (!reduced && star.twinkle) {
        alpha *= 0.65 + 0.35 * Math.sin(nowMs / 900 + star.phase);
      }
      if (ink.starCap) alpha = Math.min(alpha, ink.starCap);
      ctx.fillStyle = ink.star;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(star.x * viewW, box.top + star.y * (ground - box.top - 6), star.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    });
    ctx.restore();

    ctx.strokeStyle = ink.grid;
    ctx.lineWidth = 1;
    [30, 60].forEach(function (alt) {
      var y = yOf(alt, box);
      ctx.beginPath();
      ctx.moveTo(box.left, y);
      ctx.lineTo(viewW - box.right, y);
      ctx.stroke();
      if (viewW >= 420) {
        ctx.fillStyle = ink.muted;
        ctx.font = '10px system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(alt), box.left - 4, y);
      }
    });

    ctx.strokeStyle = ink.horizon;
    ctx.beginPath();
    ctx.moveTo(box.left, ground);
    ctx.lineTo(viewW - box.right, ground);
    ctx.stroke();

    hits = [];
    if (!scene || !(scene.end > scene.start)) {
      paintLabels(box, ink, null);
      return;
    }

    curvesFor(scene).forEach(function (row) {
      var color = inkFor(row.track.kind, ink);
      ctx.beginPath();
      var pen = false;
      row.track.points.forEach(function (point) {
        if (!(point.alt > 0)) {
          pen = false;
          return;
        }
        var x = xOf(point.t, scene.start, scene.end, box);
        var y = yOf(point.alt, box);
        if (!pen) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        pen = true;
      });
      ctx.strokeStyle = color;
      ctx.globalAlpha = row.track.id === focusId ? 1 : 0.8;
      ctx.lineWidth = row.track.kind === 'moon' ? 1.8 : 1.2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    });

    var when = viewTime();
    var pulse = reduced ? 0.85 : (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(nowMs / 420)));
    drawGuide(xOf(Date.now(), scene.start, scene.end, box), ink.now, ink.nowSoft, pulse, box, ground);
    if (!trackingNow()) {
      drawGuide(xOf(when, scene.start, scene.end, box), ink.scrub, ink.nowSoft, 1, box, ground);
    }

    var markers = markersFor(scene, when);
    hits = markers;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    var placed = [];
    markers.forEach(function (marker) {
      var color = marker.id === focusId ? ink.focus : inkFor(marker.kind, ink);
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      if (marker.kind === 'pass' || marker.kind === 'meteor' || marker.kind === 'eclipse') {
        ctx.moveTo(marker.x, marker.y - 5);
        ctx.lineTo(marker.x + 4.5, marker.y);
        ctx.lineTo(marker.x, marker.y + 5);
        ctx.lineTo(marker.x - 4.5, marker.y);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.arc(marker.x, marker.y, marker.kind === 'moon' ? 4.2 : 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      if (marker.id === focusId) {
        ctx.beginPath();
        ctx.arc(marker.x, marker.y, 7.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      var showLabel = marker.id === focusId || marker.kind === 'moon' || viewW >= 640;
      if (!showLabel || !marker.label) return;
      var text = marker.label;
      var width = ctx.measureText(text).width;
      var lx = marker.x + 6;
      if (lx + width > viewW - 6) lx = marker.x - width - 6;
      var ly = marker.y - 8;
      var blocked = placed.some(function (box) {
        return Math.abs(box.y - ly) < 12 && lx < box.right && lx + width > box.left;
      });
      if (blocked && marker.id !== focusId) return;
      placed.push({ left: lx, right: lx + width, y: ly });
      ctx.fillStyle = ink.label;
      ctx.textAlign = 'left';
      ctx.fillText(text, lx, ly);
    });

    paintLabels(box, ink, when);
  }

  function drawGuide(x, color, soft, alpha, box, ground) {
    if (!isFinite(x)) return;
    ctx.strokeStyle = soft;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, box.top);
    ctx.lineTo(x, ground + 6);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, box.top + 4, 2.4 + alpha * 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function paintLabels(box, ink, when) {
    ctx.fillStyle = ink.muted;
    ctx.font = '10px system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    if (!scene) return;
    ctx.textAlign = 'left';
    ctx.fillText(tr('tonight_dusk'), box.left, viewH - 4);
    ctx.textAlign = 'right';
    ctx.fillText(tr('tonight_dawn'), viewW - box.right, viewH - 4);
    if (when != null && trackingNow()) {
      ctx.fillStyle = ink.label;
      ctx.textAlign = 'center';
      var x = xOf(Date.now(), scene.start, scene.end, box);
      var label = tr('tonight_now');
      if (x > box.left + 36 && x < viewW - box.right - 36) ctx.fillText(label, x, viewH - 4);
    }
  }

  function formatClock(ms) {
    try {
      return new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  function countdownText(now) {
    if (!scene || !(scene.end > scene.start)) return tr('tonight_no_night');
    if (now < scene.start) return tr('tonight_countdown_dusk', clockSpan(scene.start - now));
    if (now > scene.end) return tr('tonight_countdown_dawn', clockSpan(0));
    return tr('tonight_countdown_dawn', clockSpan(scene.end - now));
  }

  function bodiesAt(when) {
    if (!scene) return [];
    var rows = [];
    (scene.tracks || []).forEach(function (track) {
      var alt = altAt(track.points, when);
      if (alt == null || !(alt > 0)) return;
      var row = {
        id: track.id,
        kind: track.kind,
        label: track.label,
        alt: alt,
        mag: track.mag
      };
      if (track.kind === 'moon') {
        var phase = fieldAt(track.points, when, 'phase');
        var illum = fieldAt(track.points, when, 'illum');
        if (phase != null && illum != null) {
          row.phase = tr('tonight_phase', tr(phaseKey(phase)), illum);
        }
      }
      rows.push(row);
    });
    rows.sort(function (a, b) { return b.alt - a.alt; });
    return rows;
  }

  function paintReadout() {
    var clockEl = document.getElementById('tonight-clock');
    var phaseEl = document.getElementById('tonight-phase-chip');
    var countEl = document.getElementById('tonight-count');
    var nowBtn = document.getElementById('tonight-now');
    var kpEl = document.getElementById('tonight-kp');
    var chips = document.getElementById('tonight-chips');
    var now = Date.now();
    var when = scene ? viewTime() : now;
    if (clockEl) clockEl.textContent = scene ? formatClock(when) : '—';
    if (phaseEl) {
      var phase = scene ? twilightPhase(sunAt(scene.sun, when)) : '';
      phaseEl.textContent = phase ? tr(PHASE_KEY[phase] || PHASE_KEY.day) : '';
      phaseEl.setAttribute('data-phase', phase);
    }
    if (countEl) countEl.textContent = scene ? countdownText(now) : '';
    if (nowBtn) nowBtn.setAttribute('aria-pressed', trackingNow() ? 'true' : 'false');
    if (kpEl) {
      var kpNode = document.getElementById('earth-aurora');
      var kp = kpNode ? parseFloat(String(kpNode.textContent).replace(',', '.')) : NaN;
      var showKp = trackingNow() && isFinite(kp);
      kpEl.hidden = !showKp;
      kpEl.textContent = showKp ? tr('tonight_kp', kp) : '';
    }
    if (!chips) return;
    var signature = '';
    var items = scene ? bodiesAt(when) : [];
    activeShowers(events).forEach(function (shower) {
      items.push({ id: 'meteor:' + shower.key, kind: 'meteor', label: eventName(shower), badge: true });
    });
    if (scene) {
      passesInWindow(upcomingPasses(), scene.start, scene.end).forEach(function (pass) {
        if (Math.abs(pass.t - when) > PASS_NEAR_MS && !(pass.end && when >= pass.t && when <= pass.end)) return;
        var name = tr(pass.craft === 'tiangong' ? 'sat_tiangong' : pass.craft === 'hubble' ? 'sat_hubble' : 'sat_iss');
        items.push({
          id: pass.id,
          kind: 'pass',
          label: name,
          badge: true,
          extra: formatClock(pass.t)
        });
      });
    }
    signature = items.map(function (item) {
      return item.id + ':' + (isFinite(item.alt) ? Math.round(item.alt) : '') + ':' + (item.phase || '');
    }).join('|') + '#' + (focusId || '');
    if (chips.getAttribute('data-sig') === signature) {
      markRows();
      return;
    }
    chips.setAttribute('data-sig', signature);
    chips.textContent = '';
    items.forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tonight-chip' + (item.id === focusId ? ' is-on' : '');
      btn.setAttribute('data-id', item.id);
      var text = item.label || '';
      if (!item.badge && isFinite(item.alt)) text += ' ' + tr('tonight_alt', item.alt);
      if (item.phase) text += ' · ' + item.phase;
      else if (isFinite(item.mag)) text += ' · ' + tr('tonight_mag', item.mag);
      if (item.extra) text += ' · ' + item.extra;
      btn.textContent = text;
      btn.addEventListener('click', function () { focus(item.id); });
      chips.appendChild(btn);
    });
    markRows();
    if (canvas && scene) {
      var summary = tr('tonight_sky_label') + ' ' + formatClock(when);
      canvas.setAttribute('aria-label', summary);
    }
  }

  function markRows() {
    if (typeof document === 'undefined') return;
    var rows = document.querySelectorAll('#card-tonight .tonight-row');
    rows.forEach(function (row) {
      var on = focusId && row.getAttribute('data-body') === focusId;
      row.classList.toggle('is-selected', !!on);
      if (row.getAttribute('role') === 'button') row.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function focus(id) {
    focusId = id || null;
    if (focusId && String(focusId).indexOf('pass:') !== 0 && String(focusId).indexOf('meteor:') !== 0) {
      try {
        document.dispatchEvent(new CustomEvent('orbitly:tonight-focus', { detail: { id: focusId } }));
      } catch (e) {}
    }
    var chips = document.getElementById('tonight-chips');
    if (chips) chips.removeAttribute('data-sig');
    paintReadout();
    drawFrame(root.performance ? performance.now() : 0);
  }

  function releaseNow() {
    pinned = false;
    scrubTime = null;
    hoverTime = null;
    paintReadout();
    drawFrame(root.performance ? performance.now() : 0);
  }

  function fit() {
    if (!canvas) return;
    var rect = canvas.getBoundingClientRect();
    viewW = Math.max(2, Math.round(rect.width));
    viewH = Math.max(2, Math.round(rect.height));
    var dpr = Math.min((root.devicePixelRatio || 1), 2);
    var bw = Math.round(viewW * dpr);
    var bh = Math.round(viewH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx = canvas.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function pump() {
    if (raf || reduced || !shown()) return;
    function frame(now) {
      if (reduced || !shown()) {
        raf = 0;
        drawFrame(now);
        return;
      }
      drawFrame(now);
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
  }

  function onSecond() {
    if (!shown()) return;
    paintReadout();
    if (reduced || !raf) drawFrame(root.performance ? performance.now() : 0);
  }

  function setScene(next) {
    var changed = !scene || !next || scene.start !== next.start || scene.end !== next.end;
    scene = next;
    if (changed) releaseNow();
    else {
      var chips = document.getElementById('tonight-chips');
      if (chips) chips.removeAttribute('data-sig');
      paintReadout();
    }
    fit();
    drawFrame(root.performance ? performance.now() : 0);
    pump();
  }

  function pointerTime(event) {
    if (!canvas || !scene) return null;
    var rect = canvas.getBoundingClientRect();
    var x = event.clientX - rect.left;
    return timeOf(x, scene.start, scene.end, layoutBox(rect.width, rect.height));
  }

  function bind() {
    canvas = document.getElementById('tonight-canvas');
    if (!canvas || !canvas.getContext) return;
    reduced = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var nowBtn = document.getElementById('tonight-now');
    if (nowBtn) nowBtn.addEventListener('click', releaseNow);
    canvas.addEventListener('pointerdown', function (event) {
      if (!scene) return;
      dragging = true;
      if (canvas.setPointerCapture) {
        try { canvas.setPointerCapture(event.pointerId); } catch (e) {}
      }
      hoverTime = pointerTime(event);
      paintReadout();
      drawFrame(performance.now());
    });
    canvas.addEventListener('pointermove', function (event) {
      if (!scene) return;
      if (!dragging && event.pointerType === 'touch') return;
      hoverTime = pointerTime(event);
      var rect = canvas.getBoundingClientRect();
      var hit = hitTest(hits, event.clientX - rect.left, event.clientY - rect.top, HIT_PX);
      canvas.style.cursor = hit ? 'pointer' : 'ew-resize';
      paintReadout();
    });
    function endPointer(event) {
      if (!dragging) return;
      dragging = false;
      var rect = canvas.getBoundingClientRect();
      var hit = hitTest(hits, event.clientX - rect.left, event.clientY - rect.top, HIT_PX);
      scrubTime = hoverTime != null ? hoverTime : pointerTime(event);
      hoverTime = null;
      pinned = true;
      if (hit) focusId = hit.id;
      var chips = document.getElementById('tonight-chips');
      if (chips) chips.removeAttribute('data-sig');
      paintReadout();
      drawFrame(performance.now());
    }
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', function () {
      dragging = false;
      hoverTime = null;
      paintReadout();
    });
    canvas.addEventListener('pointerleave', function () {
      if (dragging) return;
      hoverTime = null;
      canvas.style.cursor = '';
      paintReadout();
      drawFrame(performance.now());
    });
    canvas.addEventListener('keydown', function (event) {
      if (!scene) return;
      var step = 5 * 60 * 1000;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        var base = pinned && scrubTime != null ? scrubTime : Date.now();
        scrubTime = timeOf(
          xOf(base + (event.key === 'ArrowRight' ? step : -step), scene.start, scene.end, layoutBox(viewW, viewH)),
          scene.start, scene.end, layoutBox(viewW, viewH)
        );
        pinned = true;
        paintReadout();
        drawFrame(performance.now());
      } else if (event.key === 'Home' || event.key === 'Escape') {
        event.preventDefault();
        if (event.key === 'Escape') focusId = null;
        releaseNow();
      }
    });
    if (root.ResizeObserver && canvas.parentNode) {
      new root.ResizeObserver(function () { fit(); drawFrame(performance.now()); }).observe(canvas.parentNode);
    } else if (root.addEventListener) {
      root.addEventListener('resize', function () { fit(); drawFrame(performance.now()); });
    }
    document.addEventListener('orbitly:night', function () { drawFrame(performance.now()); });
    document.addEventListener('orbitly:card-layout', function () {
      fit();
      drawFrame(performance.now());
      pump();
    });
    document.addEventListener('visibilitychange', function () {
      if (shown()) {
        onSecond();
        pump();
      } else {
        stop();
      }
    });
    var card = document.getElementById('card-tonight');
    if (card && root.IntersectionObserver) {
      new root.IntersectionObserver(function (entries) {
        var entry = entries && entries[0];
        offscreen = !(entry && entry.isIntersecting);
        if (shown()) {
          fit();
          onSecond();
          pump();
        } else {
          stop();
        }
      }, { threshold: 0.05 }).observe(card);
    }
    if (root.matchMedia) {
      var query = root.matchMedia('(prefers-reduced-motion: reduce)');
      var onMotion = function () {
        reduced = !!query.matches;
        if (reduced) stop();
        else pump();
        drawFrame(performance.now());
      };
      if (query.addEventListener) query.addEventListener('change', onMotion);
    }
    fit();
    drawFrame(0);
    if (!clock) clock = root.setInterval(onSecond, 1000);
    pump();
    if (typeof fetch === 'function') {
      fetch('/api/sky-events?count=16', { headers: { 'Accept': 'application/json' } })
        .then(function (res) { return res && res.ok ? res.json() : null; })
        .then(function (data) {
          events = Array.isArray(data) ? data : [];
          var chips = document.getElementById('tonight-chips');
          if (chips) chips.removeAttribute('data-sig');
          paintReadout();
          drawFrame(performance.now());
        })
        .catch(function () {});
    }
  }

  var api = {
    palette: palette,
    twilightPhase: twilightPhase,
    phaseKey: phaseKey,
    bandsFrom: bandsFrom,
    fraction: fraction,
    layoutBox: layoutBox,
    xOf: xOf,
    yOf: yOf,
    timeOf: timeOf,
    altAt: altAt,
    peakPoint: peakPoint,
    clockSpan: clockSpan,
    starfield: starfield,
    hitTest: hitTest,
    activeShowers: activeShowers,
    passesInWindow: passesInWindow,
    setScene: setScene,
    focus: focus,
    focused: function () { return focusId; }
  };

  root.OrbitlyTonightSky = api;
  if (typeof module === 'object' && module.exports && typeof document === 'undefined') module.exports = api;

  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
