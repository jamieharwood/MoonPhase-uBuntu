# Orbitly for Ubuntu

A GTK4 and libadwaita window that shows the [Orbitly](https://getorbitly.app) website with WebKitGTK.
The pages, drawings and client-side calculations (the Moon, tides, the orrery, tonight's altitudes,
and the SGP4 satellite tracks) are the website's own files, bundled in `web/static`.
Almost live public feeds are read from getorbitly.app. The app is free, ad-free and account-free,
and it does not send analytics.

`scripts/sync-web.sh` copies a newer frontend in. Point `ORBITLY_WEB_SRC` at a checkout of the
web repository, or `ORBITLY_WEB_REPO` at its git URL.

## Desktop

The title bar works like the 1.10 window's header: refresh (F5 or Ctrl+R reloads the page) on the
left, then Compact, Tour, the time of the latest snapshot and the main menu (F10) on the right, in
the chosen theme's header colours, or red in night mode. `web/desktop.css` folds the page's own
header away; its buttons stay in the page for the title bar to press.

F11 opens the television page full screen, and F11 again returns to the dashboard.
Confirming **Exit** on "Exit Orbitly?" closes Orbitly. Ko-fi, GitHub Sponsors, feedback and
other outside links open in the desktop browser.

Desktop notifications cover geomagnetic storms, full moons, meteor shower peaks and bright
satellite passes, and nothing else. WebKit storage (the saved place, settings and history)
is kept under `$SNAP_USER_DATA` in a snap, and under `$XDG_DATA_HOME/orbitly` otherwise.

The window background is `#030a1a`, the same colour as the page.

## Run from source

```bash
sudo apt install python3-gi gir1.2-gtk-4.0 gir1.2-adw-1 gir1.2-webkit-6.0 libwebkitgtk-6.0-4
./moonphase-ubuntu
```

`packaging/build-deb.sh` builds `dist/moonphase-ubuntu_1.11.3_all.deb`.
The snap is `snap/snapcraft.yaml` (core24). Build it on Ubuntu 24.04 with snapcraft so
`libwebkitgtk-6.0-4` matches the gnome extension. WebKit's own sandbox is turned off
inside the snap because the snap is already strictly confined.

```bash
python3 -m unittest discover -s tests
```
