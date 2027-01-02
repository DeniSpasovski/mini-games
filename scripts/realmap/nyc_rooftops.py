"""What stands on the flat roofs of Kew Gardens' apartment blocks - stair and lift houses, chimneys, water tanks - found in
New York's airborne laser scan (USGS 3DEP, public domain): the city's 3-D model leaves most of it out.

    python scripts/realmap/nyc_buildings.py rooftops scripts/realmap/jackie.json

Reads landmarks/kew-shapes.json (walls and roofs) and which of them are blocks near the road from kew-styles.ts, writes
landmarks/rooftops.json for landmarks/kew-blocks.ts: per BIN a list of [x, z, along, across, angle (rad), roof, rise],
the survey's roof height under it over the building's own ground and how far it stands over that (m). `along` and
`across` follow the walls.
"""

import json
import os
import re

import numpy as np
from scipy.ndimage import label
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.geometry import Polygon

from nyc_roofs import houses, scan_points

CELL = 0.5
# Higher than this over the roof: not a parapet or a person (m).
RISE = 1.4
# Smaller is a pipe, larger a storey the survey has not got (square metres).
AREA = (3, 160)
# Lower roofs are shop rows and podiums nobody sees from the road (m).
LOWEST = 10


def rooftops(m):
    shapes = json.load(open(os.path.join(m.folder, 'landmarks/kew-shapes.json')))
    text = open(os.path.join(m.folder, 'landmarks/kew-styles.ts')).read()
    # (pitched roofs, far buildings and the glass tower's stepped crown are left as they are)
    block = {}
    for g in re.finditer(r'\n  (\d{7}): \{(.*?)\n?\s?\s?\},\n', text, re.S):
        if re.search(r"PREWAR|WALKUP|TOWER|type: 'block'", g[2]) and not re.search(r'hip:|far: true|FAR_|RIBBON', g[2]):
            lift = re.search(r'lift: (-?[\d.]+)', g[2])
            block[int(g[1])] = float(lift[1]) if lift else 0
    points = scan_points(m, houses(m))
    out = {}
    for s in shapes:
        if s['bin'] not in block:
            continue
        foot = Polygon(np.array(s['foot']).reshape(-1, 3)[:, :2]).buffer(0)
        x0, z0, x1, z1 = foot.bounds
        q = points[(points[:, 0] > x0) & (points[:, 0] < x1) & (points[:, 1] > z0) & (points[:, 1] < z1)]
        if len(q) < 50:
            continue
        near = cKDTree(q[:, :2])
        gx, gz = np.meshgrid(np.arange(x0 + CELL / 2, x1, CELL), np.arange(z0 + CELL / 2, z1, CELL))
        on = contains_xy(foot.buffer(-0.4), gx, gz)
        survey = np.full(gx.shape, -np.inf)
        for r in s['roofs']:
            r = np.array(r).reshape(-1, 3)
            inside = contains_xy(Polygon(r[:, :2]).buffer(0.3), gx, gz)
            survey[inside] = np.maximum(survey[inside], r[:, 2].mean())
        high = np.full(gx.shape, np.nan)
        for j, i in zip(*np.nonzero(on)):
            hit = near.query_ball_point([gx[j, i], gz[j, i]], 0.5)
            if hit:
                high[j, i] = np.median(q[hit, 2]) - s['ground']
        # The roof itself, as the scan has it (the survey's may be a little off).
        flat = np.isfinite(survey) & np.isfinite(high) & (np.abs(high - survey) < 1.2)
        off = float(np.median((high - survey)[flat])) if flat.any() else 0
        up = np.nan_to_num(high - survey - off, nan=0) > RISE
        marks, n = label(up)
        found = []
        for k in range(1, n + 1):
            on_k = marks == k
            area = on_k.sum() * CELL**2
            if not AREA[0] <= area <= AREA[1]:
                continue
            h = high[on_k]
            top = float(np.percentile(h, 70))
            level = float(np.mean(np.abs(h - top) < 0.45))
            a = s['rect'][4]
            c, sn = np.cos(a), np.sin(a)
            u, v = gx[on_k] * c + gz[on_k] * sn, -gx[on_k] * sn + gz[on_k] * c
            (u0, u1), (v0, v1) = np.percentile(u, (3, 97)), np.percentile(v, (3, 97))
            w, d = u1 - u0 + CELL, v1 - v0 + CELL
            full = area / (w * d)
            base = float(np.median(survey[on_k]))
            found.append((area, full, level, w, d, base, top - off, (u0 + u1) / 2 * c - (v0 + v1) / 2 * sn, (u0 + u1) / 2 * sn + (v0 + v1) / 2 * c, a))
        print(s['bin'], s['address'], f'roof off {off:+.1f}', len(found))
        keep = []
        for area, full, level, w, d, base, top, x, z, a in sorted(found, reverse=True):
            good = level > 0.5 and full > 0.5 and base > LOWEST
            print(f'    {"*" if good else " "} {w:.1f} x {d:.1f} full {full:.2f} level {level:.2f} {base:.1f} -> {top:.1f} (+{top - base:.1f})')
            if good:
                keep.append([round(float(t), 2) for t in (x, z, w, d, a, base, top - base)])
        if keep:
            out[s['bin']] = keep
    path = os.path.join(m.folder, 'landmarks/rooftops.json')
    with open(path, 'w') as fh:
        fh.write('{\n' + ',\n'.join(f'"{b}": {json.dumps(v)}' for b, v in out.items()) + '\n}\n')
    print(f'  {sum(map(len, out.values()))} on {len(out)} buildings -> {path}')
