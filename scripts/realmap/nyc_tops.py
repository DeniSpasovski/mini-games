"""How high every building near the road really stands, metre by metre: what `scripts/rally/map.mjs outline` holds the
game's houses against. From New York's airborne laser scan (USGS 3DEP, public domain). Run through nyc_buildings.py:

    python scripts/realmap/nyc_buildings.py tops scripts/realmap/jackie.json

Writes sources/maps/<id>/nyc-buildings/tops.json (git-ignored, a check only, nothing of it ships): per building a grid of
roof heights in world y (cm), null where the laser met no roof (under a tree).
"""

import json
import os

import numpy as np
from scipy.spatial import cKDTree
from shapely import contains_xy

from nyc_roofs import houses, polygon, scan_points

CELL = 0.5
# Laser points this far round a cell's middle give its height (m).
REACH = 0.6
# The scan outside the surveyed outline that still counts as the building (eaves, m).
ROUND = 0.3
# Lower than this over the ground it is a car, a hedge, a fence (m).
LOW = 1.8
# The year of the scan.
SCANNED = 2014


def tops(m):
    buildings = houses(m)
    points = scan_points(m, buildings)
    datum = m.cfg['survey']['datum']
    kd = cKDTree(points[:, :2])
    lots = json.load(open(os.path.join(m.folder, 'lots.json')))
    i, y = lots['fields'].index('id'), lots['fields'].index('year')
    year = {r[i]: r[y] for r in lots['rows']}
    out = {}
    for b in buildings:
        foot = polygon(b['ring']).buffer(ROUND, join_style='mitre')
        (x0, z0, x1, z1) = foot.bounds
        q = points[kd.query_ball_point([(x0 + x1) / 2, (z0 + z1) / 2], np.hypot(x1 - x0, z1 - z0) / 2 + 3)]
        ground = q[q[:, 3] == 2, 2]
        if len(ground) < 5:
            continue
        base = float(np.percentile(ground, 30))
        q = q[(q[:, 3] != 2) & (q[:, 2] > base + LOW)]
        if len(q) < 20:
            continue
        xs, zs = np.arange(x0 + CELL / 2, x1, CELL), np.arange(z0 + CELL / 2, z1, CELL)
        gx, gz = np.meshgrid(xs, zs)
        on = contains_xy(foot, gx, gz)
        near = cKDTree(q[:, :2])
        rows = []
        for j in range(len(zs)):
            row = []
            for i in range(len(xs)):
                hit = near.query_ball_point([xs[i], zs[j]], REACH) if on[j, i] else []
                # (the middle of the heights: a few leaves over a roof do not lift it)
                row.append(int(round((float(np.median(q[hit, 2])) - datum) * 100)) if len(hit) >= 2 else None)
            rows.append(row)
        out[str(b['id'])] = {
            'x': round(float(x0), 2),
            'z': round(float(z0), 2),
            # (built since: the scan shows what stood there before)
            **({'newer': year[b['id']]} if (year.get(b['id']) or 0) >= SCANNED else {}),
            'ground': int(round((base - datum) * 100)),
            # Share of its cells the laser saw.
            'seen': round(float(np.mean([v is not None for r, o in zip(rows, on) for v, k in zip(r, o) if k])), 2),
            'rows': rows,
        }
    path = os.path.join(m.sources, 'tops.json')
    with open(path, 'w') as fh:
        json.dump({'cell': CELL, 'buildings': out}, fh, separators=(',', ':'))
    print(f'  {len(out)} of {len(buildings)} buildings, {os.path.getsize(path) / 1e6:.1f} MB -> {path}')
