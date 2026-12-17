"""How the Near Earth picture spreads altitudes so low Earth orbit stays readable.

The anchors are the web dashboard's (``visualRadius`` in ``near-earth-math.js``). A higher
true altitude is always drawn farther out. The readout stays in kilometres.
"""

from __future__ import annotations

# (altitude km, visual radius where Earth is 1)
ANCHORS = (
    (200, 1.18),
    (390, 1.40),
    (420, 1.56),
    (535, 1.78),
    (550, 1.96),
    (610, 2.12),
    (630, 2.24),
    (900, 2.55),
)

# Typical shell altitudes the web picture uses when it has no per-satellite elements.
STARLINK_KM = 550.0
KUIPER_KM = 620.0


def visual_radius(alt_km: float) -> float:
    alt = 400.0 if alt_km is None else float(alt_km)
    if alt <= ANCHORS[0][0]:
        return ANCHORS[0][1]
    last = ANCHORS[-1]
    if alt >= last[0]:
        return last[1]
    for i in range(1, len(ANCHORS)):
        lo_km, lo_r = ANCHORS[i - 1]
        hi_km, hi_r = ANCHORS[i]
        if alt <= hi_km:
            t = (alt - lo_km) / (hi_km - lo_km)
            return lo_r + (hi_r - lo_r) * t
    return last[1]
