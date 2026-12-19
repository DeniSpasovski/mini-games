"""
Thuringia cadastre buildings (simplified ALKIS WFS, CC BY 4.0 "(c) GDI-Th") -> storeys and use for a baked map's buildings.

    python scripts/realmap/cadastre_th.py scripts/realmap/glasbach.json

Run after bake.py (and leaf_type.py), before network.py: it rewrites the buildings in the bake's data.json (config `out`).
Each baked building whose centre lies inside a cadastre footprint takes its storeys (`anzahlgs`: wall height 0.5 m plinth +
2.8 m a storey; of three or more the top one is in the roof) and, for a garage / shed / barn use, the `garage` kind; houses and terraced rows get pitched roofs. Config `cadastre`: {"corridor": m around the route
(default 400), "lod2": glob of the state's LoD2 CityGML tiles (zips) under the checkout}. The WFS answers in EPSG:25832
(UTM 32N); downloads are cached in scripts/realmap/.cache/cadastre_th/.

LoD2 (config `lod2`, the state's 3D buildings from the laser scan): a building whose centre lies inside an LoD2 ground
surface takes its measured wall height (eaves: the lowest roof point over its ground) and a flat roof only where the
LoD2 roof type is flat (1000); every other roof form is drawn pitched. Its storeys follow the wall height.
"""

import json
import math
import os
import re
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake import CACHE, ROOT, UA, Proj  # noqa: E402

WFS = 'https://www.geoproxy.geoportal-th.de/geoproxy/services/adv_alkis_wfs'
SMALL = ('Garage', 'Schuppen', 'Scheune', 'Stall', 'Gartenhaus', 'Carport', 'Laube', 'Nebengebäude')


def utm32(lat, lon):
    """WGS84 -> UTM 32N (easting, northing), Krueger series (mm accuracy)."""
    a, f = 6378137.0, 1 / 298.257223563
    n = f / (2 - f)
    A = a / (1 + n) * (1 + n * n / 4 + n**4 / 64)
    al = [n / 2 - 2 * n * n / 3 + 5 * n**3 / 16, 13 * n * n / 48 - 3 * n**3 / 5, 61 * n**3 / 240]
    phi, lam = math.radians(lat), math.radians(lon - 9)
    e = 2 * math.sqrt(n) / (1 + n)
    t = math.sinh(math.atanh(math.sin(phi)) - e * math.atanh(e * math.sin(phi)))
    xi, eta = math.atan2(t, math.cos(lam)), math.atanh(math.sin(lam) / math.sqrt(1 + t * t))
    E = eta + sum(al[j] * math.cos(2 * (j + 1) * xi) * math.sinh(2 * (j + 1) * eta) for j in range(3))
    N = xi + sum(al[j] * math.sin(2 * (j + 1) * xi) * math.cosh(2 * (j + 1) * eta) for j in range(3))
    return 500000 + 0.9996 * A * E, 0.9996 * A * N


def inside(pts, x, y):
    c = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def lod2(pattern):
    """LoD2 CityGML tiles -> [(ground outline [(e, n)], ground z, eaves z, ridge z, roof type)], one per building or
    building part that has a roof type."""
    import glob
    import io
    import xml.etree.ElementTree as ET
    import zipfile

    B = '{http://www.opengis.net/citygml/building/1.0}'
    G = '{http://www.opengis.net/gml}'
    out = []

    def rings(el, tag):
        for surf in el.iter(B + tag):
            for pl in surf.iter(G + 'posList'):
                v = list(map(float, pl.text.split()))
                yield list(zip(v[0::3], v[1::3], v[2::3]))

    def own(el):
        # (a building's own surfaces: its parts are read on their own)
        for ch in list(el):
            if ch.tag == B + 'consistsOfBuildingPart':
                el.remove(ch)
        return el

    for p in sorted(glob.glob(os.path.join(ROOT, pattern))):
        z = zipfile.ZipFile(p)
        for n in z.namelist():
            if not n.lower().endswith('.gml'):
                continue
            for _, el in ET.iterparse(io.BytesIO(z.read(n))):
                if el.tag not in (B + 'Building', B + 'BuildingPart'):
                    continue
                rt = el.find(B + 'roofType')
                if rt is not None:
                    el = own(el)
                    ground = list(rings(el, 'GroundSurface'))
                    roof = [q for r in rings(el, 'RoofSurface') for q in r]
                    if ground and roof:
                        gz = min(q[2] for r in ground for q in r)
                        for r in ground:
                            out.append(([(q[0], q[1]) for q in r], gz, min(q[2] for q in roof), max(q[2] for q in roof), rt.text))
                if el.tag == B + 'Building':
                    el.clear()
    return out


def fetch_box(e0, n0, e1, n1):
    os.makedirs(os.path.join(CACHE, 'cadastre_th'), exist_ok=True)
    fn = os.path.join(CACHE, 'cadastre_th', f'{e0:.0f}_{n0:.0f}_{e1:.0f}_{n1:.0f}.xml')
    if not os.path.exists(fn):
        url = (f'{WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ave:GebaeudeBauwerk'
               f'&SRSNAME=EPSG:25832&BBOX={e0:.0f},{n0:.0f},{e1:.0f},{n1:.0f},EPSG:25832&COUNT=10000')
        data = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180).read()
        open(fn, 'wb').write(data)
    return open(fn, encoding='utf8', errors='ignore').read()


def main():
    cfg = json.load(open(sys.argv[1]))
    proj = Proj(*cfg['origin'])
    out = os.path.join(ROOT, cfg['out'])
    data = json.load(open(out))
    corridor = cfg.get('cadastre', {}).get('corridor', 400)
    route = data['route']
    xs = [p[0] for p in route]
    zs = [p[1] for p in route]
    corners = [utm32(*proj.inv(x, z)) for x in (min(xs) - corridor, max(xs) + corridor)
               for z in (min(zs) - corridor, max(zs) + corridor)]
    e0, e1 = min(c[0] for c in corners), max(c[0] for c in corners)
    n0, n1 = min(c[1] for c in corners), max(c[1] for c in corners)
    feats = []
    step = 1000
    e = math.floor(e0 / step) * step
    while e < e1:
        n = math.floor(n0 / step) * step
        while n < n1:
            t = fetch_box(e, n, e + step, n + step)
            for f in re.findall(r'<ave:GebaeudeBauwerk[ >].*?</ave:GebaeudeBauwerk>', t, re.S):
                pl = re.search(r'<gml:posList[^>]*>(.*?)</gml:posList>', f, re.S)
                if not pl:
                    continue
                v = list(map(float, pl.group(1).split()))
                g = lambda k: (re.search(rf'<ave:{k}>([^<]*)<', f) or [None, None])[1]  # noqa: E731
                feats.append((list(zip(v[0::2], v[1::2])), g('anzahlgs'), g('funktion') or ''))
            n += step
        e += step
    print(f'  cadastre: {len(feats)} footprints')
    b = data['buildings']
    F = {k: i for i, k in enumerate(b['fields'])}
    kinds = b.setdefault('kinds', [])
    if 'garage' not in kinds:
        kinds.append('garage')
    garage = kinds.index('garage')
    # (a coarse grid over the footprints' boxes)
    cell = 100
    grid = {}
    for k, (pts, _, _) in enumerate(feats):
        bx0, bx1 = min(p[0] for p in pts), max(p[0] for p in pts)
        by0, by1 = min(p[1] for p in pts), max(p[1] for p in pts)
        for gx in range(int(bx0 // cell), int(bx1 // cell) + 1):
            for gy in range(int(by0 // cell), int(by1 // cell) + 1):
                grid.setdefault((gx, gy), []).append(k)
    # Thuringian village houses, terraced ones too, have pitched roofs (OSM leaves attached rows flat)
    roofs = b['roofs']
    gable = roofs.index('gable')
    pitched = {kinds.index(k) for k in ('house', 'row') if k in kinds}
    polys = b.get('polys', {})
    boxed = 0
    for r in b['rows']:
        if r[F['kind']] in pitched:
            r[F['roof']] = gable
            r[F['type']] = b['types'].index('house')
            # (pitched roofs need a box: a near-rectangular outline becomes its box, shrunk to the same area)
            p = polys.get(str(r[F['id']]))
            if p:
                xs, zs = p[0::2], p[1::2]
                n = len(xs)
                a = abs(sum(xs[i] * zs[(i + 1) % n] - xs[(i + 1) % n] * zs[i] for i in range(n))) / 2
                fill = a / max(1e-6, r[F['w']] * r[F['d']])
                if fill >= 0.68:
                    s = min(1.0, (fill / 0.85) ** 0.5)
                    r[F['w']] = round(r[F['w']] * s, 1)
                    r[F['d']] = round(r[F['d']] * s, 1)
                    del polys[str(r[F['id']])]
                    boxed += 1
    matched = storeys = small = 0
    for r in b['rows']:
        if r[F['kind']] == garage and r[F['floors']] > 1:
            r[F['floors']], r[F['h']] = 1, 2.8
        ex, ny = utm32(*proj.inv(r[F['x']], r[F['z']]))
        for k in grid.get((int(ex // cell), int(ny // cell)), []):
            pts, gs, fn = feats[k]
            if not inside(pts, ex, ny):
                continue
            matched += 1
            if r[F['kind']] == garage:
                pass  # (a garage beside a house lies inside the house's cadastre outline: keep one storey)
            elif gs and gs.isdigit() and int(gs) > 0:
                # (a village house's top storey of three or more lies in its pitched roof: the walls stop below it)
                fl = min(6, int(gs))
                if fl >= 3 and r[F['kind']] in pitched:
                    fl -= 1
                r[F['floors']] = fl
                r[F['h']] = round(0.5 + 2.8 * fl, 1)
                storeys += 1
            if any(s in fn for s in SMALL) and 'kind' in F:
                r[F['kind']] = garage
                # (one storey: a small outline inside a bigger cadastre building keeps the shed's height)
                r[F['floors']] = 1
                r[F['h']] = 2.8
                small += 1
            break
    if cfg.get('cadastre', {}).get('lod2'):
        solids = lod2(cfg['cadastre']['lod2'])
        lgrid = {}
        for k, (pts, *_) in enumerate(solids):
            for gx in range(int(min(p[0] for p in pts) // cell), int(max(p[0] for p in pts) // cell) + 1):
                for gy in range(int(min(p[1] for p in pts) // cell), int(max(p[1] for p in pts) // cell) + 1):
                    lgrid.setdefault((gx, gy), []).append(k)
        flat = roofs.index('flat')
        hit = flats = 0
        for r in b['rows']:
            ex, ny = utm32(*proj.inv(r[F['x']], r[F['z']]))
            for k in lgrid.get((int(ex // cell), int(ny // cell)), []):
                pts, gz, eave, ridge, rt = solids[k]
                if not inside(pts, ex, ny):
                    continue
                hit += 1
                if rt == '1000':
                    r[F['roof']], h = flat, ridge - gz
                    flats += 1
                else:
                    r[F['roof']], h = gable, eave - gz
                h = max(2.4, min(40.0, h))
                r[F['h']] = round(h, 1)
                r[F['floors']] = max(1, round((h - 0.5) / 2.8))
                break
        print(f'  LoD2: {len(solids)} buildings / parts, {hit} baked buildings take their wall height ({flats} flat roofs)')
    print(f'  buildings: {len(b["rows"])}, inside a cadastre footprint {matched}, storeys set {storeys}, sheds / garages {small}, outlines boxed for pitched roofs {boxed}')
    src = 'Buildings (storeys, use): Thuringia cadastre (ALKIS), (c) GDI-Th, CC BY 4.0'
    if src not in data['meta']['sources']:
        data['meta']['sources'].append(src)
    json.dump(data, open(out, 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main()
