"""Checks for the Snap metadata. snapcraft itself is not required to run them."""

from __future__ import annotations

from pathlib import Path

SUMMARY_LIMIT = 79
NOTIFY_LINE = (
    "Desktop notifications for geomagnetic storms, full moons, "
    "meteor shower peaks and bright satellite passes"
)
REQUIRED_PLUGS = ("network", "desktop", "desktop-legacy", "wayland", "x11", "opengl", "gsettings")
REQUIRED_PACKAGES = ("gir1.2-webkit-6.0", "libwebkitgtk-6.0-4", "gir1.2-gtk-4.0", "gir1.2-adw-1")


def validate_snapcraft(text: str) -> list[str]:
    """Problems in a snapcraft.yaml. An empty list means it matches the store rules."""
    import yaml

    errors: list[str] = []
    try:
        data = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        return [f"snapcraft.yaml is not valid YAML: {exc}"]
    if not isinstance(data, dict):
        return ["snapcraft.yaml did not parse as a mapping"]

    if data.get("name") != "orbitly":
        errors.append("name must be orbitly")
    if str(data.get("version")) != "1.11.1":
        errors.append("version must be 1.11.1")
    if data.get("website") != "https://getorbitly.app":
        errors.append("website must be https://getorbitly.app")
    for key in ("source-code", "issues", "contact"):
        if not data.get(key):
            errors.append(f"{key} is missing")
    donations = data.get("donation") or []
    if len(donations) < 2:
        errors.append("donation needs the Ko-fi and GitHub Sponsors links")

    summary = str(data.get("summary") or "")
    if len(summary) > SUMMARY_LIMIT:
        errors.append(f"summary is {len(summary)} characters; the limit is {SUMMARY_LIMIT}")
    if ":" in summary and not _summary_is_quoted(text):
        errors.append("a summary that contains a colon must be quoted")
    lowered_summary = summary.lower()
    if "almost live" not in lowered_summary:
        errors.append("summary must say almost live")

    description = str(data.get("description") or "")
    errors.extend(_copy_errors(description, "description"))
    plugs = _plug_names(data)
    for plug in REQUIRED_PLUGS:
        if plug not in plugs:
            errors.append(f"missing plug {plug}")
    packages = _stage_packages(data)
    for package in REQUIRED_PACKAGES:
        if package not in packages:
            errors.append(f"missing stage package {package}")
    environment = ((data.get("apps") or {}).get("orbitly") or {}).get("environment") or {}
    if "WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS" not in environment:
        errors.append("the snap must disable WebKit's inner sandbox; the snap is already confined")
    return errors


def validate_listing(text: str, snap_description: str) -> list[str]:
    """The store listing's description must be the snap description."""
    errors = _copy_errors(_listing_description(text), "listing")
    listing = _listing_description(text).strip()
    if listing != snap_description.strip():
        errors.append("store/snap/listing.md description does not match snap/snapcraft.yaml")
    summary = _listing_summary(text)
    if len(summary) > SUMMARY_LIMIT:
        errors.append(f"listing summary is {len(summary)} characters")
    if ":" in summary and f"```\n{summary}\n```" not in text:
        errors.append("listing summary must be shown in full, including its colon")
    return errors


def _copy_errors(description: str, where: str) -> list[str]:
    errors = []
    lowered = description.lower()
    if "almost live" not in lowered:
        errors.append(f"{where} must say almost live")
    if "real-time" in lowered or "realtime" in lowered or "live data" in lowered:
        errors.append(f"{where} must not say real-time or live data")
    if "sunrise" in lowered or "sunset" in lowered:
        errors.append(f"{where} must not claim sunrise or sunset")
    if "android" in lowered:
        errors.append(f"{where} must not say Android is available")
    if "no tracking" not in lowered:
        errors.append(f"{where} must say no tracking")
    if NOTIFY_LINE not in description:
        errors.append(f"{where} notifications line must list the four kinds and nothing else")
    if "no account" not in lowered or "no adverts" not in lowered:
        errors.append(f"{where} must say there is no account and no adverts")
    if "https://getorbitly.app" not in description:
        errors.append(f"{where} must link to https://getorbitly.app")
    return errors


def _summary_is_quoted(text: str) -> bool:
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("summary:"):
            value = stripped.split(":", 1)[1].strip()
            return len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'"
    return False


def _plug_names(data: dict) -> set[str]:
    plugs = ((data.get("apps") or {}).get("orbitly") or {}).get("plugs") or []
    names = set()
    for plug in plugs:
        if isinstance(plug, str):
            names.add(plug.split()[0])
        elif isinstance(plug, dict):
            names.update(plug)
    return names


def _stage_packages(data: dict) -> set[str]:
    found = set()
    for part in (data.get("parts") or {}).values():
        for package in (part or {}).get("stage-packages") or []:
            found.add(str(package))
    return found


def _listing_description(text: str) -> str:
    marker = "### Description\n\n```\n"
    start = text.find(marker)
    if start < 0:
        return ""
    body = text[start + len(marker):]
    end = body.find("\n```")
    return body[:end] if end >= 0 else ""


def _listing_summary(text: str) -> str:
    marker = "### Summary"
    start = text.find(marker)
    if start < 0:
        return ""
    fence = text.find("```", start)
    if fence < 0:
        return ""
    body = text[fence + 3:]
    if body.startswith("\n"):
        body = body[1:]
    end = body.find("```")
    return body[:end].strip() if end >= 0 else ""


def repo_snapcraft() -> str:
    return Path(__file__).resolve().parents[1].joinpath("snap", "snapcraft.yaml").read_text(encoding="utf-8")


def repo_listing() -> str:
    return Path(__file__).resolve().parents[1].joinpath("store", "snap", "listing.md").read_text(encoding="utf-8")
