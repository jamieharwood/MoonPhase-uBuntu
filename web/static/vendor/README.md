# Vendored browser libraries

Static files loaded by the dashboard. There is no JavaScript bundler; these builds are copied in unchanged.

## astronomy-engine

| | |
|---|---|
| Name | astronomy-engine |
| Pinned version | 2.1.19 |
| Upstream | https://github.com/cosinekitty/astronomy |
| Package | https://www.npmjs.com/package/astronomy-engine/v/2.1.19 |
| File | `astronomy.browser.min.js` (official browser build from that release) |
| Licence | MIT. Copyright (c) 2019-2023 Don Cross. The licence text is in the file header. |

The Tonight card and the pass predictions use this build locally in the browser. It is not loaded from a CDN, and it does not receive the visitor's coordinates.

## satellite.js

| | |
|---|---|
| Name | satellite.js |
| Pinned version | 6.0.1 |
| Upstream | https://github.com/shashwatak/satellite-js |
| Package | https://www.npmjs.com/package/satellite.js/v/6.0.1 |
| File | `satellite.min.js` (official browser build, `dist/satellite.min.js`) |
| Licence | MIT. Copyright (C) 2013 Shashwat Kandadai, UCSC Jack Baskin School of Engineering. The minified build omitted the notice, so the MIT text is prepended as a comment. |

`json2satrec` reads CelesTrak OMM JSON. `twoline2satrec` is the fallback when only a two-line element set is available. Propagation stays in the browser.

## World outline

| | |
|---|---|
| Name | Natural Earth 1:110m land |
| Pinned source | [ne_110m_land.geojson](https://github.com/martynafford/natural-earth-geojson/blob/master/110m/physical/ne_110m_land.json) from [Natural Earth](https://www.naturalearthdata.com/) 110m cultural/physical land |
| File | `world-110m.json` |
| Licence | Public domain. Natural Earth releases its data into the public domain. |

Coordinates are rounded to 0.01° and thinned with Douglas–Peucker (ε = 0.02°) so the file stays near 70 KB. One Antarctic edge runs along latitude −90° between ±180°; that is the south border of the map, not a track across it.
