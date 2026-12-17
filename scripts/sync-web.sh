#!/bin/sh
# Copy the Orbitly web frontend into web/static and strip tracking.
# Pass a checkout with ORBITLY_WEB_SRC, or a git URL with ORBITLY_WEB_REPO.
# The default URL is the public MoonPhase repository's master branch.
set -eu
ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
SRC=${ORBITLY_WEB_SRC:-}
CLEANUP=
if [ -z "$SRC" ]; then
  REPO=${ORBITLY_WEB_REPO:-https://github.com/jamieharwood/MoonPhase.git}  # pragma: allowlist secret
  SRC=$(mktemp -d)
  CLEANUP=$SRC
  git clone --depth 1 --branch master "$REPO" "$SRC"
fi
STATIC="$SRC/src/main/resources/static"
if [ ! -f "$STATIC/index.html" ]; then
  echo "No frontend at $STATIC" >&2
  exit 1
fi
rm -rf "$ROOT/web/static"
mkdir -p "$ROOT/web/static"
cp -a "$STATIC/." "$ROOT/web/static/"
if git -C "$SRC" rev-parse HEAD >/dev/null 2>&1; then
  git -C "$SRC" rev-parse HEAD > "$ROOT/web/SOURCE"
else
  echo unknown > "$ROOT/web/SOURCE"
fi
# patch_web.py also copies web/desktop.css back in. That file is the desktop
# form-control override and is not part of the website checkout.
python3 "$ROOT/scripts/patch_web.py" "$ROOT/web/static"
if [ -n "$CLEANUP" ]; then
  rm -rf "$CLEANUP"
fi
echo "Bundled $(cat "$ROOT/web/SOURCE") into web/static"
