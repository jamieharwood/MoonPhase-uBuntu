# MoonPhase for Ubuntu

A native Ubuntu desktop app (GTK4 + libadwaita, Python) ported from the
[MoonPhase](https://github.com/jamieharwood/MoonPhase) Spring Boot web dashboard.
It shows the same astronomy data, but as a desktop app instead of a server and browser.

![MoonPhase on Ubuntu](docs/screenshot.png)

## Features

| Card | Contents |
|---|---|
| 🌙 **Moon Phase** | Illumination %, phase name, the web dashboard's animated moon: a turning moon with the current phase, drifting stars and a rocket landing at a moon base (or the original ASCII art), progress through the lunar cycle with a phase strip, the exact dates of the next new and full moon, Earth–Moon distance |
| ☀️ **Solar System** | Mercury → Pluto distance from the Sun with light travel time |
| 🌍 **Earth** | Orbital speed, daylight hours, sunrise/sunset (UTC), axial tilt, NOAA aurora Kp index, location |
| 🛰️ **Near Earth** | ISS / Tiangong / Hubble altitudes from the latest TLEs, Starlink and Kuiper counts, total objects in orbit, people on each spacecraft (★ = aboard the ISS), and a spread picture of those orbits |
| 🛰️ **Overhead** | Ground tracks, a north-up zenith compass and the next passes of the ISS, Tiangong and Hubble, calculated on this computer for the saved coordinates. Times are UTC |
| 🚀 **Deep Space** | James Webb (from JPL Horizons), Voyager 1 & 2 and New Horizons, as distances from Earth |
| 📅 **Upcoming Events** | Solstices, perihelion and aphelion, sorted by days remaining |
| 🌠 **Sky Calendar** | The next meteor shower peaks (with how bright the Moon will be that night) and solar and lunar eclipses to 2030, from the Android app |
| 🌊 **Earth–Moon tides** | Equilibrium tidal index for the lunar month, a scrubber, and the next high and low in UTC for the saved coordinates. Open-ocean model |
| 🌙 **Tonight** | Altitude of the planets now at the saved coordinates, and whether the sky is dark, in twilight or in daylight |
| 🌌 **Radiant sky** | Annual meteor showers from getorbitly.app, with guide stars around the radiant |
| ⚡ **Aurora & solar activity** | Kp bars, G-scale, solar wind, aurora chance from the public oval, X-ray class, sunspots and an Earth-directed CME |
| 🚀 **Launches, approaches, comets** | Upcoming launches, close approaches and bright comets from the public getorbitly.app feeds |
| 📊 **Historical Data** | Chart of any of the 36 stored metrics over 7 days to all time, including the tidal index, CSV export, *Populate Past* backfill, reset |

Other features:

- **Main menu** (the ☰ button or <kbd>F10</kbd>): a panel laid out like the web dashboard's menu, with theme swatches, night mode, distance units, language, the Flybys switches and notifications, then Ko-fi, GitHub Sponsors, *Send feedback*, Preferences, Keyboard Shortcuts, About and a locked *Advanced* section (Populate Past, Reset History). Export CSV is the button on the History card. Settings apply at once and leave the panel open; an action, a click outside or <kbd>Esc</kbd> closes it.
- **Units**: AU, km or miles (main menu → *Distance units*) for Solar System and Deep Space distances. Near-Earth values (the Moon, orbit altitudes, James Webb) are always in km or miles, never AU.
- **Themes** (main menu → *Theme*): pick one of ten palettes from the web dashboard (Classic, Light, Monochrome, Mission Blue, Sky, Neon, Daylight, Indigo, Copper, Gold), or follow the desktop.
- **Space animations** (on by default; *Preferences → Display*): now and then the moon base's rocket keeps going when it takes off, flies a random loop around the whole window and comes back to land. Sometimes a catch tower rises in the bottom-right corner instead: the rocket is caught by its arms, lowered onto the launch table, and launches from it to fly home while the tower sinks out of sight. Or Mars appears somewhere in the window: the rocket orbits it, passing behind the planet on the far side, lands on its surface, takes off again and flies home as Mars fades. The other planets, Pluto, and the James Webb, Voyager and New Horizons probes turn up the same way for an orbit and a flyby (Saturn and Uranus with their rings). Separately, now and then a spacecraft from low Earth orbit drifts across the window, drawn with its real layout and facing the way it flies: the ISS, Tiangong, Hubble, or a train of Starlink or Amazon Kuiper satellites. It flies on a layer that never takes clicks, and stays home when the moon is hidden or desktop animations are off. On the Sky Calendar's days the sky joins in: around each meteor shower's peak, meteors streak across the window from the shower's radiant (more for busy showers like the Geminids, fewer under a bright Moon); on a lunar eclipse the Earth's shadow sweeps across the animated Moon, turning it coppery red when total; and on a solar eclipse the Sun appears behind the Moon and is covered, showing the corona at totality or a ring of fire when annular.
- **Flybys** (main menu → *Flybys*, all on by default, as on the web dashboard): switch off the animations' extras one at a time. **Planets** stops the rocket's trips to the planets, Pluto and the probes (its window tours and catch-tower visits carry on), **Satellites** the near-Earth passes (switching it off clears one in flight), and **Sky events** the meteor showers and eclipses.
- **Night mode** (main menu, *Preferences* or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>N</kbd>): red on black for stargazing, as in the Android app. It replaces the theme, draws the Moon in red and hides the colour emoji, so no green or blue light reaches dark-adapted eyes.
- **Languages**: English, German, Spanish, French and Portuguese (Brazil). Orbitly follows the desktop's language (`LANGUAGE` / `LANG`), or pick one in *Preferences → Display → Language* (applies the next time it starts). Numbers and dates are written the local way. Most strings are shared with the web dashboard and the Android app.
- **Refresh**: the button, <kbd>F5</kbd> or <kbd>Ctrl</kbd>+<kbd>R</kbd>. Calculated values update every minute. Almost live feeds are re-fetched every 15 minutes. Cached results are kept (Kp for 15 minutes, James Webb for 1 hour, LEO for 6 hours, and the getorbitly.app feeds for a few minutes).
- **Compact** and **Television** (header, or <kbd>F11</kbd> for television): the compact cards from `https://getorbitly.app/api/micro-cards`, and a full-screen rotation of those cards. <kbd>Escape</kbd> asks "Exit Orbitly?"; confirming Exit closes the app. <kbd>F11</kbd> again leaves television and returns to the dashboard. <kbd>T</kbd> starts a guided tour of the cards on screen.
- **Dashboard layout** (main menu): show, hide and reorder the cards on this computer.
- **Desktop notifications** cover geomagnetic storms, full moons, meteor shower peaks and bright satellite passes. Storms (Kp ≥ 5 or a G-scale alert) and a full moon tonight or tomorrow are sent at most once every 6 hours. Meteor shower peaks and bright passes each have their own switch: a shower is announced on its peak night, and a bright pass about 15 minutes before it rises, once each. Times in a pass notification are UTC.
- **Awtrix clock push** (optional): sends the same `/api/custom` metrics as the original.
- **Preferences** (<kbd>Ctrl</kbd>+<kbd>,</kbd>): space animations on or off, location, history storage, retention, notifications, Awtrix.
- **Feedback and support** (main menu): *Send feedback* opens an email to feedback@greenlarma.com in your mail app; *Support Orbitly on Ko-fi* and *Sponsor Orbitly on GitHub* open those pages in the browser.

## Accuracy

The calculations are the same as the web app's and are checked against
[JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) by `tests/test_astro.py`, using the
same reference values:

| Quantity | Method | Typical error vs Horizons |
|---|---|---|
| Planet distances (Sun and Earth) | JPL Keplerian element tables, full 3-D Kepler solution | ≤ 0.2 % |
| Moon distance | Lunar orbit plus principal perturbations | ≤ ~600 km |
| Moon illumination / phase | True Sun–Moon elongation | < 0.1 %; new/full moon within minutes |
| Voyager 1 & 2, New Horizons | Two-body motion from Horizons state vectors (2026) | ≤ 0.02 AU, 2020–2035 |
| James Webb | Fetched from Horizons (its L2 halo orbit can't be modelled offline) | exact; "—" when offline |
| Sunrise, sunset, day length | NOAA solar position with standard refraction | ≈ 1–2 min |

Historical snapshots (*Populate Past*) can't reconstruct James Webb, so it isn't stored.

## Install

### Requirements

Ubuntu 24.04 or newer (any desktop that has GTK4 and libadwaita ≥ 1.4):

```bash
sudo apt install python3-gi python3-cairo python3-sgp4 gir1.2-gtk-4.0 gir1.2-adw-1
```

These are already present on a standard Ubuntu 24.04 desktop.
`python3-pymongo` is only needed if you want history stored in MongoDB.

### Option 1: run from the source tree

```bash
git clone https://github.com/jamieharwood/MoonPhase-uBuntu.git
cd MoonPhase-uBuntu
./moonphase-ubuntu
```

### Option 2: per-user install (no sudo)

```bash
./install.sh            # installs to ~/.local and adds "MoonPhase" to the app grid
./install.sh --uninstall
```

### Option 3: Debian package

```bash
packaging/build-deb.sh                                  # → dist/moonphase-ubuntu_1.11.0_all.deb
sudo apt install ./dist/moonphase-ubuntu_1.11.0_all.deb
moonphase-ubuntu                                        # or launch "MoonPhase" from the app grid
```

Remove it with `sudo apt remove moonphase-ubuntu`.

## Configuration

Settings are saved in `~/.config/moonphase/config.json` and can be changed in **Preferences**.
The original app's environment variables still work and take priority:

| Variable | Default | Meaning |
|---|---|---|
| `LATITUDE` / `LONGITUDE` | `51.4769` / `0.0` (Greenwich) | Location for daylight and sunrise/sunset |
| `AWTRIXHOSTNAME` | `http://moonclock.local` | Awtrix device URL (the push itself is enabled in Preferences) |
| `SPRING_DATA_MONGODB_URI` | `mongodb://localhost:27017/moonphase` | MongoDB URI used when history storage is set to MongoDB |

### History storage

- **Local (SQLite)**, the default: `~/.local/share/moonphase/history.sqlite3`.
- **MongoDB**: writes to the `snapshots` collection using the original app's field names,
  so the web app and the desktop app can share one history database. Needs `python3-pymongo`.

As in the web app, history keeps one snapshot per UTC day: the first refresh after 00:00 UTC saves it (exactly 00:00 if Orbitly is open then). *Populate Past* adds one a day at 12:00 UTC, as the web app's Populate does.

### Admin key

*Populate Past* and *Reset History* are in the main menu's *Advanced* section, which opens only with the admin key. As on the web, only a salted PBKDF2 hash of the key is stored: in MongoDB's `admin_keys` collection when history is in MongoDB (the web app's record, so its key works here too), otherwise in `~/.config/moonphase/admin_key`. With no key anywhere, *Advanced* asks you to choose one; `ADMIN_API_KEY` also sets it at start-up. Unlocking lasts until *Lock* or until Orbitly closes.

## Development

```bash
python3 -m unittest discover -s tests     # calculation, parser and history tests (no GTK needed)
python3 -m moonphase                      # run from the repo
```

Layout:

```
moonphase/astro.py      deterministic calculations (ported from MoonPhaseModule/*.java)
moonphase/fetchers.py   NOAA Kp, JPL Horizons (JWST), TLE API, people-in-space feeds (stdlib urllib, cached)
moonphase/history.py    SQLite / MongoDB snapshot stores, CSV, backfill
moonphase/awtrix.py     optional Awtrix push
moonphase/themes.py     colour themes (libadwaita colour overrides)
moonphase/widgets.py    GTK widgets: moon view, phase strip, history chart
moonphase/moonart.py    animated moon drawing (pycairo port of the web dashboard's)
moonphase/flight.py     the rocket's outings: window loops, catch-tower trips and planet orbits, limited turn rate; spacecraft passes
moonphase/spaceart.py   the planets, the deep-space probes and the near-Earth spacecraft (ISS, Tiangong, Hubble, Starlink, Kuiper), drawn with cairo
moonphase/skyevents.py  the sky calendar: meteor shower peaks and eclipses (port of the Android app)
moonphase/skyshow.py    the Sky Calendar's events animated on their day: meteors, lunar and solar eclipses
moonphase/i18n.py       translations: language choice, Android-style placeholders, plurals, local numbers and dates
moonphase/strings_shared.json   strings shared with the web dashboard and Android app (from tools/sync_strings.py)
moonphase/strings_desktop.json  strings only the desktop app uses
moonphase/window.py     the libadwaita main window
moonphase/app.py        Adw.Application entry point
data/                   .desktop launcher, icon, AppStream metainfo
packaging/build-deb.sh  .deb builder
install.sh              per-user installer
```

### Differences from the web app

- No embedded web server, REST API, SSE, PWA, device pairing or MCP endpoint. It runs as a desktop app and reads the public getorbitly.app feeds.
- Requests to the TLE API are sent one at a time, because it rejects concurrent
  requests with HTTP 508.

## Licence

MIT. See [LICENSE](LICENSE).

The Barlow fonts in `store-src/`, used only to draw the store graphics, are under the
SIL Open Font License 1.1 ([store-src/FONT-LICENSE-OFL.txt](store-src/FONT-LICENSE-OFL.txt)).
