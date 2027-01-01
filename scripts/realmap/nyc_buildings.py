"""What New York knows about the baked buildings of The Jackie: the tax lot (year built, floors, building class), the city's
roof height, one roof colour from a public-domain aerial photo, and the city's 3-D walls and roofs near the road.

    pip install numpy opencv-python-headless scipy pyproj pyshp lxml
    python scripts/realmap/nyc_buildings.py lots scripts/realmap/jackie.json     # -> maps/jackie/lots.json
    python scripts/realmap/nyc_buildings.py shapes scripts/realmap/jackie.json   # -> maps/jackie/shapes3d.json
    python scripts/realmap/nyc_buildings.py roofs scripts/realmap/jackie.json    # -> maps/jackie/roofs.json (nyc_roofs.py)
    python scripts/realmap/nyc_buildings.py tops scripts/realmap/jackie.json     # -> sources/, for the outline check (nyc_tops.py)
    python scripts/realmap/nyc_buildings.py tudor scripts/realmap/jackie.json    # -> landmarks/tudor-roofs.json (nyc_tudor.py)
    python scripts/realmap/nyc_buildings.py rooftops scripts/realmap/jackie.json # -> landmarks/rooftops.json (nyc_rooftops.py)

Run `lots` first (`shapes` reads its footprint download, the others its lots.json; those also need laspy, lazrs,
shapely). Re-runnable; downloads are kept in sources/maps/<id>/nyc-buildings/
(git-ignored). The 3-D model is a 0.9 GB download and three of its files hold the route.

Sources (all without use restrictions, only derived numbers are committed):
- NYC Building Footprints (OTI, 5zhs-2jue): the lot (BBL) and BIN of each footprint, roof height.
- PLUTO (NYC Planning, 64uk-42ks): building class, year built, floors, attached / detached.
- NYC 3-D Building Model (OTI, DA_WISE CityGML, EPSG:2263 ft): walls and roofs.
- USGS NAIP Plus (USDA / USGS aerial photos, public domain): roof colours. The photos are never committed.
"""

import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake import Proj  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
SOCRATA = 'https://data.cityofnewyork.us/resource/'
NAIP = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage'
GML_ZIP = 'https://s-media.nyc.gov/agencies/oti/DA_WISE_GML.zip'
UA = {'User-Agent': 'mini-games-map-bake/1.0'}
FT = 0.3048
TILE = 250.0  # m, one aerial download
PX = 0.5  # m per aerial pixel asked for
SHAPES_WITHIN = 60.0  # m from the stage: buildings that get the city's 3-D shape


def get(url, path):
    if os.path.exists(path):
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for attempt in range(8):
        try:
            data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=600).read()
            break
        except Exception as e:  # noqa: BLE001
            if attempt == 7:
                raise
            print('  retry', e)
            time.sleep(3 + attempt * 5)
    with open(path + '.part', 'wb') as f:
        f.write(data)
    os.replace(path + '.part', path)
    return path


class Map:
    def __init__(self, cfg_path):
        self.cfg = json.load(open(cfg_path))
        self.folder = os.path.join(ROOT, self.cfg['folder'])
        self.sources = os.path.join(ROOT, 'sources', 'maps', self.cfg['id'], 'nyc-buildings')
        self.proj = Proj(*self.cfg['origin'])
        b = json.load(open(os.path.join(self.folder, 'data.json')))['buildings']
        col = {k: i for i, k in enumerate(b['fields'])}
        polys = b.get('polys') or {}
        self.buildings = []
        for r in b['rows']:
            x, z, w, d, a = (r[col[k]] for k in ('x', 'z', 'w', 'd', 'angle'))
            poly = polys.get(str(r[col['id']]))
            if poly:
                ring = np.array(poly, float).reshape(-1, 2) + [x, z]
            else:
                u, v = np.array([math.cos(a), math.sin(a)]), np.array([-math.sin(a), math.cos(a)])
                ring = np.array([[x, z] + u * su * w / 2 + v * sv * d / 2 for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            self.buildings.append({'id': r[col['id']], 'c': np.array([x, z], float), 'ring': ring})
        self.net = json.load(open(os.path.join(self.folder, 'network.json')))

    def box_ll(self, margin=40.0):
        c = np.array([q['c'] for q in self.buildings])
        (x0, z0), (x1, z1) = c.min(0) - margin, c.max(0) + margin
        (n, w), (s, e) = self.proj.inv(x0, z0), self.proj.inv(x1, z1)
        return s, w, n, e


def socrata(dataset, where, path):
    """All rows matching `where`, as one JSON list on disk."""
    if os.path.exists(path):
        return json.load(open(path))
    out, offset = [], 0
    while True:
        q = urllib.parse.urlencode({'$where': where, '$limit': 20000, '$offset': offset, '$order': ':id'})
        page = json.load(open(get(f'{SOCRATA}{dataset}.json?{q}', f'{path}.{offset}')))
        os.remove(f'{path}.{offset}')
        out += page
        if len(page) < 20000:
            break
        offset += 20000
    with open(path, 'w') as f:
        json.dump(out, f)
    return out


def footprints(m):
    s, w, n, e = m.box_ll()
    rows = socrata('5zhs-2jue', f'within_box(the_geom, {n:.6f}, {w:.6f}, {s:.6f}, {e:.6f})',
                   os.path.join(m.sources, 'footprints.json'))  # fmt: skip
    out = []
    for p in rows:
        g = p.get('the_geom')
        if not g:
            continue
        for part in g['coordinates']:
            ring = np.array([m.proj.fwd(la, lo) for lo, la in part[0]])
            if len(ring) > 3:
                out.append({'p': p, 'ring': ring[:-1], 'c': ring[:-1].mean(0)})
    return out


def lots_by_bbl(m):
    s, w, n, e = m.box_ll(200)
    rows = socrata('64uk-42ks', f'latitude between {s:.6f} and {n:.6f} and longitude between {w:.6f} and {e:.6f}',
                   os.path.join(m.sources, 'pluto.json'))  # fmt: skip
    return {int(float(r['bbl'])): r for r in rows if r.get('bbl')}


def match(m, feet):
    """Per baked building the city footprint under it (the one holding its centre, else the nearest within 6 m)."""
    kd = cKDTree(np.array([f['c'] for f in feet]))
    out = []
    for b in m.buildings:
        hit = None
        near = kd.query_ball_point(b['c'], 80)
        for j in near:
            if cv2.pointPolygonTest(feet[j]['ring'].astype(np.float32), (float(b['c'][0]), float(b['c'][1])), False) >= 0:
                hit = feet[j]
                break
        if hit is None:
            d, j = kd.query(b['c'])
            hit = feet[j] if d < 6 else None
        out.append(hit)
    return out


def streets(m):
    """Points every 2 m along every road a front door can face (not the parkway or its ramps)."""
    pts, half = [], []
    for e in m.net['edges']:
        if e['kind'].startswith('motorway') or e['kind'] == 'track':
            continue
        p = np.array(e['pts'], float).reshape(-1, 2)
        w = float(e.get('surveyWidth') or 7) / 2
        for a, b in zip(p, p[1:]):
            n = max(1, int(np.linalg.norm(b - a) / 2))
            for k in range(n):
                pts.append(a + (b - a) * k / n)
                # A service way (lane, driveway, car park) only when no street is near.
                half.append(w + (12.0 if e['kind'] == 'service' else 0.0))
    return np.array(pts), np.array(half)


def front_bearing(ring, c, pts, penalty, kd):
    """Bearing (deg, atan2(z, x)) of the footprint side that looks at the nearest street, square to the building."""
    near = kd.query_ball_point(c, 80)
    if not near:
        return None
    j = min(near, key=lambda i: np.linalg.norm(pts[i] - c) + penalty[i])
    to = pts[j] - c
    # The building's axis: the direction its walls run, by length.
    edges = np.roll(ring, -1, 0) - ring
    ang = np.arctan2(edges[:, 1], edges[:, 0]) % (math.pi / 2)
    lens = np.linalg.norm(edges, axis=1)
    axis = math.atan2((lens * np.sin(4 * ang)).sum(), (lens * np.cos(4 * ang)).sum()) / 4
    best = max((axis + k * math.pi / 2 for k in range(4)), key=lambda a: math.cos(a) * to[0] + math.sin(a) * to[1])
    return int(round(math.degrees(best))) % 360


def stage_points(m):
    """The stage road's control points, and points between them every 5 m."""
    cps = np.array(m.net['stage']['cps'], float).reshape(-1, 2)
    seg = [a + (b - a) * np.linspace(0, 1, max(1, int(np.linalg.norm(b - a) / 5)), endpoint=False)[:, None] for a, b in zip(cps, cps[1:])]  # fmt: skip
    return np.vstack(seg + [cps[-1:]])


class Aerial:
    """The aerial photo, fetched in TILE m squares (world axes, resampled north-up)."""

    def __init__(self, m):
        self.m, self.tiles = m, {}

    def fetch(self, i, j):
        """Downloads tile (i, j) once; returns its path."""
        r = 6378137.0

        def merc(x, z):
            lat, lon = self.m.proj.inv(x, z)
            return math.radians(lon) * r, math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * r

        x0, y1 = merc(i * TILE, j * TILE)
        x1, y0 = merc((i + 1) * TILE, (j + 1) * TILE)
        size = int(TILE / PX)
        q = urllib.parse.urlencode({'bbox': f'{x0},{y0},{x1},{y1}', 'bboxSR': 3857, 'imageSR': 3857,
                                    'size': f'{size},{size}', 'format': 'png', 'f': 'image'})  # fmt: skip
        return get(f'{NAIP}?{q}', os.path.join(self.m.sources, 'naip', f'{i}_{j}.png'))

    def prefetch(self, buildings):
        """The server takes up to a minute a square: four at a time."""
        keys = {
            (math.floor(x / TILE), math.floor(z / TILE)) for b in buildings for x, z in (b['ring'].min(0), b['ring'].max(0))
        }  # fmt: skip
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda k: self.fetch(*k), sorted(keys)))

    def tile(self, i, j):
        if (i, j) not in self.tiles:
            self.tiles[(i, j)] = cv2.imread(self.fetch(i, j), cv2.IMREAD_COLOR)
        return self.tiles[(i, j)]

    def roof(self, ring):
        """Median colour of the roof: inside the outline shrunk 0.6 m, deep shade and overhanging trees left out."""
        lo = np.floor(ring.min(0) / PX).astype(int) - 2
        hi = np.ceil(ring.max(0) / PX).astype(int) + 2
        w, h = hi - lo
        img = np.zeros((h, w, 3), np.uint8)
        per = int(TILE / PX)
        for j in range(lo[1] // per, hi[1] // per + 1):
            for i in range(lo[0] // per, hi[0] // per + 1):
                t = self.tile(i, j)
                x0, y0 = i * per, j * per
                ax, bx = max(lo[0], x0), min(hi[0], x0 + per)
                ay, by = max(lo[1], y0), min(hi[1], y0 + per)
                if ax < bx and ay < by:
                    img[ay - lo[1]:by - lo[1], ax - lo[0]:bx - lo[0]] = t[ay - y0:by - y0, ax - x0:bx - x0]
        mask = np.zeros((h, w), np.uint8)
        cv2.fillPoly(mask, [np.round(ring / PX - lo).astype(np.int32)], 1)
        shrunk = cv2.erode(mask, np.ones((3, 3), np.uint8))
        px = img[(shrunk if shrunk.sum() >= 8 else mask) > 0].astype(float)
        if not len(px):
            return None
        b, g, r = px[:, 0], px[:, 1], px[:, 2]
        lum = 0.114 * b + 0.587 * g + 0.299 * r
        leaf = (g > r * 1.06) & (g > b * 1.06)
        keep = px[(lum > 45) & ~leaf]
        if len(keep) < max(5, len(px) * 0.25):
            return None
        b, g, r = (int(round(v)) for v in np.median(keep, axis=0))
        return f'{r:02x}{g:02x}{b:02x}'


def lots(m):
    feet = footprints(m)
    pluto = lots_by_bbl(m)
    hits = match(m, feet)
    pts, penalty = streets(m)
    kd = cKDTree(pts)
    aerial = Aerial(m)
    aerial.prefetch(m.buildings)
    road = cKDTree(stage_points(m))
    rows = []
    counts = {'footprint': 0, 'lot': 0, 'roof': 0}
    for b, f in zip(m.buildings, hits):
        cls, year, floors, prox, height, code = '', 0, 0, 0, 0, 0
        if f:
            counts['footprint'] += 1
            p = f['p']
            bbl = int(float(p.get('mappluto_bbl') or p.get('base_bbl') or 0))
            lot = pluto.get(bbl) or pluto.get(int(float(p.get('base_bbl') or 0)))
            code = int(p.get('feature_code') or 0)
            height = round(float(p.get('height_roof') or 0) * FT, 1)
            year = int(p.get('construction_year') or 0)
            if lot:
                counts['lot'] += 1
                cls = lot.get('bldgclass') or ''
                year = int(float(lot.get('yearbuilt') or 0)) or year
                floors = float(lot.get('numfloors') or 0)
                prox = int(float(lot.get('proxcode') or 0))
        # A garage footprint (city feature code 5110) on a house lot is the garage, not the house.
        if code == 5110:
            cls, floors = 'G0', 1
        roof = aerial.roof(b['ring'])
        counts['roof'] += roof is not None
        rows.append([b['id'], cls, year, floors if floors % 1 else int(floors), prox,
                     front_bearing(b['ring'], b['c'], pts, penalty, kd), height, roof or '',
                     int(road.query(b['ring'])[0].min())])  # fmt: skip
    out = {
        'meta': {
            'generated': 'scripts/realmap/nyc_buildings.py lots',
            'source': 'NYC Building Footprints + PLUTO (NYC Open Data); roof colours from USGS NAIP Plus (public domain)',
        },
        'fields': ['id', 'cls', 'year', 'floors', 'prox', 'front', 'h', 'roof', 'dist'],
        'rows': rows,
    }
    path = os.path.join(m.folder, 'lots.json')
    with open(path, 'w') as fh:
        json.dump(out, fh, separators=(',', ':'))
    print(f'  {len(rows)} buildings: {counts}; {os.path.getsize(path) / 1024:.0f} KB -> {path}')


if __name__ == '__main__':
    step, cfg = sys.argv[1], sys.argv[2]
    if step == 'lots':
        lots(Map(cfg))
    elif step == 'shapes':
        from nyc_shapes import shapes

        shapes(Map(cfg))
    elif step == 'roofs':
        from nyc_roofs import roofs

        roofs(Map(cfg), {int(i) for i in sys.argv[3:]})
    elif step == 'tops':
        from nyc_tops import tops

        tops(Map(cfg))
    elif step == 'rooftops':
        from nyc_rooftops import rooftops

        rooftops(Map(cfg))
    elif step == 'tudor':
        from nyc_tudor import tudor

        tudor(Map(cfg))
    else:
        raise SystemExit(__doc__)
