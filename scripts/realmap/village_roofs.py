"""
The real roofs of a map's one-off houses, measured on the state's airborne laser scan (Thuringia, CC BY 4.0
"(c) GDI-Th", about 40 points / m2): the LoD2 models know a plain gable or flat roof for nearly every house, so this fits
each house its pitch and ridge, hips and half-hips, dormers and chimneys, and writes the ones the LoD2 has wrong.

    pip install laspy lazrs scipy shapely
    python scripts/realmap/village_roofs.py scripts/realmap/glasbach.json [id ...]

Run after lod2_village.py (reads its lod2.json). Config `village.scan`: glob of the laser scan tiles (zips from
https://opengeodata.thueringen.de, hoehendaten/LAS/las_2020-2025) under the checkout; `village.roofs`: the output;
`village.merge`: lists of LoD2 ids that stand under one roof (the first takes the others over); `village.keep`: ids left
as the LoD2 has them; `village.axis`: which way a ridge runs where the scan leaves it open (0 along the footprint's long
side, 1 across); `village.strip`: the stretch [u0, u1] of the ridge
that shows the main roof where dormers cover the rest; `village.rings`: a house drawn by hand
from the scan, one or more {roof, walls} outlines [x, z] (walls: where they stand back from the roof's edge);
`village.kick`: the slope of the flatter last tiles along the eaves. The points near the houses are cached next to the tiles. Ids on the command line only print fits.
"""

import glob
import json
import math
import os
import sys
import zipfile
from itertools import repeat
from multiprocessing import Pool

import numpy as np
from scipy import ndimage
from scipy.optimize import least_squares
from shapely.geometry import MultiPolygon, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake import ROOT, Proj  # noqa: E402
from cadastre_th import utm32  # noqa: E402

CELL = 0.2
# A roof point is on a plane within this (m); the scan is good to a few cm.
ON = 0.12
# LoD2 roofs that already fit this share of their points stay as they are.
GOOD = 0.93
# How far inside the wall (m) a kicked eave starts.
KICK = 0.25


def village_points(tiles, buildings, proj):
    """Every scan point within 3 m of a building, as UTM (e, n, elevation)."""
    cache = os.path.join(os.path.dirname(tiles[0]), 'village-points.npy')
    if os.path.exists(cache):
        return np.load(cache)
    import laspy

    boxes = []
    for b in buildings:
        c = np.array([utm32(*proj.inv(x, z)) for x, z in b['ground']])
        boxes.append((*(c.min(0) - 3), *(c.max(0) + 3)))
    out = []
    for t in tiles:
        z = zipfile.ZipFile(t)
        name = next(n for n in z.namelist() if n.endswith('.laz'))
        with z.open(name) as f, laspy.open(f) as r:
            e0, n0 = np.floor(r.header.mins[:2])
            size = np.ceil(r.header.maxs[:2] - [e0, n0]).astype(int) + 1
            near = np.zeros(size * 2, bool)
            for a, b, c, d in boxes:
                i, j, k, m = (np.array([a - e0, b - n0, c - e0, d - n0]) * 2).astype(int)
                if k > 0 and m > 0:
                    near[max(i, 0) : k, max(j, 0) : m] = True
            for p in r.chunk_iterator(4_000_000):
                e, n = np.asarray(p.x), np.asarray(p.y)
                ok = near[((e - e0) * 2).astype(int), ((n - n0) * 2).astype(int)]
                ok &= np.asarray(p.classification) != 2
                out.append(np.stack([e[ok], n[ok], np.asarray(p.z)[ok]], 1))
    pts = np.concatenate(out)
    np.save(cache, pts)
    return pts


def to_world(proj, x, z):
    """UTM -> world near (x, z): straight over a house."""
    o = np.array(utm32(*proj.inv(x, z)))
    a = np.array(utm32(*proj.inv(x + 20, z))) - o
    b = np.array(utm32(*proj.inv(x, z + 20))) - o
    m = np.linalg.inv(np.array([a, b]).T / 20)
    return lambda en: (en - o) @ m.T + [x, z]


def height_on(ring, xz):
    """Height of a LoD2 roof ring's plane at points."""
    q = np.array(ring)
    c = q.mean(0)
    n = np.linalg.svd(q - c)[2][2]
    if abs(n[2]) < 0.2:
        return None
    return c[2] - ((xz[:, 0] - c[0]) * n[0] + (xz[:, 1] - c[1]) * n[1]) / n[2]


def inside(poly, xz):
    from shapely import contains_xy

    return contains_xy(poly, xz[:, 0], xz[:, 1])


class Frame:
    """A house's own axes: u along the ridge, v across it, from the middle of its footprint."""

    def __init__(self, poly, turn):
        r = np.array(poly.minimum_rotated_rectangle.exterior.coords)[:4]
        a = r[1] - r[0]
        if np.hypot(*a) < np.hypot(*(r[2] - r[1])):
            a = r[2] - r[1]
        a = a / np.hypot(*a)
        self.a = np.array([-a[1], a[0]]) if turn else a
        self.b = np.array([-self.a[1], self.a[0]])
        self.o = r.mean(0)
        self.poly = Polygon([self.uv(np.array(p)) for p in poly.exterior.coords[:-1]])
        self.u0, self.v0, self.u1, self.v1 = self.poly.bounds

    def uv(self, p):
        d = np.asarray(p) - self.o
        return np.stack([d @ self.a, d @ self.b], -1)

    def xz(self, u, v):
        return self.o + self.a * u + self.b * v


class Roof:
    """min(two slopes off a ridge, up to two hips): planes as z = c + p u + q v."""

    def __init__(self, f, x, hips):
        h, r, l, s = x[:4]
        self.planes = [(h - l * r, 0.0, l), (h + s * r, 0.0, -s)]
        self.ridge = r
        i = 4
        for end in hips:
            e, k = x[i : i + 2]
            i += 2
            self.planes.append((e - k * f.u0, k, 0.0) if end == 0 else (e + k * f.u1, -k, 0.0))

    def at(self, u, v):
        return np.min([c + p * u + q * v for c, p, q in self.planes], 0)


def score(r):
    """Share of the points on the roof, less those under it (dormers and trees only stand above it)."""
    return np.mean(np.abs(r) < ON) - 0.7 * np.mean(r < -0.25)


def fits(f, u, v, y, hips, starts):
    """The different roofs the starts settle on, best first."""
    lo = [y.min() - 1, f.v0 - 6, -0.3, -0.3] + [y.min() - 2, 0.25] * len(hips)
    hi = [y.max() + 3, f.v1 + 6, 1.8, 1.8] + [y.max() + 3, 3] * len(hips)

    def res(x):
        d = y - Roof(f, x, hips).at(u, v)
        return np.where(d < 0, d * 1.6, d)

    found = []
    for x0 in starts:
        x0 = np.clip(x0, np.array(lo) + 1e-3, np.array(hi) - 1e-3)
        s = least_squares(res, x0, bounds=(lo, hi), loss='cauchy', f_scale=0.07, max_nfev=40)
        found.append((score(y - Roof(f, s.x, hips).at(u, v)), s.x))
    found.sort(key=lambda t: -t[0])
    out = []
    for k, x in found:
        if all(np.abs(x[:4] - o[:4]).max() > 0.12 for _, o in out):
            out.append((k, x))
    return out


def best_roof(poly, xz, y, axis=None, strip=None):
    """The roof with its hips and dormers that the most points lie on."""
    best = None
    every = np.random.default_rng(1).permutation(len(y))
    for turn in (0, 1) if axis is None else (axis,):
        f = Frame(poly, turn)
        u, v = f.uv(xz).T
        pick = every if strip is None else every[(u[every] > strip[0]) & (u[every] < strip[1])]
        pick = pick[:700]
        top = np.percentile(y, 97)
        starts = [
            [top, m, a, b]
            for m in (f.v0 * 0.3, 0, f.v1 * 0.3)
            for a, b in ((0.15, 0.15), (0.5, 0.5), (0.9, 0.9), (1.3, 1.3))
        ]
        starts += [[top, f.v1 + 1, 0.15, 0.5], [top, f.v0 - 1, 0.5, 0.15]]
        for k, x in fits(f, u[pick], v[pick], y[pick], [], starts)[:8]:
            hips = []
            for end in (0, 1):
                tries = [np.concatenate([x, [x[0] - d, s]]) for d, s in ((1.2, 0.9), (2.5, 0.9), (3.5, 1.2), (0.6, 0.5))]
                k2, x2 = fits(f, u[pick], v[pick], y[pick], hips + [end], tries)[0]
                if k2 - k > max(0.012, 0.8 / poly.area):
                    k, x, hips = k2, x2, hips + [end]
            roof = Roof(f, x, hips)
            dormers = dormers_of(f, roof, u, v, y)
            r = y - envelope(f, roof, dormers, u, v)
            full = score(r) - 0.012 * (len(hips) + len(dormers)) - 0.04 * turn
            if best is None or full > best[0]:
                best = (full, f, x, hips, roof, dormers)
    return best[1:]


def dormers_of(f, roof, u, v, y):
    """Planes standing out of the roof, each on a rectangle: a shed (one slope) or gabled dormer; and the chimneys."""
    nu, nv = int((f.u1 - f.u0) / CELL) + 1, int((f.v1 - f.v0) / CELL) + 1
    i, j = ((u - f.u0) / CELL).astype(int), ((v - f.v0) / CELL).astype(int)
    r = y - roof.at(u, v)
    n = np.zeros((nu, nv))
    np.add.at(n, (i, j), 1)
    up = np.zeros((nu, nv))
    np.add.at(up, (i, j), r > 0.22)
    mask = (up > n * 0.5) & (n > 0)
    dormers, stacks = [], []
    for side in (-1, 1):
        half = np.zeros_like(mask)
        vs = f.v0 + (np.arange(nv) + 0.5) * CELL
        half[:, (vs - roof.ridge) * side > 0] = True
        lab, count = ndimage.label(ndimage.binary_closing(mask & half) & half)
        for c in range(1, count + 1):
            here = (lab[i, j] == c) & (r > 0.15)
            area = (lab == c).sum() * CELL * CELL
            if area < 1.4 or here.sum() < 25:
                continue
            uu, vv, yy = u[here], v[here], y[here]
            a, b = np.percentile(uu, [1.5, 98.5])
            t = (vv - roof.ridge) * side
            front = np.percentile(t, 98.5)
            shed = least_squares(
                lambda x: yy - x[0] + x[1] * t, [np.median(yy), 0.2], loss='cauchy', f_scale=0.05
            ).x
            on = np.mean(np.abs(yy - shed[0] + shed[1] * t) < ON)
            mid = (a + b) / 2
            gable = least_squares(
                lambda x: yy - x[0] + x[1] * np.abs(uu - x[2]), [yy.max(), 0.6, mid], loss='cauchy', f_scale=0.05
            ).x
            on2 = np.mean(np.abs(yy - gable[0] + gable[1] * np.abs(uu - gable[2])) < ON)
            slope = -roof.planes[0 if side < 0 else 1][2] * side
            if max(on, on2) < 0.62 or b - a < 0.9:
                continue
            kind = 'gable' if on2 > on + 0.12 and gable[1] > 0.2 and a < gable[2] < b else 'shed'
            if kind == 'shed' and shed[1] > abs(slope) + 0.02:
                continue
            t0, t1 = sorted((roof.ridge + 0.3 * side, roof.ridge + front * side))
            whole = box(a, t0, b, t1)
            if whole.intersection(f.poly).area < 0.92 * whole.area:
                continue
            dormers.append(
                dict(kind=kind, side=side, a=a - 0.05, b=b + 0.05, front=front + 0.05, x=shed if kind == 'shed' else gable,
                     on=max(on, on2), area=area)
            )
    return dormers


def envelope(f, roof, dormers, u, v):
    h = roof.at(u, v)
    for d in dormers:
        t = (v - roof.ridge) * d['side']
        k = (u > d['a']) & (u < d['b']) & (t > 0) & (t < d['front'])
        z = d['x'][0] - d['x'][1] * (t if d['kind'] == 'shed' else np.abs(u - d['x'][2]))
        h = np.where(k, np.maximum(h, z), h)
    return h


def chimneys_of(f, roof, dormers, u, v, y, whole):
    r = y - envelope(f, roof, dormers, u, v)
    nu, nv = int((f.u1 - f.u0) / 0.15) + 1, int((f.v1 - f.v0) / 0.15) + 1
    i, j = ((u - f.u0) / 0.15).astype(int), ((v - f.v0) / 0.15).astype(int)
    m = np.zeros((nu, nv), bool)
    m[i[r > 0.3], j[r > 0.3]] = True
    lab, count = ndimage.label(ndimage.binary_closing(np.pad(m, 2)))
    lab = lab[2:-2, 2:-2]
    out = []
    inner = Polygon([f.uv(np.array(p)) for p in whole.exterior.coords[:-1]]).buffer(-0.5)
    for c in range(1, count + 1):
        k = (lab[i, j] == c) & (r > 0.3)
        if k.sum() < 5:
            continue
        su, sv = np.ptp(np.percentile(u[k], [4, 96])), np.ptp(np.percentile(v[k], [4, 96]))
        top = np.percentile(r[k], 85)
        if not (0.2 < max(su, sv) < 1.7 and top > 0.45 and top < 3):
            continue
        cu, cv = np.median(u[k]), np.median(v[k])
        if not inner.contains(Point(cu, cv)) or abs(cv - roof.ridge) > 2.8:
            continue
        out.append((top, cu, cv, float(np.percentile(y[k], 85)), max(0.4, min(1.3, su + 0.1)), max(0.4, min(1, sv + 0.1))))
    out.sort(reverse=True)
    return out[:2]


# ------------------------------------------------------------------------------------------------------ surfaces


def polys(g):
    if g.is_empty:
        return []
    gs = g.geoms if isinstance(g, MultiPolygon) or g.geom_type == 'GeometryCollection' else [g]
    return [p for p in gs if p.geom_type == 'Polygon' and p.area > 0.05]


def below(plane, other, size=200):
    """The half plane where `plane` lies under `other`."""
    c, p, q = (a - b for a, b in zip(other, plane))
    l = math.hypot(p, q)
    if l < 1e-6:
        return box(-size, -size, size, size) if c >= 0 else Polygon()
    n = np.array([p, q]) / l
    o = -n * c / l
    t = np.array([-n[1], n[0]])
    return Polygon([o + t * size, o - t * size, o - t * size + n * size * 2, o + t * size + n * size * 2])


def surfaces(f, roof, dormers, base, walled, kick):
    P = roof.planes
    height = lambda pl, p: pl[0] + pl[1] * p[0] + pl[2] * p[1]

    def out(pts):
        # [x, z, y]
        return [[round(float(c), 2) for c in (*f.xz(p[0], p[1]), p[2])] for p in pts]

    def lift(poly, plane):
        ring = list(poly.simplify(0.01).exterior.coords)[:-1]
        return out([(p[0], p[1], height(plane, p)) for p in ring])

    roofs = []
    for i, a in enumerate(P):
        g = f.poly
        for j, b in enumerate(P):
            if j != i:
                g = g.intersection(below(a, b))
        if kick and i < 2:
            # The last tiles over the eaves lie flatter: a strip turned up along its inner edge.
            side = -1 if i == 0 else 1
            cut = (f.v0 if i == 0 else f.v1) - side * KICK
            strip = box(-99, min(cut, cut + side * 99), 99, max(cut, cut + side * 99))
            flat = (a[0] + (a[2] + side * kick) * cut, a[1], -side * kick)
            roofs += [lift(p, flat) for p in polys(g.intersection(strip))]
            g = g.difference(strip)
        roofs += [lift(p, a) for p in polys(g)]
    walls, facing = [], []
    ring = list(orient(walled).exterior.coords)
    for p, q in zip(ring, ring[1:]):
        p, q = np.array(p), np.array(q)
        length = np.hypot(*(q - p))
        if length < 0.05:
            continue
        ts = {0.0, 1.0}
        for i, a in enumerate(P):
            for b in P[i + 1 :]:
                d0, d1 = height(a, p) - height(b, p), height(a, q) - height(b, q)
                if d0 * d1 < 0:
                    ts.add(d0 / (d0 - d1))
        top = []
        for t in sorted(ts):
            m = p + (q - p) * t
            top.append((m[0], m[1], float(roof.at(m[0], m[1]))))
        # (a break the roof does not turn at is no corner)
        keep = [top[0]]
        for a, b, c in zip(top, top[1:], top[2:]):
            la, lc = np.hypot(b[0] - a[0], b[1] - a[1]), np.hypot(c[0] - b[0], c[1] - b[1])
            if la > 1e-3 and lc > 1e-3 and abs((b[2] - a[2]) / la - (c[2] - b[2]) / lc) > 0.02:
                keep.append(b)
        keep.append(top[-1])
        walls.append(out(keep + [(q[0], q[1], base), (p[0], p[1], base)]))
        d = (q - p) / length
        facing.append([round(float(c), 3) for c in f.a * d[1] - f.b * d[0]])

    made = []
    for d in dormers:
        s, r = d['side'], roof.ridge
        x = d['x']
        slope = P[0 if s < 0 else 1]
        edge = (f.v1 - r) if s > 0 else (r - f.v0)
        front = d['front']
        # Flush with the wall below where it is nearly there.
        flush = front > edge - 0.45
        if flush:
            front = edge
        vf = r + s * front
        main = lambda u, v: height(slope, (u, v))
        yf = lambda u: x[0] - x[1] * (front if d['kind'] == 'shed' else abs(u - x[2]))
        a, b = d['a'], d['b']
        # Where the dormer's roof runs back into the main one.
        if d['kind'] == 'shed':
            pl = [(x[0] + x[1] * r * s, 0.0, -x[1] * s)]
            tops = [a, b]
        else:
            pl = [(x[0] - x[1] * x[2], x[1], 0.0), (x[0] + x[1] * x[2], -x[1], 0.0)]
            tops = [a, x[2], b]
        rect = box(a, min(r, vf), b, max(r, vf))
        faces = []
        for i, c in enumerate(pl):
            g = rect.intersection(below(slope, c))
            if len(pl) == 2:
                g = g.intersection(below(c, pl[1 - i]))
            faces += [lift(p, c) for p in polys(g)]
        if not faces or min(yf(a), yf(b)) - main(a, vf) < 0.25:
            continue
        foot = [(b, vf, main(b, vf)), (a, vf, main(a, vf))]
        cheeks = []
        for e in (a, b):
            # (up the slope from the front to where the two roofs meet)
            back = None
            for t in np.linspace(front, 0, 80):
                if main(e, r + s * t) > (x[0] - x[1] * (t if d['kind'] == 'shed' else abs(e - x[2]))):
                    back = t
                    break
            vb = r + s * (back or 0)
            cheeks.append(out([(e, vf, main(e, vf)), (e, vf, yf(e)), (e, vb, yf(e) if d['kind'] == 'gable' else
                                x[0] - x[1] * (back or 0)), *([(e, vb, main(e, vb))] if back is None else [])]))
        made.append(dict(roofs=faces, front=out([(u, vf, yf(u)) for u in tops] + foot), cheeks=cheeks, flush=bool(flush)))
    return walls, facing, roofs, made


def measure(parts, near, cfg):
    """One house: a report line and its entry of the output."""
    V = cfg['village']
    b = parts[0]
    given = V.get('rings', {}).get(b['id'])
    if given:
        pieces = [(Polygon(g['roof']), Polygon(g.get('walls', g['roof']))) for g in given]
    elif len(parts) > 1:
        poly = unary_union([Polygon(p['ground']).buffer(0.05) for p in parts]).minimum_rotated_rectangle.buffer(-0.05)
        pieces = [(poly, poly)]
    else:
        pieces = [(Polygon(b['ground']),) * 2]
    if not given and sum(p.area for p, _ in pieces) < 12:
        return None, None
    base = round(min(p[2] for q in parts for w in q['walls'] for p in w), 2)
    all_xz = to_world(Proj(*cfg['origin']), b['x'], b['z'])(near[:, :2])
    all_y = near[:, 2] - V['heightOffset']
    entry = dict(walls=[], facing=[], roofs=[], dormers=[], chimneys=[])
    was, now, count, notes = 0, 0, 0, []
    whole = unary_union([p.buffer(0.03) for p, _ in pieces]).buffer(-0.03)
    for poly, walled in pieces:
        k = inside(poly.buffer(-0.12), all_xz) & (all_y > base + 1.2)
        xz, y = all_xz[k], all_y[k]
        if len(y) < poly.area * 3:
            return (b['id'], b['s'], 'few points'), None
        # What the LoD2 gets right.
        old = np.full(len(y), np.nan)
        for r in (r for p in parts for r in p['roofs']):
            h = height_on(r, xz)
            if h is not None:
                q = inside(Polygon([v[:2] for v in r]).buffer(0.02), xz)
                old[q] = h[q]
        f, x, hips, roof, dormers = best_roof(poly, xz, y, V.get('axis', {}).get(b['id']), V.get('strip', {}).get(b['id']))
        u, v = f.uv(xz).T
        was += np.sum(np.abs(y - old) < 0.2)
        now += np.sum(np.abs(y - envelope(f, roof, dormers, u, v)) < 0.2)
        count += len(y)
        stacks = chimneys_of(f, roof, dormers, u, v, y, whole)
        around = Polygon([f.uv(np.array(p)) for p in walled.exterior.coords[:-1]])
        walls, facing, roofs, made = surfaces(f, roof, dormers, base, around, V.get('kick', {}).get(b['id']))
        entry['walls'] += walls
        entry['facing'] += facing
        entry['roofs'] += roofs
        entry['dormers'] += made
        entry['chimneys'] += [
            [round(float(c), 2) for c in (*f.xz(cu, cv), top, su, sv, math.atan2(f.a[1], f.a[0]))]
            for _, cu, cv, top, su, sv in stacks
        ]
        notes.append(f'slopes {x[2]:.2f} {x[3]:.2f} hips {hips} dormers {len(made)} chimneys {len(stacks)}')
    was, now = was / count, now / count
    hand = given or len(parts) > 1
    use = hand or (now > 0.7 and now > was + 0.04 and was < GOOD)
    line = (b['id'], b['s'], b['d'], f'lod2 {was:.2f} fit {now:.2f}', 'USE' if use else 'keep', *notes)
    if hand:
        foot = unary_union([p.buffer(0.03) for _, p in pieces]).buffer(-0.03)
        for key, shape in (('ground', foot), ('eaves', whole)):
            entry[key] = [[round(float(c), 2) for c in p] for p in list(shape.simplify(0.05).exterior.coords)[:-1]]
        entry['over'] = [p['id'] for p in parts[1:]]
    if not use:
        entry = dict(chimneys=entry['chimneys'])
    if now < 0.6:
        entry.pop('chimneys')
    elif not entry.get('dormers'):
        entry.pop('dormers', None)
    return line, entry


def main():
    cfg = json.load(open(sys.argv[1]))
    only = sys.argv[2:]
    V = cfg['village']
    doc = json.load(open(os.path.join(ROOT, V['out'])))
    proj = Proj(*cfg['origin'])
    tiles = sorted(glob.glob(os.path.join(ROOT, V['scan'])))
    if not tiles:
        sys.exit(f"no laser scan tiles at {V['scan']}")
    scan = village_points(tiles, doc['buildings'], proj)
    by_id = {b['id']: b for b in doc['buildings']}
    merged = {ids[0]: ids for ids in V.get('merge', [])}
    taken = {i for ids in V.get('merge', []) for i in ids[1:]}
    todo = [
        [by_id[i] for i in merged.get(b['id'], [b['id']])]
        for b in doc['buildings']
        if b['id'] not in taken and b['id'] not in V.get('keep', []) and (not only or b['id'] in only)
    ]
    near = []
    for parts in todo:
        c = np.array(utm32(*proj.inv(parts[0]['x'], parts[0]['z'])))
        near.append(scan[(np.abs(scan[:, 0] - c[0]) < 30) & (np.abs(scan[:, 1] - c[1]) < 30)])
    result, report = {}, []
    with Pool() as pool:
        for parts, (line, entry) in zip(todo, pool.starmap(measure, zip(todo, near, repeat(cfg)), chunksize=1)):
            if line:
                report.append(line)
            if entry:
                result[parts[0]['id']] = entry
    for line in report:
        print(*line)
    if only:
        return
    out = dict(
        source='Fitted to the Thuringia airborne laser scan 2020-2025, (c) GDI-Th, CC BY 4.0; scripts/realmap/village_roofs.py',
        roofs=result,
    )
    path = os.path.join(ROOT, V['roofs'])
    with open(path, 'w') as fp:
        json.dump(out, fp, separators=(',', ':'))
    print(f"  {sum('roofs' in r for r in result.values())} roofs, {sum(len(r.get('dormers', [])) for r in result.values())} "
          f"dormers, {sum(len(r.get('chimneys', [])) for r in result.values())} chimneys, {os.path.getsize(path) // 1024} KB")


if __name__ == '__main__':
    main()
