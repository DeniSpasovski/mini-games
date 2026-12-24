"""The city's 3-D walls and roofs for the baked buildings near the stage road (`nyc_buildings.py shapes <config>`).

NYC 3-D Building Model (DA_WISE CityGML, EPSG:2263, US survey feet, NAVD88): every building as ground, wall and roof
polygons, keyed by BIN. The footprint download of `nyc_buildings.py lots` says which BIN stands where; the buildings of
`maps/<id>/landmarks/kew-shapes.json` already have their own shape and are skipped.

Output shapes3d.json: per baked building id its wall and roof polygons as flat integers in decimetres, x / z from the
building's baked centre and h from the model's lowest ground point.
"""

import io
import json
import math
import os
import zipfile

import cv2
import numpy as np
import pyproj
import shapefile
from lxml import etree

from nyc_buildings import FT, GML_ZIP, SHAPES_WITHIN, footprints, get, match, stage_points

# The files differ in CityGML version (1.0 / 2.0): elements are matched by local name.
ANY = '{*}'


def has_own_shape(folder, c):
    path = os.path.join(folder, 'landmarks', 'kew-shapes.json')
    if not os.path.exists(path):
        return False
    for s in json.load(open(path)):
        ring = np.ascontiguousarray(np.array(s['foot'], np.float32).reshape(-1, 3)[:, :2])
        if cv2.pointPolygonTest(ring, (float(c[0]), float(c[1])), False) >= 0:
            return True
    return False


def wanted(m):
    """BIN -> the baked building it belongs to (the largest one, when the city draws one building where the bake has two)."""
    hits = match(m, footprints(m))
    road = stage_points(m)
    out = {}
    for b, f in zip(m.buildings, hits):
        if f is None or int(f['p'].get('feature_code') or 0) == 5110:
            continue
        near = min(np.linalg.norm(road - q, axis=1).min() for q in b['ring'])
        if near > SHAPES_WITHIN or has_own_shape(m.folder, b['c']):
            continue
        span = b['ring'].max(0) - b['ring'].min(0)
        area = span[0] * span[1]
        bin_ = int(f['p'].get('bin') or 0)
        # A BIN ending in six zeroes is the city's "unknown building".
        if bin_ % 1000000 and area > out.get(bin_, (None, 0))[1]:
            out[bin_] = (b, area)
    return {k: v[0] for k, v in out.items()}


def delivery_areas(z, m, to_ft):
    """Numbers of the model's files whose area the buildings stand in."""
    r = shapefile.Reader(**{e: io.BytesIO(z.read(f'DeliveryArea.{e}')) for e in ('shp', 'shx', 'dbf')})

    pts = [to_ft(*q) for q in stage_points(m)[::20]]
    out = []
    for sr in r.shapeRecords():
        ring = np.array(sr.shape.points, np.float32)
        lo, hi = ring.min(0), ring.max(0)
        hit = any(
            lo[0] <= x <= hi[0] and lo[1] <= y <= hi[1]
            and cv2.pointPolygonTest(ring - lo, (float(x - lo[0]), float(y - lo[1])), True) > -400
            for x, y in pts
        )  # fmt: skip
        if hit:
            out.append(int(sr.record['DELIVERY_A']))
    return sorted(out)


def rings(surface):
    """Outer rings of a boundary surface -> list of [n, 3] arrays (feet)."""
    for poly in surface.iter(f'{ANY}Polygon'):
        ext = poly.find(f'{ANY}exterior')
        if ext is None:
            continue
        nums = [float(v) for e in ext.iter(f'{ANY}posList', f'{ANY}pos') for v in (e.text or '').split()]
        p = np.array(nums).reshape(-1, 3)
        if len(p) > 1 and np.allclose(p[0], p[-1]):
            p = p[:-1]
        if len(p) >= 3:
            yield p


def bin_of(building):
    for a in building.iter(f'{ANY}stringAttribute', f'{ANY}intAttribute'):
        if a.get('name') == 'BIN':
            v = a.find(f'{ANY}value')
            return int(v.text) if v is not None and v.text else 0
    return 0


def tidy(p):
    """Drops points within 3 cm of the line through their neighbours (the model splits straight edges)."""
    pts = list(p)
    i = 0
    while len(pts) > 3 and i < len(pts):
        a, b, c = pts[i - 1], pts[i], pts[(i + 1) % len(pts)]
        ac = c - a
        L = np.linalg.norm(ac)
        off = np.linalg.norm(np.cross(b - a, ac)) / L if L > 1e-6 else np.linalg.norm(b - a)
        if off < 0.03:
            pts.pop(i)
        else:
            i += 1
    return np.array(pts)


def area3(p):
    return np.linalg.norm(sum(np.cross(p[i] - p[0], p[i + 1] - p[0]) for i in range(1, len(p) - 1))) / 2


def shapes(m):
    want = wanted(m)
    print(f'  {len(want)} buildings within {SHAPES_WITHIN:.0f} m of the stage without a shape of their own')
    lat0, lon0 = m.proj.lat0, m.proj.lon0
    to = pyproj.Transformer.from_crs(4326, 2263, always_xy=True)
    back = pyproj.Transformer.from_crs(2263, 4326, always_xy=True)

    def to_ft(x, z):
        return to.transform(lon0 + x / m.proj.mx, lat0 - z / m.proj.my)

    zpath = get(GML_ZIP, os.path.join(m.sources, 'DA_WISE_GML.zip'))
    out = {}
    with zipfile.ZipFile(zpath) as z:
        for da in delivery_areas(z, m, to_ft):
            name = f'DA_WISE_GMLs/DA{da}_3D_Buildings_Merged.gml'
            print('  reading', name)
            with z.open(name) as f:
                for _, el in etree.iterparse(f, tag=f'{ANY}Building', huge_tree=True):
                    bin_ = bin_of(el)
                    b = want.get(bin_)
                    if b is not None and b['id'] not in out:
                        parts = {'walls': [], 'roofs': [], 'ground': []}
                        for tag, key in (('WallSurface', 'walls'), ('RoofSurface', 'roofs'), ('GroundSurface', 'ground')):
                            for s in el.iter(f'{ANY}{tag}'):
                                parts[key] += list(rings(s))
                        if parts['walls'] and parts['roofs']:
                            every = np.vstack(parts['walls'] + parts['roofs'])
                            h0 = np.vstack(parts['ground'])[:, 2].min() if parts['ground'] else every[:, 2].min()

                            def local(p):
                                lon, lat = back.transform(p[:, 0], p[:, 1])
                                x = (lon - lon0) * m.proj.mx - b['c'][0]
                                z_ = (lat0 - lat) * m.proj.my - b['c'][1]
                                return np.stack([x, z_, (p[:, 2] - h0) * FT], axis=1)

                            rec = {}
                            for key in ('walls', 'roofs'):
                                polys = []
                                for p in parts[key]:
                                    q = tidy(local(p))
                                    if len(q) >= 3 and area3(q) > 0.15:
                                        polys.append([int(round(v * 10)) for v in q.flatten()])
                                rec[key] = polys
                            out[b['id']] = rec
                    el.clear()
                    parent = el.getparent()
                    if parent is not None:
                        while parent.getprevious() is not None:
                            del parent.getparent()[0]
    doc = {
        'meta': {
            'generated': 'scripts/realmap/nyc_buildings.py shapes',
            'source': 'NYC 3-D Building Model (NYC Office of Technology and Innovation)',
        },
        'shapes': {str(k): out[k] for k in sorted(out)},
    }
    path = os.path.join(m.folder, 'shapes3d.json')
    with open(path, 'w') as fh:
        json.dump(doc, fh, separators=(',', ':'))
    missing = len(want) - len(out)
    print(f'  {len(out)} shapes ({missing} not in the model); {os.path.getsize(path) / 1024:.0f} KB -> {path}')
