"""Copies the shared translations from the web dashboard's i18n.js into the app.

Most of Orbitly's text is shared with the web dashboard and the Android app, whose
translations live in the MoonPhase repository's src/main/resources/static/i18n.js. This
extracts its STRINGS table into moonphase/strings_shared.json; strings only the desktop
app uses are in moonphase/strings_desktop.json and are edited by hand.

    python3 tools/sync_strings.py ../MoonPhase/src/main/resources/static/i18n.js
"""
import json
import os
import sys

OUT = os.path.join(os.path.dirname(__file__), "..", "moonphase", "strings_shared.json")


def extract(src: str) -> dict:
    """The object literal assigned to ``var STRINGS`` (it is plain JSON)."""
    start = src.index("var STRINGS = ") + len("var STRINGS = ")
    depth, i = 0, start
    while True:
        c = src[i]
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return json.loads(src[start:i + 1])
        elif c == '"':
            i += 1
            while src[i] != '"':
                i += 2 if src[i] == "\\" else 1
        i += 1


def main(path: str):
    with open(path, encoding="utf-8") as fh:
        data = extract(fh.read())
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1, sort_keys=True)
        fh.write("\n")
    print(f"{OUT}: {', '.join(f'{k} {len(v)}' for k, v in sorted(data.items()))}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "../MoonPhase/src/main/resources/static/i18n.js")
