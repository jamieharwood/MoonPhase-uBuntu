/* Equirectangular ground tracks for the station card.
 * Positions are passed in already calculated. This file does not fetch elements
 * and does not read a location except the observer point it is given.
 */
(function (root) {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var land = null;
  var landPromise = null;
  var scene = null;

  /**
   * Split a lon/lat polyline so no segment crosses the antimeridian.
   * Each input point is kept. A crossing inserts a point on +180 and the next
   * segment starts on -180 (or the other way round).
   */
  function splitAtAntimeridian(points) {
    if (!points || !points.length) return [];
    var segments = [];
    var seg = [points[0]];
    for (var i = 1; i < points.length; i++) {
      var a = seg[seg.length - 1];
      var b = points[i];
      var raw = b.lon - a.lon;
      if (Math.abs(raw) <= 180) {
        seg.push(b);
        continue;
      }
      var unwrapped = a.lon + (raw > 0 ? raw - 360 : raw + 360);
      var edge = unwrapped > a.lon ? 180 : -180;
      var denom = unwrapped - a.lon;
      var t = denom === 0 ? 0 : (edge - a.lon) / denom;
      if (t < 0) t = 0;
      if (t > 1) t = 1;
      var lat = a.lat + (b.lat - a.lat) * t;
      seg.push({ lon: edge, lat: lat });
      segments.push(seg);
      seg = [{ lon: -edge, lat: lat }, b];
    }
    if (seg.length) segments.push(seg);
    return segments;
  }

  /** Equirectangular: x is longitude shifted into 0..360, y is latitude flipped into 0..180. */
  function project(lon, lat) {
    return { x: lon + 180, y: 90 - lat };
  }

  function loadLand() {
    if (landPromise) return landPromise;
    if (typeof fetch !== 'function') {
      landPromise = Promise.resolve(null);
      return landPromise;
    }
    landPromise = fetch('/vendor/world-110m.json', { headers: { 'Accept': 'application/json' } })
      .then(function (res) {
        if (!res.ok) throw new Error('outline');
        return res.json();
      })
      .then(function (json) {
        land = json;
        draw();
        return json;
      })
      .catch(function () {
        land = null;
        return null;
      });
    return landPromise;
  }

  function svgEl(name, attrs) {
    var node = document.createElementNS(NS, name);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    }
    return node;
  }

  function landPath(ring) {
    var d = '';
    var pen = false;
    for (var i = 0; i < ring.length; i++) {
      var point = ring[i];
      var xy = project(point[0], point[1]);
      var cmd = (pen ? 'L' : 'M') + xy.x.toFixed(2) + ' ' + xy.y.toFixed(2);
      if (pen) {
        var prev = ring[i - 1];
        var jump = Math.abs(point[0] - prev[0]) > 180;
        var polar = point[1] <= -85 && prev[1] <= -85;
        if (jump && !polar) cmd = 'M' + xy.x.toFixed(2) + ' ' + xy.y.toFixed(2);
      }
      d += cmd;
      pen = true;
    }
    return d ? d + 'Z' : '';
  }

  function outlinePath() {
    if (!land || !land.features) return '';
    var d = '';
    land.features.forEach(function (feature) {
      var geometry = feature && feature.geometry;
      if (!geometry) return;
      var polys = geometry.type === 'MultiPolygon' ? geometry.coordinates
        : geometry.type === 'Polygon' ? [geometry.coordinates] : [];
      polys.forEach(function (poly) {
        poly.forEach(function (ring) { d += landPath(ring); });
      });
    });
    return d;
  }

  function pointsAttr(segment) {
    return segment.map(function (point) {
      var xy = project(point.lon, point.lat);
      return xy.x.toFixed(2) + ',' + xy.y.toFixed(2);
    }).join(' ');
  }

  function draw() {
    if (!scene || !scene.svg || !document.body) return;
    var svg = scene.svg;
    var model = scene.model || {};
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.appendChild(svgEl('path', { class: 'sky-graticule', d: graticule() }));
    var outline = outlinePath();
    if (outline) svg.appendChild(svgEl('path', { class: 'sky-land', d: outline }));
    (model.crafts || []).forEach(function (craft) {
      (craft.segments || []).forEach(function (segment) {
        if (!segment || segment.length < 2) return;
        svg.appendChild(svgEl('polyline', {
          class: 'sky-track',
          'data-craft': craft.key,
          points: pointsAttr(segment)
        }));
      });
      if (!craft.position) return;
      var xy = project(craft.position.lon, craft.position.lat);
      svg.appendChild(svgEl('circle', {
        class: 'sky-dot',
        'data-craft': craft.key,
        cx: xy.x.toFixed(2),
        cy: xy.y.toFixed(2),
        r: '2.2'
      }));
      if (!craft.label) return;
      var anchorEnd = xy.x > 300;
      var text = svgEl('text', {
        class: 'sky-label',
        'data-craft': craft.key,
        x: (anchorEnd ? xy.x - 3 : xy.x + 3).toFixed(2),
        y: (xy.y - 2.4).toFixed(2),
        'text-anchor': anchorEnd ? 'end' : 'start'
      });
      text.textContent = craft.label;
      svg.appendChild(text);
    });
    if (model.observer && isFinite(model.observer.lon) && isFinite(model.observer.lat)) {
      var here = project(model.observer.lon, model.observer.lat);
      svg.appendChild(svgEl('circle', {
        class: 'sky-you',
        cx: here.x.toFixed(2),
        cy: here.y.toFixed(2),
        r: '2.4'
      }));
    }
  }

  function graticule() {
    var d = '';
    [-120, -60, 0, 60, 120].forEach(function (lon) {
      var x = project(lon, 0).x.toFixed(2);
      d += 'M' + x + ' 0L' + x + ' 180';
    });
    [-60, -30, 0, 30, 60].forEach(function (lat) {
      var y = project(0, lat).y.toFixed(2);
      d += 'M0 ' + y + 'L360 ' + y;
    });
    return d;
  }

  function render(svg, model) {
    scene = { svg: svg, model: model };
    if (!landPromise) loadLand();
    draw();
  }

  var api = {
    splitAtAntimeridian: splitAtAntimeridian,
    project: project,
    render: render,
    loadLand: loadLand
  };

  root.OrbitlySkyMap = api;
  if (typeof module === 'object' && module.exports && typeof document === 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
