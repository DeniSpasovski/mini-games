"""
The 3D shapes of the buildings beside a stage, from the state's LoD2 CityGML models (Thuringia, CC BY 4.0
"(c) GDI-Th"): every building / building part whose footprint comes within `village.within` m of the stage road, with
its ground outline and its wall and roof surfaces, for the map's one-off house models (maps/<id>/village).

    python scripts/realmap/lod2_village.py scripts/realmap/glasbach.json

Run after network.py (it reads the stage line from the map folder's network.json). Config `cadastre.lod2`: glob of the
LoD2 tiles (zips) under the checkout; `village`: {"within": 60, "out": "src/games/rally/maps/<id>/village/lod2.json"}.
Tiles come from https://opengeodata.thueringen.de (3D buildings, LoD2). Heights are in the game's world frame (the
heightmap's offset below the state's height above sea level). `replaces` lists the baked box buildings (data.json) the
models stand in for: the ones within reach of the road or under one of the models.
"""

import glob
import io
import json
import math
import os
import sys
import xml.etree.ElementTree as ET
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake import ROOT, Proj  # noqa: E402
from cadastre_th import inside, utm32  # noqa: E402

B = '{http://www.opengis.net/citygml/building/1.0}'
G = '{http://www.opengis.net/gml}'
SURFACES = {'GroundSurface': 'ground', 'WallSurface': 'walls', 'RoofSurface': 'roofs'}
# (masts are not buildings)
NOT_BUILDINGS = ('51002_1260',)


def rings(el):
    for pl in el.iter(G + 'posList'):
        v = list(map(float, pl.text.split()))
        pts = [v[i : i + 3] for i in range(0, len(v), 3)]
        if pts[0] == pts[-1]:
            pts.pop()
        yield pts


def parts(building):
    """A building and its parts, each with its own surfaces."""
    yield building
    for c in building.findall(B + 'consistsOfBuildingPart'):
        yield c.find(B + 'BuildingPart')


def surfaces(el):
    out = {k: [] for k in SURFACES.values()}
    for bounded in el.findall(B + 'boundedBy'):
        for s in bounded:
            key = SURFACES.get(s.tag.replace(B, ''))
            if key:
                out[key] += list(rings(s))
    return out


def text(el, tag):
    e = el.find(B + tag)
    return e.text if e is not None else None


def world_of(proj, e, n, guess):
    """UTM 32N -> world (x, z): Newton steps from a guess (utm32 is smooth, three are plenty)."""
    x, z = guess
    for _ in range(4):
        e0, n0 = utm32(*proj.inv(x, z))
        ex, nx = utm32(*proj.inv(x + 1, z))
        ez, nz = utm32(*proj.inv(x, z + 1))
        a, b, c, d = ex - e0, ez - e0, nx - n0, nz - n0
        det = a * d - b * c
        x += ((e - e0) * d - (n - n0) * b) / det
        z += ((n - n0) * a - (e - e0) * c) / det
    return x, z


def stage_line(cps):
    """The stage road as points about 1 m apart with their distance along it."""
    out, along = [], 0.0
    for (ax, az), (bx, bz) in zip(cps, cps[1:]):
        length = math.hypot(bx - ax, bz - az)
        for i in range(max(1, int(length))):
            t = i / max(1, int(length))
            out.append((ax + (bx - ax) * t, az + (bz - az) * t, along + length * t))
        along += length
    return out


def edge_points(ring, step=1.0):
    for i, (ax, az) in enumerate(ring):
        bx, bz = ring[(i + 1) % len(ring)]
        n = max(1, int(math.hypot(bx - ax, bz - az) / step))
        for k in range(n):
            yield ax + (bx - ax) * k / n, az + (bz - az) * k / n


def nearest(line, pts):
    """(distance, along, side) of the nearest of `pts` to the road."""
    best = (1e18, 0, 'R')
    for x, z in pts:
        for i in range(0, len(line), 1):
            lx, lz, s = line[i]
            d = (x - lx) ** 2 + (z - lz) ** 2
            if d < best[0]:
                j, k = max(i - 4, 0), min(i + 4, len(line) - 1)
                tx, tz = line[k][0] - line[j][0], line[k][1] - line[j][1]
                best = (d, s, 'L' if tx * (z - lz) - tz * (x - lx) < 0 else 'R')
    return math.sqrt(best[0]), best[1], best[2]


def main():
    cfg = json.load(open(sys.argv[1]))
    folder = os.path.join(ROOT, cfg['folder'])
    data = json.load(open(os.path.join(folder, 'data.json')))
    within = cfg['village']['within']
    proj = Proj(*cfg['origin'])
    line = stage_line(json.load(open(os.path.join(folder, 'network.json')))['stage']['cps'])
    offset = cfg['village']['heightOffset']

    # Coarse reach test first: a box round the stage in UTM.
    ex, ny = zip(*(utm32(*proj.inv(x, z)) for x, z, _ in line[::20]))
    reach = within + 60
    box = (min(ex) - reach, max(ex) + reach, min(ny) - reach, max(ny) + reach)
    # ... and a grid of the road's points, so most buildings are dropped without measuring.
    cell = 100
    near_cells = set()
    for e, n in zip(ex, ny):
        for i in range(-2, 3):
            for j in range(-2, 3):
                near_cells.add((int(e // cell) + i, int(n // cell) + j))

    found = []
    tiles = glob.glob(os.path.join(ROOT, cfg['cadastre']['lod2']))
    if not tiles:
        sys.exit(f"no LoD2 tiles at {cfg['cadastre']['lod2']}")
    for z in sorted(tiles):
        zf = zipfile.ZipFile(z)
        for name in zf.namelist():
            if not name.endswith('.gml'):
                continue
            for _, el in ET.iterparse(io.TextIOWrapper(zf.open(name), encoding='utf-8')):
                if el.tag != B + 'Building':
                    continue
                gid = el.get(G + 'id')
                for k, part in enumerate(parts(el)):
                    s = surfaces(part)
                    if not s['ground']:
                        continue
                    g = s['ground'][0]
                    ce = sum(p[0] for p in g) / len(g)
                    cn = sum(p[1] for p in g) / len(g)
                    if not (box[0] < ce < box[1] and box[2] < cn < box[3]):
                        continue
                    if (int(ce // cell), int(cn // cell)) not in near_cells:
                        continue
                    if text(part, 'function') in NOT_BUILDINGS:
                        continue
                    found.append((gid, k, text(part, 'function') or text(el, 'function'), text(part, 'roofType'), ce, cn, s))
                el.clear()

    out = []
    for gid, part, fn, roof_type, ce, cn, s in found:
        g = [(p[0], p[1]) for p in s['ground'][0]]
        cx, cz = world_of(proj, ce, cn, (0, 0))
        # (one shift for the whole building: the projection is straight over a house)
        de, dn = ce - cx, cn + cz

        def w(e, n):
            return world_of(proj, e, n, (e - de, dn - n))

        ring = [w(e, n) for e, n in g]
        dist, along, side = nearest(line[::2], edge_points(ring, 2.0))
        if dist > within:
            continue
        conv = lambda r: [[round(v, 2) for v in (*w(p[0], p[1]), p[2] - offset)] for p in r]
        out.append(
            dict(
                # (a stable key for the hand models: the state's building id, plus the part)
                id=gid[8:].lstrip('0') + (f'.{part}' if part else ''),
                gid=gid,
                part=part,
                fn=fn,
                roofType=roof_type,
                s=round(along),
                side=side,
                d=round(dist, 1),
                x=round(cx, 2),
                z=round(cz, 2),
                ground=[[round(v, 2) for v in p] for p in ring],
                # [x, z, y] rings
                walls=[conv(r) for r in s['walls']],
                roofs=[conv(r) for r in s['roofs']],
            )
        )
    out.sort(key=lambda b: (b['s'], b['gid'], b['part']))
    for i, b in enumerate(out):
        b['k'] = i

    # The baked box buildings these models stand in for.
    d = data['buildings']
    col = {n: i for i, n in enumerate(d['fields'])}
    replaces, sheds = [], []
    for r in d['rows']:
        x, z, bw, bd, a = (r[col[n]] for n in ('x', 'z', 'w', 'd', 'angle'))
        c, sn = math.cos(a), math.sin(a)
        ring = [
            (x + u * c - v * sn, z + u * sn + v * c)
            for u, v in ((-bw / 2, -bd / 2), (bw / 2, -bd / 2), (bw / 2, bd / 2), (-bw / 2, bd / 2))
        ]
        under = any(inside(b['ground'], x, z) or inside(ring, b['x'], b['z']) for b in out)
        if under or nearest(line[::2], list(edge_points(ring, 2.0)))[0] <= within:
            replaces.append(r[col['id']])
            # (a few small outbuildings have no LoD2 model: a shed on the box's own footprint)
            if not under:
                sheds.append(dict(id=str(r[col['id']]), x=x, z=z, w=bw, d=bd, angle=a))

    doc = dict(
        source='Thuringia 3D building models LoD2, (c) GDI-Th, CC BY 4.0; scripts/realmap/lod2_village.py',
        replaces=replaces,
        sheds=sheds,
        buildings=out,
    )
    path = os.path.join(ROOT, cfg['village']['out'])
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        json.dump(doc, f, separators=(',', ':'))
    print(f'  village: {len(out)} LoD2 buildings / parts within {within} m, {len(replaces)} box buildings replaced, '
          f'{os.path.getsize(path) // 1024} KB')


if __name__ == '__main__':
    main()
