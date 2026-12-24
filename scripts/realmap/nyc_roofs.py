"""The real roof of every house near the road, fitted to New York's airborne laser scan (USGS 3DEP, public domain):
the city's records do not give a roof's shape and its 3-D model has flat blocks here. Run through nyc_buildings.py, after `lots`:

    python scripts/realmap/nyc_buildings.py roofs scripts/realmap/jackie.json [id ...]

Reads lots.json and the public point cloud (`survey.lidar.ept`; tiles cached under sources/maps/<id>/nyc-buildings/),
writes <folder>/roofs.json: the houses with a flat roof, and for the pitched ones their walls and roof planes (gable
with hips, `village_roofs.best_roof`) in decimetres like shapes3d.json. Ids on the command line only print their fits.
"""

import io
import json
import math
import os
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from multiprocessing import Pool

import numpy as np
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.geometry import Point, Polygon

from nyc_buildings import get
from village_roofs import best_roof, envelope, surfaces

# Buildings drawn as houses (period-building.ts PERIOD_DRAWN, m from the stage).
WITHIN = 160
CELL = 0.5
# Roof overhang past the walls (m).
EAVE = 0.25
R = 6378137.0


def houses(m):
    lots = json.load(open(os.path.join(m.folder, 'lots.json')))
    f = lots['fields']
    near = {r[f.index('id')] for r in lots['rows'] if r[f.index('dist')] < WITHIN}
    return [b for b in m.buildings if b['id'] in near]


def scan_points(m, buildings):
    """Last returns of the cloud within 3 m of a building: [n, 4] world x, z, height, class."""
    import laspy

    cache = os.path.join(m.sources, 'roof-points.npy')
    if os.path.exists(cache):
        return np.load(cache)
    url = m.cfg['survey']['lidar']['ept']

    def merc(x, z):
        lat, lon = m.proj.inv(x, z)
        return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))

    boxes = []
    for b in buildings:
        c = np.array([merc(x, z) for x, z in b['ring']])
        boxes.append((*(c.min(0) - 4), *(c.max(0) + 4)))
    boxes = np.array(boxes)

    def read(path):
        return open(get(url + path, os.path.join(m.sources, 'lidar', path)), 'rb').read()

    bounds = json.loads(read('ept.json'))['bounds']

    def hit(key):
        d, x, y, _ = map(int, key.split('-'))
        s = (bounds[3] - bounds[0]) / 2**d
        x0, y0 = bounds[0] + x * s, bounds[1] + y * s
        return bool(np.any((boxes[:, 0] <= x0 + s) & (boxes[:, 2] >= x0) & (boxes[:, 1] <= y0 + s) & (boxes[:, 3] >= y0)))

    nodes = []

    def walk(key):
        for k, n in json.loads(read(f'ept-hierarchy/{key}.json')).items():
            if not hit(k):
                continue
            if n == -1:
                if k != key:
                    walk(k)
            elif n > 0:
                nodes.append(k)

    walk('0-0-0-0')
    print(f'  {len(nodes)} lidar tiles')

    # A raster of the cells near a building, in world metres.
    every = np.vstack([b['ring'] for b in buildings])
    lo = every.min(0) - 5
    size = np.ceil((every.max(0) + 5 - lo) / CELL).astype(int)
    near = np.zeros(size, bool)
    for b in buildings:
        i0, j0 = ((b['ring'].min(0) - 3 - lo) / CELL).astype(int)
        i1, j1 = ((b['ring'].max(0) + 3 - lo) / CELL).astype(int)
        near[i0 : i1 + 1, j0 : j1 + 1] = True

    def load(k):
        las = laspy.read(io.BytesIO(read(f'ept-data/{k}.laz')))
        lon = np.degrees(np.asarray(las.x) / R)
        lat = np.degrees(2 * np.arctan(np.exp(np.asarray(las.y) / R)) - math.pi / 2)
        x, z = m.proj.fwd(lat, lon)
        i, j = ((x - lo[0]) / CELL).astype(int), ((z - lo[1]) / CELL).astype(int)
        ok = (i >= 0) & (j >= 0) & (i < size[0]) & (j < size[1])
        ok[ok] = near[i[ok], j[ok]]
        ok &= np.asarray(las.return_number) == np.asarray(las.number_of_returns)
        ok &= ~np.isin(np.asarray(las.classification), (7, 18))
        return np.stack([x[ok], z[ok], np.asarray(las.z)[ok], np.asarray(las.classification)[ok].astype(float)], 1)

    with ThreadPoolExecutor(12) as ex:
        points = np.concatenate(list(ex.map(load, nodes)))
    np.save(cache, points)
    return points


def slopes(q):
    """-> (share of the points on a locally flat patch, share of those patches that slope): a stepped flat roof has
    level patches at several heights, a pitched one has tilted ones."""
    _, nn = cKDTree(q).query(q, 10)
    around = q[nn] - q[nn].mean(1, keepdims=True)
    spread, axes = np.linalg.eigh(np.einsum('nki,nkj->nij', around, around) / 10)
    planar = spread[:, 0] < 0.008
    up = np.abs(axes[planar, 2, 0])
    return float(planar.mean()), float(np.mean((up < 0.975) & (up > 0.4))) if planar.any() else 0.0


def fit(job):
    """One house's best roof: (id, numbers, geometry); `numbers` alone decide what it is (`verdict`)."""
    bid, centre, ring, near = job
    foot = Polygon(ring)
    if not foot.is_valid:
        foot = foot.buffer(0)
    if foot.geom_type != 'Polygon' or foot.area < 20:
        return bid, {'why': 'small'}, None
    ground = near[near[:, 3] == 2, 2]
    if len(ground) < 5:
        return bid, {'why': 'no ground'}, None
    base = float(np.percentile(ground, 30))
    # The game stands a house on the lowest ground under it: heights count from there.
    around_it = near[(near[:, 3] == 2) & contains_xy(foot.buffer(2.5), near[:, 0], near[:, 1]), 2]
    low = float(np.percentile(around_it if len(around_it) >= 5 else ground, 5))
    inner = foot.buffer(-0.3)
    keep = contains_xy(inner, near[:, 0], near[:, 1]) & (near[:, 3] != 2) & (near[:, 2] > base + 2.2)
    xz, y = near[keep, :2], near[keep, 2] - low
    if len(y) < max(30, inner.area * 1.5):
        return bid, {'why': f'{len(y)} points'}, None
    # Share of the points at one height.
    level = float(np.mean(np.abs(y - np.median(y)) < 0.2))
    planar, tilted = slopes(near[keep, :3])
    stats = {'level': level, 'planar': planar, 'tilted': tilted}
    if verdict(stats) == 'flat':
        return bid, stats, None
    roofline = foot.buffer(EAVE, join_style='mitre')
    f, x, hips, roof, dormers = best_roof(roofline, xz, y)
    u, v = f.uv(xz).T
    on = float(np.mean(np.abs(y - envelope(f, roof, dormers, u, v)) < 0.2))
    around = Polygon([f.uv(np.array(p)) for p in foot.exterior.coords[:-1]])
    edge = np.array([around.exterior.interpolate(t, normalized=True).coords[0] for t in np.linspace(0, 1, 80)])
    heights = roof.at(edge[:, 0], edge[:, 1])
    gu, gv = np.meshgrid(np.arange(f.u0, f.u1, 0.4), np.arange(f.v0, f.v1, 0.4))
    within = contains_xy(around, gu, gv)
    gu, gv = gu[within], gv[within]
    planes = np.array([c + p * gu + q * gv for c, p, q in roof.planes])
    # Mean slope of the roof over the footprint.
    slope = float(np.mean(np.array([math.hypot(p, q) for _, p, q in roof.planes])[planes.argmin(0)]))
    eave, top = float(heights.min()), float(max(heights.max(), planes.min(0).max()))
    stats |= {'on': on, 'slope': slope, 'eave': eave, 'top': top, 'hips': len(hips)}
    if verdict(stats) != 'pitched':
        return bid, stats, None
    walls, _, roofs, _ = surfaces(f, roof, [], 0.0, around, None)

    def local(p):
        return [int(round(v * 10)) for x_, z_, h in p for v in (x_ - centre[0], z_ - centre[1], h)]

    # Every wall wound to face out of the house (the game takes a face's side from its winding).
    out_walls = []
    for w in walls:
        p = np.array([[q[0], q[2], q[1]] for q in w])  # x, up, z
        nx = sum((a[1] - b[1]) * (a[2] + b[2]) for a, b in zip(p, np.roll(p, -1, 0)))
        nz = sum((a[0] - b[0]) * (a[1] + b[1]) for a, b in zip(p, np.roll(p, -1, 0)))
        mid = p[:, [0, 2]].mean(0)
        step = np.array([nx, nz]) / (math.hypot(nx, nz) or 1) * 0.1
        out_walls.append(local(w[::-1] if foot.contains(Point(*(mid + step))) else w))
    return bid, stats, {'eave': int(round(eave * 10)), 'walls': out_walls, 'roofs': [local(p) for p in roofs]}


def verdict(s):
    """'pitched', 'flat' or 'unknown' (the game then keeps what the map had)."""
    if 'why' in s:
        return 'unknown'
    # (New York's flat roofs drain to the back on a slight slope, under this limit)
    if s['level'] > 0.7 or (s['tilted'] < 0.4 and s['planar'] >= 0.4):
        return 'flat'
    if 'on' not in s or s['tilted'] < 0.5:
        return 'unknown'
    rise = s['top'] - s['eave']
    # Most of the points on the planes; a house whose roof is nowhere level needs less (dormers, wings, trees).
    fits = (s['on'] >= 0.5 and s['on'] >= s['level'] + 0.12) or (s['level'] < 0.2 and s['on'] >= 0.38)
    if fits and s['slope'] >= 0.25 and 0.8 <= rise <= 8.5 and s['eave'] >= 1.8 and s['top'] <= 16:
        return 'pitched'
    return 'unknown'


def roofs(m, only=()):
    buildings = houses(m)
    points = scan_points(m, buildings)
    print(f'  {len(points)} points at {len(buildings)} buildings')
    kd = cKDTree(points[:, :2])
    jobs = []
    for b in buildings:
        if only and b['id'] not in only:
            continue
        c = b['ring'].mean(0)
        reach = np.linalg.norm(b['ring'] - c, axis=1).max() + 3
        jobs.append((b['id'], b['c'], b['ring'], points[kd.query_ball_point(c, reach)]))
    with Pool() as pool:
        done = pool.map(fit, jobs, chunksize=4)
    kinds = {bid: verdict(stats) for bid, stats, _ in done}
    print(f'  {dict(Counter(kinds.values()))}')
    if only:
        for bid, stats, _ in done:
            print(' ', bid, kinds[bid], {k: round(v, 2) if isinstance(v, float) else v for k, v in stats.items()})
        return
    out = {
        'meta': {
            'generated': 'scripts/realmap/nyc_buildings.py roofs',
            'source': 'USGS 3DEP lidar, New York City (public domain)',
        },
        'flat': sorted(bid for bid, kind in kinds.items() if kind == 'flat'),
        'pitched': {str(bid): roof for bid, _, roof in sorted(done, key=lambda d: d[0]) if kinds[bid] == 'pitched'},
    }
    path = os.path.join(m.folder, 'roofs.json')
    with open(path, 'w') as fh:
        json.dump(out, fh, separators=(',', ':'))
    print(f'  {os.path.getsize(path) / 1024:.0f} KB -> {path}')
