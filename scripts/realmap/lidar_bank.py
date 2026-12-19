"""
Lidar bank: the parkway's surveyed cross slope (superelevation in the bends, crossfall on the straights) from the survey
lidar's ground (survey.lidar, network_survey.py), both carriageways.

    python scripts/realmap/lidar_bank.py scripts/realmap/jackie.json

Reads the bake config's "lidarBank" block:

    "lidarBank": { "step": 5, "half": 3.0, "shift": 2.0, "names": ["Jackie Robinson Parkway"],
                   "out": "src/games/rally/maps/jackie/falls.json", "source": "<credit line, default the NYC lidar>" }

Along the stage line and along every one-way motorway edge with one of `names` (the other carriageway), every `step` m:
a plane fitted to the lidar's 1 m ground cells (median ground return, the cached grids of `lidar_cache`) within
BANK_ALONG m along and `half` m across the carriageway's middle. The middle is searched within `shift` m of the line
(the OSM lines wander off the lanes) for the best fit. The fit is refitted without cells more than BANK_OUTLIER m off
(a car, a kerb, the barrier's foot) and kept with at least BANK_MIN_CELLS cells and an rms under BANK_RMS m. No fit under
a deck or in a tunnel (no ground there). The slopes along each line are cleaned of single outliers (a running median
over BANK_MEDIAN samples), smoothed over BANK_SMOOTH m and clamped to +-BANK_MAX.

Output: { "source": ..., "step": m, "falls": [x, z, dx, dz, fall, ...], "heights": [h, ...] } - a point on the carriageway's
middle, its direction of travel (unit, 3 decimals) and the cross slope there (m per m, + = the left side higher, 4
decimals): the network (`NetworkDef.falls`, network.ts `crossSlopes`) gives the one-way ways beside a point that slope.
`heights` holds per point the fitted plane's height on the carriageway's middle (m, the lidar's datum; single outliers
cleaned like the slopes, not smoothed): only the difference between two carriageways counts (`NetworkDef.fallHeights`,
network.ts `coupleTo`: the other carriageway's height over the stage road's).
"""

import json
import math
import os
import sys
from itertools import pairwise

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake import ROOT, Proj  # noqa: E402
from network_survey import lidar_cache, lidar_regions  # noqa: E402

BANK_ALONG = 2.5  # m along the line each side of a station
BANK_OUTLIER = 0.1  # m off the first plane: dropped
BANK_MIN_CELLS = 12
BANK_RMS = 0.08  # m
BANK_MEDIAN = 5  # samples
BANK_SMOOTH = 30.0  # m
BANK_MAX = 0.1
SOURCE = 'Road cross slope: USGS 3DEP lidar, NY New York City (public domain); scripts/realmap/lidar_bank.py'


def resample(p, step):
    """Polyline p [n, 2] -> (points every `step` m, unit directions)."""
    p = np.asarray(p, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    if s[-1] < step:
        return np.zeros((0, 2)), np.zeros((0, 2))
    t = np.arange(step / 2, s[-1], step)
    q = np.stack([np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])], 1)
    a = np.stack([np.interp(t - 2.5, s, p[:, 0]), np.interp(t - 2.5, s, p[:, 1])], 1)
    b = np.stack([np.interp(t + 2.5, s, p[:, 0]), np.interp(t + 2.5, s, p[:, 1])], 1)
    d = b - a
    d /= np.maximum(1e-9, np.linalg.norm(d, axis=1))[:, None]
    return q, d


class Ground:
    """The lidar's 1 m ground cells of every region: cells within a box."""

    def __init__(self, lc, proj, stage_cps):
        self.grids = []
        for box in lidar_regions(lc, stage_cps):
            g = np.load(lidar_cache(lc, ROOT, proj, box))['grid']
            self.grids.append((box[0], box[2], g))

    def cells(self, x0, x1, z0, z1):
        out = []
        for gx, gz, g in self.grids:
            rows, cols = g.shape
            i0, i1 = max(0, math.floor(x0 - gx)), min(cols - 1, math.ceil(x1 - gx))
            j0, j1 = max(0, math.floor(z0 - gz)), min(rows - 1, math.ceil(z1 - gz))
            if i0 > i1 or j0 > j1:
                continue
            jj, ii = np.mgrid[j0 : j1 + 1, i0 : i1 + 1]
            h = g[j0 : j1 + 1, i0 : i1 + 1]
            m = ~np.isnan(h)
            out.append(np.stack([gx + ii[m], gz + jj[m], h[m]], 1))
        if not out:
            return np.zeros((0, 3))
        c = np.unique(np.concatenate(out), axis=0)  # (regions overlap)
        return c


def fit(ground, p, d, half, shift):
    """-> (cross slope (+ = left higher), height on the carriageway's middle) at point p, direction d, or NaNs."""
    reach = half + shift + BANK_ALONG + 1
    c = ground.cells(p[0] - reach, p[0] + reach, p[1] - reach, p[1] + reach)
    if len(c) < BANK_MIN_CELLS:
        return math.nan, math.nan
    dx, dz = c[:, 0] - p[0], c[:, 1] - p[1]
    al = dx * d[0] + dz * d[1]
    lat = dx * d[1] - dz * d[0]  # + = left of travel (x east, z south)
    near = np.abs(al) <= BANK_ALONG
    best = None
    for off in np.arange(-shift, shift + 1e-6, 0.5):
        m = near & (np.abs(lat - off) <= half)
        if m.sum() < BANK_MIN_CELLS:
            continue
        A = np.stack([np.ones(m.sum()), lat[m], al[m]], 1)
        y = c[m, 2]
        co = np.linalg.lstsq(A, y, rcond=None)[0]
        keep = np.abs(A @ co - y) <= BANK_OUTLIER
        if keep.sum() < BANK_MIN_CELLS:
            continue
        co = np.linalg.lstsq(A[keep], y[keep], rcond=None)[0]
        rms = float(np.sqrt(np.mean((A[keep] @ co - y[keep]) ** 2)))
        if best is None or rms < best[0]:
            best = (rms, co[1], co[0] + co[1] * off)
    if best is None or best[0] > BANK_RMS:
        return math.nan, math.nan
    return float(best[1]), float(best[2])


def despike(f):
    """Running median over BANK_MEDIAN samples (single outliers); NaN where the window holds too few fits."""
    n = len(f)
    h = BANK_MEDIAN // 2
    med = np.full(n, np.nan)
    for i in range(n):
        w = f[max(0, i - h) : i + h + 1]
        w = w[~np.isnan(w)]
        if len(w) > h and not np.isnan(f[i]):
            med[i] = np.median(w)
    return med


def clean(f, step):
    """Running median (single outliers), mean over BANK_SMOOTH m, clamp; NaN where the window holds too few fits."""
    n = len(f)
    out = np.full(n, np.nan)
    h = BANK_MEDIAN // 2
    med = np.full(n, np.nan)
    for i in range(n):
        w = f[max(0, i - h) : i + h + 1]
        w = w[~np.isnan(w)]
        if len(w) > h:
            med[i] = np.median(w)
    r = max(1, round(BANK_SMOOTH / step / 2))
    for i in range(n):
        w = med[max(0, i - r) : i + r + 1]
        v = w[~np.isnan(w)]
        if not np.isnan(med[i]) and len(v) > r:
            out[i] = np.clip(np.mean(v), -BANK_MAX, BANK_MAX)
    return out


def main(cfg_path):
    cfg = json.load(open(cfg_path))
    bc = cfg['lidarBank']
    lc = cfg['survey']['lidar']
    proj = Proj(*cfg['origin'])
    network = json.load(open(os.path.join(ROOT, cfg['folder'], 'network.json')))
    step, half, shift = bc.get('step', 5), bc.get('half', 3.0), bc.get('shift', 2.0)
    ground = Ground(lc, proj, network['stage']['cps'])
    lines = [np.asarray(network['stage']['cps'], float)[:, :2]]
    names = set(bc.get('names', []))
    for e in network['edges']:
        if e['kind'] == 'motorway' and e.get('name') in names:
            lines.append(np.asarray(e['pts'], float).reshape(-1, 2))
    falls = []
    heights = []
    have = total = 0
    for line in lines:
        q, d = resample(line, step)
        fh = np.array([fit(ground, p, dd, half, shift) for p, dd in zip(q, d)]).reshape(-1, 2)
        f = clean(fh[:, 0], step)
        hs = despike(fh[:, 1])
        for p, dd, v, h in zip(q, d, f, hs):
            total += 1
            if np.isnan(v):
                continue
            have += 1
            falls += [round(p[0], 1), round(p[1], 1), round(dd[0], 3), round(dd[1], 3), round(float(v), 4)]
            heights.append(None if np.isnan(h) else round(float(h), 2))
    out = os.path.join(ROOT, bc['out'])
    with open(out, 'w') as fh:
        json.dump({'source': bc.get('source', SOURCE), 'step': step, 'falls': falls, 'heights': heights}, fh, separators=(',', ':'))
        fh.write('\n')
    print(f'lidar bank: {len(lines)} lines, {have} of {total} stations fitted -> {os.path.relpath(out, ROOT)}')


if __name__ == '__main__':
    main(sys.argv[1])
