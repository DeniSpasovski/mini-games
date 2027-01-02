"""The real roofs of Kew Gardens' Tudor houses, fitted to New York's airborne laser scan (USGS 3DEP, public domain): most
are pairs under one shared roof, which the city's 3-D model and a house-by-house fit (nyc_roofs.py) both miss.

    python scripts/realmap/nyc_buildings.py tudor scripts/realmap/jackie.json

Reads landmarks/kew-shapes.json (outlines) and which of them are Tudor houses from kew-styles.ts, writes
landmarks/tudor-roofs.json for landmarks/tudor-houses.ts. In a house's own frame u runs along the street (right, seen from
it), v from the back to the front, both from the middle of its main block; heights in metres over the ground at the
house. Each roof is the highest of up to three ridges:
  front  one along the street      R, slope, at v (hip = the slope of its ends and the ridge's two ends, if hipped)
  stem   one from there to the back R, slope, at u (hip as above)
  gables one or two to the street   R, slope, at +-u; `through` = they run on to the back
and the low wings round the main block as boxes with their own height.
"""

import json
import os
import re
from multiprocessing import Pool

import numpy as np
from scipy.optimize import differential_evolution
from shapely import contains_xy
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

from nyc_roofs import scan_points, houses

GRID = 0.25
LOW = -9.0
# The roofs tried, simplest first: F front ridge, S stem, G gables, T gables running through, H hipped ends.
KINDS = ('F', 'S', 'FH', 'SH', 'FS', 'FG', 'FSG', 'FT')


def read(m):
    """{bin: outline}, {bin: bearing of its street side} of the Tudor houses."""
    shapes = {s['bin']: s for s in json.load(open(os.path.join(m.folder, 'landmarks/kew-shapes.json')))}
    text = open(os.path.join(m.folder, 'landmarks/kew-styles.ts')).read()
    facing = {}
    for g in re.finditer(r'(\d{7}): (TUDOR|\{ \.\.\.TUDOR[^}]*\})', text):
        front = re.search(r'front: (\d+)', g[2])
        facing[int(g[1])] = int(front[1]) if front else 135
    feet = {b: Polygon(np.array(shapes[b]['foot']).reshape(-1, 3)[:, :2]).buffer(0) for b in facing}
    return feet, facing


def groups(feet):
    """Houses that touch, as one building."""
    left, out = set(feet), []
    while left:
        group = [left.pop()]
        for a in group:
            near = {b for b in left if feet[a].distance(feet[b]) < 0.4}
            group += sorted(near)
            left -= near
        out.append(sorted(group))
    return sorted(out)


def blocks(shape, W, D):
    """The outline as rectangles (u0, v0, u1, v1), largest first: the main block, then its wings."""
    nu, nv = int(np.ceil(W / GRID)), int(np.ceil(D / GRID))
    gu, gv = np.meshgrid((np.arange(nu) + 0.5) * W / nu - W / 2, (np.arange(nv) + 0.5) * D / nv - D / 2)
    mask = contains_xy(shape, gu, gv)
    out = []
    while len(out) < 6:
        best, high = (0,), np.zeros(nu, int)
        for j in range(nv):
            high = np.where(mask[j], high + 1, 0)
            for i in range(nu):
                least = nv
                for k in range(i, nu):
                    least = min(least, high[k])
                    if not least:
                        break
                    if least * (k - i + 1) > best[0]:
                        best = (least * (k - i + 1), i, j - least + 1, k + 1, j + 1)
        if best[0] * W / nu * D / nv < 3:
            break
        _, i0, j0, i1, j1 = best
        mask[j0:j1, i0:i1] = False
        out.append((i0 * W / nu - W / 2, j0 * D / nv - D / 2, i1 * W / nu - W / 2, j1 * D / nv - D / 2))
    return out


def heights(kind, x, u, v):
    h, i, at = np.full(len(u), LOW), 0, 99.0
    if 'F' in kind:
        R, k, at = x[:3]
        h, i = R - k * np.abs(v - at), 3
        if 'H' in kind and 'S' not in kind:
            k2, left, right = x[3:6]
            h, i = np.minimum(h, np.minimum(R - k2 * (left - u), R - k2 * (u - right))), 6
    if 'S' in kind:
        R, k, c = x[i : i + 3]
        i += 3
        s = R - k * np.abs(u - c)
        if 'H' in kind:
            k2, back, front = x[i : i + 3]
            i += 3
            s = np.minimum(s, np.minimum(R - k2 * (back - v), R - k2 * (v - front)))
        h = np.maximum(h, np.where(v < at, s, LOW))
    if 'G' in kind or 'T' in kind:
        c, R, k = x[i : i + 3]
        i += 3
        g = R - k * np.abs(np.abs(u) - c)
        h = np.maximum(h, g if 'T' in kind else np.where(v > at, g, LOW))
    return np.maximum(h, x[-1])


def fit(job):
    kind, u, v, h, W, D = job
    top = float(np.percentile(h, 99)) + 0.6
    ridge, slope = (top - 3.5, top), (0.25, 2.0)
    L = D if 'S' in kind else W
    b = []
    if 'F' in kind:
        b += [ridge, slope, (-D / 2 + 1, D / 2 - 1)]
    if 'S' in kind:
        b += [ridge, slope, (-0.6, 0.6)]
    if 'H' in kind:
        b += [slope, *((-L / 2, 0), (0, L / 2))]
    if 'G' in kind or 'T' in kind:
        b += [(0, W * 0.4), ridge, slope]
    b += [(2, 5)]

    def miss(x):
        return float(np.mean(np.minimum(np.abs(heights(kind, x, u, v) - h), 1.2)))

    r = differential_evolution(miss, b, seed=1, maxiter=200, popsize=12, tol=1e-6)
    return kind, r.fun, r.x, float(np.mean(np.abs(heights(kind, r.x, u, v) - h) < 0.4))


def tudor(m):
    feet, facing = read(m)
    points = scan_points(m, houses(m))
    datum = m.cfg['survey']['datum']
    jobs, made = [], []
    for g in groups(feet):
        if len(g) > 2:
            continue  # (the Burns Street row: a flat roof behind tiled slopes, told apart in tudor-houses.ts)
        joined = unary_union([feet[b].buffer(0.25, join_style='mitre') for b in g]).buffer(-0.25, join_style='mitre')
        joined = max(getattr(joined, 'geoms', [joined]), key=lambda p: p.area)
        want = np.radians(facing[g[0]])
        edge = np.diff(np.array(joined.minimum_rotated_rectangle.exterior.coords), axis=0)[:2]
        edge /= np.linalg.norm(edge, axis=1)[:, None]
        n = max([*edge, *-edge], key=lambda e: e @ [np.sin(want), -np.cos(want)])
        frame = np.array([[n[1], -n[0]], n]).T  # u = right, seen from the street; v = towards it
        ring = np.array(joined.exterior.coords) @ frame
        middle = (ring.min(0) + ring.max(0)) / 2
        plan = blocks(Polygon(ring - middle), *np.ptp(ring, axis=0))
        main = plan[0]
        # (everything from the middle of the main block)
        shift = np.array([(main[0] + main[2]) / 2, (main[1] + main[3]) / 2])
        plan = [(a - shift[0], b - shift[1], c - shift[0], d - shift[1]) for a, b, c, d in plan]
        centre = frame @ (middle + shift)
        W, D = plan[0][2] - plan[0][0], plan[0][3] - plan[0][1]
        q = points[np.hypot(*(points[:, :2] - centre).T) < 30]
        ground = float(np.percentile(q[(q[:, 3] == 2) & contains_xy(joined.buffer(4), q[:, 0], q[:, 1]), 2], 20))
        q = q[(q[:, 3] != 2) & (q[:, 2] > ground + 2)]
        p = (q[:, :2] - centre) @ frame
        u, v, h = p[:, 0], p[:, 1], q[:, 2] - ground
        wings = []
        for w in plan[1:]:
            on = contains_xy(box(*w).buffer(-0.2), u, v)
            if on.sum() >= 4:
                wings.append([round(float(x), 2) for x in (*w, np.percentile(h[on], 60))])
        on = contains_xy(box(*plan[0]).buffer(-0.15), u, v)
        made.append(
            {
                'bins': g,
                'x': round(float(centre[0]), 2),
                'z': round(float(centre[1]), 2),
                'front': round(float(np.degrees(np.arctan2(n[0], -n[1])) % 360), 1),
                'ground': round(ground - datum, 2),
                'w': round(W, 2),
                'd': round(D, 2),
                'wings': wings,
            }
        )
        jobs.append([(k, u[on], v[on], h[on], W, D) for k in (('S', 'SH') if W < 9 else KINDS)])
    with Pool() as pool:
        fits = pool.map(fit, [j for g in jobs for j in g], chunksize=1)
    for at, (house, group) in enumerate(zip(made, jobs)):
        mine, fits = fits[: len(group)], fits[len(group) :]
        least = min(f[1] for f in mine)
        # (a further ridge has to earn its place)
        kind, miss, x, on = next(f for f in mine if f[1] <= least + 0.035)
        x = [round(float(k), 2) for k in x]
        house['fits'] = round(on, 2)
        i = 0
        if 'F' in kind:
            house['front_ridge'], i = x[:3], 3
            if 'H' in kind and 'S' not in kind:
                house['hip'], i = x[3:6], 6
        if 'S' in kind:
            house['stem'] = x[i : i + 3]
            i += 3
            if 'H' in kind:
                house['hip'] = x[i : i + 3]
                i += 3
        if 'G' in kind or 'T' in kind:
            house['gables'] = x[i : i + 3]
            house['through'] = 'T' in kind
        if on < 0.6:
            # Trees over it (a garage): a plain low roof.
            house = {k: v for k, v in house.items() if k not in ('front_ridge', 'hip', 'gables', 'through')}
            house['stem'] = [4.6, 0.6, 0]
            made[at] = house
        print(f"  {house['bins']} {kind} {on:.0%} within 0.4 m (off {miss:.2f} m)")
    path = os.path.join(m.folder, 'landmarks/tudor-roofs.json')
    with open(path, 'w') as fh:
        fh.write('[\n' + ',\n'.join(json.dumps(h) for h in made) + '\n]\n')
    print(f'  -> {path}')
