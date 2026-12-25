"""The real roof of every house near the road, fitted to New York's airborne laser scan (USGS 3DEP, public domain):
the city's records do not give a roof's shape and its 3-D model has flat blocks here. Run through nyc_buildings.py, after `lots`:

    python scripts/realmap/nyc_buildings.py roofs scripts/realmap/jackie.json [id ...]

Reads lots.json and the public point cloud (`survey.lidar.ept`; tiles cached under sources/maps/<id>/nyc-buildings/),
writes <folder>/roofs.json: the houses with a flat roof, and for the pitched ones their walls and roof planes (gable
with hips and dormers, `village_roofs.best_roof`; attached houses share one roof where it fits) in decimetres like
shapes3d.json. Ids on the command line only print their fits.
"""

import copy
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
from shapely.ops import unary_union

from nyc_buildings import get
from village_roofs import best_roof, envelope, surfaces

# Buildings drawn as houses (period-building.ts PERIOD_DRAWN, m from the stage).
WITHIN = 160
CELL = 0.5
# The tallest front taken for a dormer (m).
DORMER_RISE = 2.6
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


def measure(foot, near):
    """One roof over `foot` from the points near it: (numbers, the fit); `numbers` alone decide what it is (`verdict`)."""
    if foot.geom_type != 'Polygon' or foot.area < 20:
        return {'why': 'small'}, None
    ground = near[near[:, 3] == 2, 2]
    if len(ground) < 5:
        return {'why': 'no ground'}, None
    base = float(np.percentile(ground, 30))
    # The game stands a house on the lowest ground under it: heights count from there.
    around_it = near[(near[:, 3] == 2) & contains_xy(foot.buffer(2.5), near[:, 0], near[:, 1]), 2]
    low = float(np.percentile(around_it if len(around_it) >= 5 else ground, 5))
    inner = foot.buffer(-0.3)
    keep = contains_xy(inner, near[:, 0], near[:, 1]) & (near[:, 3] != 2) & (near[:, 2] > base + 2.2)
    xz, y = near[keep, :2], near[keep, 2] - low
    if len(y) < max(30, inner.area * 1.5):
        return {'why': f'{len(y)} points'}, None
    # Share of the points at one height.
    level = float(np.mean(np.abs(y - np.median(y)) < 0.2))
    planar, tilted = slopes(near[keep, :3])
    stats = {'level': level, 'planar': planar, 'tilted': tilted}
    if verdict(stats) == 'flat':
        return stats, None
    f, x, hips, roof, dormers = best_roof(foot.buffer(EAVE, join_style='mitre'), xz, y)
    u, v = f.uv(xz).T
    on = float(np.mean(np.abs(y - envelope(f, roof, dormers, u, v)) < 0.2))
    around = local_frame(f, foot)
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
    return stats, (f, roof, dormers)


def local_frame(f, poly):
    return Polygon([f.uv(np.array(p)) for p in poly.exterior.coords[:-1]])


def largest(shape):
    return max(getattr(shape, 'geoms', [shape]), key=lambda g: g.area)


def level(f, roof):
    """The roof with one eave height all round: fitted side by side the eaves come out unequal, and a hip that ends
    lower than the next side cuts down into its wall. A roof with really unequal sides (a saltbox) stays as fitted."""
    (c0, _, a), (c1, _, b) = roof.planes[:2]
    ridge = roof.ridge
    height, south, north = c0 + a * ridge, c0 + a * f.v0, c1 + b * f.v1
    if not (f.v0 + 0.5 < ridge < f.v1 - 0.5 and a > 0 > b and abs(south - north) <= 1.5):
        return roof
    eave = (south + north) / 2
    up, down = (height - eave) / (ridge - f.v0), (height - eave) / (f.v1 - ridge)
    hips = [(eave - k * f.u0, k, 0.0) if k > 0 else (eave - k * f.u1, k, 0.0) for _, k, _ in roof.planes[2:]]
    out = copy.copy(roof)
    out.planes = [(height - up * ridge, 0.0, up), (height + down * ridge, 0.0, -down), *hips]
    return out


def pieces(f, roof, dormers, foot, others, centre):
    """The walls, roof planes and dormers of the house on `foot` under `roof`, for roofs.json: decimetres from
    `centre`. A dormer is its front and its two cheeks; its own roof is among the roof planes."""
    # The roof overhangs the walls, except into a neighbour.
    over = foot.buffer(EAVE, join_style='mitre')
    if others is not None:
        over = over.difference(others.buffer(0.02, join_style='mitre')).union(foot)
    roof = level(f, roof)
    own = copy.copy(f)
    own.poly = local_frame(f, largest(over))
    around = local_frame(f, foot)
    # (under a shared roof each house takes the dormers that stand on it)
    mine = [
        d
        for d in dormers
        if around.contains(Point((d['a'] + d['b']) / 2, roof.ridge + d['side'] * d['front'] * 0.75))
    ]
    walls, _, roofs, made = surfaces(own, roof, mine, 0.0, around, None)

    def local(p, drop=0.0):
        # To the centimetre, and the walls end just under the roof: rounded coarser, their tops show through it.
        return [
            round(float(v) * 10, 1)
            for x, z, h in p
            for v in (x - centre[0], z - centre[1], h - drop if h > 0.5 else h)
        ]

    def facing(w):
        """The wall's middle and its unit normal, x z."""
        p = np.array([[q[0], q[2], q[1]] for q in w])  # x, up, z
        nx = sum((a[1] - b[1]) * (a[2] + b[2]) for a, b in zip(p, np.roll(p, -1, 0)))
        nz = sum((a[0] - b[0]) * (a[1] + b[1]) for a, b in zip(p, np.roll(p, -1, 0)))
        return p[:, [0, 2]].mean(0), np.array([nx, nz]) / (math.hypot(nx, nz) or 1)

    # Every wall wound to face out of the house (the game takes a face's side from its winding).
    out_walls = []
    for w in walls:
        mid, n = facing(w)
        out_walls.append(local(w[::-1] if foot.contains(Point(*(mid + n * 0.1))) else w, 0.02))
    out_dormers = []
    for d in made:
        # (a front taller than a storey is a neighbour or a tree in the scan, not a dormer)
        if np.ptp([q[2] for q in d['front']]) > DORMER_RISE:
            continue
        faces = [d['front'], *(c for c in d['cheeks'] if len(c) > 2)]
        middle = np.mean([facing(w)[0] for w in faces], axis=0)
        wound = []
        for i, w in enumerate(faces):
            mid, n = facing(w)
            # (the front looks away from the middle of the dormer, as each cheek does)
            wound.append(local(w[::-1] if n @ (mid - middle) < 0 else w, 0.02 if i == 0 else 0.0))
        out_dormers.append(wound)
        roofs += d['roofs']
    heights = roof.at(*np.array(around.exterior.coords).T)
    out = {'eave': int(round(float(heights.min()) * 10)), 'walls': out_walls, 'roofs': [local(p) for p in roofs]}
    if out_dormers:
        out['dormers'] = out_dormers
    return out


def polygon(ring):
    p = Polygon(ring)
    return p if p.is_valid else largest(p.buffer(0))


def fit(job):
    """One house: (id, numbers, geometry if its own roof is pitched)."""
    bid, centre, ring, near, others = job
    foot = polygon(ring)
    stats, found = measure(foot, near)
    if found is None or verdict(stats) != 'pitched':
        return bid, stats, None
    return bid, stats, pieces(*found, foot, unary_union([polygon(o) for o in others]) if others else None, centre)


def fit_attached(job):
    """Attached houses under one roof: the planes fitted over them together, each house drawn under its share.
    -> {id: geometry}, empty when one roof does not explain the points as well as their own did."""
    members, near, others, own_on = job
    feet = [polygon(ring) for _, _, ring in members]
    whole = unary_union([p.buffer(0.2, join_style='mitre') for p in feet]).buffer(-0.2, join_style='mitre')
    stats, found = measure(largest(whole), near)
    if found is None or verdict(stats) != 'pitched' or stats['on'] < own_on - 0.12:
        return {}
    out = {}
    for i, (bid, centre, _) in enumerate(members):
        beside = [polygon(o) for o in others] + [p for j, p in enumerate(feet) if j != i]
        out[bid] = pieces(*found, feet[i], unary_union(beside), centre)
    return out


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
    # (a steep roof cut up by its gables and wings: smooth patches, none level, few points on any one plane)
    fits = fits or (s['level'] < 0.12 and s['planar'] >= 0.5 and s['on'] >= 0.22)
    if fits and s['slope'] >= 0.25 and 0.8 <= rise <= 8.5 and s['eave'] >= 1.8 and s['top'] <= 16:
        return 'pitched'
    return 'unknown'


def attached(feet, pitched):
    """Groups of pitched houses that touch and reach about the same height."""
    group = {i: i for i in pitched}

    def head(i):
        while group[i] != i:
            i = group[i]
        return i

    ids = sorted(pitched)
    for n, i in enumerate(ids):
        for j in ids[n + 1 :]:
            a, b = pitched[i][0], pitched[j][0]
            if abs(a['top'] - b['top']) < 1.2 and abs(a['eave'] - b['eave']) < 1.5 and feet[i].distance(feet[j]) < 0.3:
                group[head(j)] = head(i)
    out = {}
    for i in ids:
        out.setdefault(head(i), []).append(i)
    return [g for g in out.values() if 1 < len(g) <= 8]


def closed(buildings, gap=0.15):
    """{id: outline} with the corners of neighbouring houses that nearly meet brought together: the few centimetres
    left between two party walls show as a bright slit."""
    owner = [b['id'] for b in buildings for _ in b['ring']]
    pts = np.array([p for b in buildings for p in b['ring']], float)
    tree, moved = cKDTree(pts), np.zeros(len(pts), bool)
    for i, p in enumerate(pts):
        if not moved[i]:
            for j in tree.query_ball_point(p, gap):
                if j > i and not moved[j] and owner[j] != owner[i]:
                    pts[j], moved[j] = p, True
    out, at = {}, 0
    for b in buildings:
        out[b['id']] = pts[at : at + len(b['ring'])].tolist()
        at += len(b['ring'])
    return out


def roofs(m, only=()):
    buildings = houses(m)
    points = scan_points(m, buildings)
    print(f'  {len(points)} points at {len(buildings)} buildings')
    kd = cKDTree(points[:, :2])
    rings = closed(m.buildings)
    feet = {i: polygon(r) for i, r in rings.items()}
    every = cKDTree([b['c'] for b in m.buildings])

    def neighbours(ids):
        """Outlines of the other buildings that could stand under these roofs' overhang."""
        out = {}
        for bid in ids:
            for j in every.query_ball_point(feet[bid].centroid.coords[0], 40):
                other = m.buildings[j]['id']
                if other not in ids and feet[other].distance(feet[bid]) < 2 * EAVE:
                    out[other] = rings[other]
        return list(out.values())

    def around(rings):
        c = np.vstack(rings).mean(0)
        return points[kd.query_ball_point(c, np.linalg.norm(np.vstack(rings) - c, axis=1).max() + 3)]

    by_id = {b['id']: b for b in buildings}
    jobs = [
        (b['id'], b['c'], rings[b['id']], around([rings[b['id']]]), neighbours({b['id']}))
        for b in buildings
        if not only or b['id'] in only
    ]
    with Pool() as pool:
        done = pool.map(fit, jobs, chunksize=4)
        groups = attached(feet, {bid: (stats, roof) for bid, stats, roof in done if roof})
        shared = pool.map(
            fit_attached,
            [
                (
                    [(i, by_id[i]['c'], rings[i]) for i in g],
                    around([rings[i] for i in g]),
                    neighbours(set(g)),
                    float(np.mean([stats['on'] for bid, stats, _ in done if bid in g])),
                )
                for g in groups
            ],
        )
    joined = {bid: roof for group in shared for bid, roof in group.items()}
    print(f'  {sum(1 for g in shared if g)} of {len(groups)} attached groups under one roof ({len(joined)} houses)')
    done = [(bid, stats, joined.get(bid, roof)) for bid, stats, roof in done]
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
