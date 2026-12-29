"""
The Yugo's own body out of the source model ("Yugo Koral 55" by 3DDomino, CC BY 4.0), in the drawing frame of the rally
build: metres, +x the car's left, +y up from the road, +z the nose, z = 0 at the front axle. `parts()` gives its panels, glass,
lamps and trim by part material; `Skin` is the height of the body side and of its top, for the kit that is laid on it.
"""

import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, '..')]
from gltfio import load_glb, primitives  # noqa: E402

SOURCE = 'sources/cars/yugo-rally/model-01-yugo-koral-55.glb'
WHEELBASE = 2.15  # published
SCALE = 0.210685  # the model's axles 2.15 m apart
WIDE = 1.035  # to the published width of 1.542 m
HUB = 5.0327  # the front axle in the model
DROP = 0.04  # how far the body sits lower on its springs than the model's

# The panels a rally car leaves in the workshop, by box (x is |x|): makers' badges, side rub strips, plate, sill trays,
# side lamps, bonnet grille, lamp corner strips and road wheel wells (the kit brings its own).
GONE = [
    ('Hard_rough', (0.68, 0.73), (0.45, 0.53), (-1.95, -0.28)),
    ('Chrome', (0.71, 0.74), (0.65, 0.7), (-0.31, -0.26)),
    ('Glass_Cubes_Orange', (0.71, 0.74), (0.65, 0.7), (-0.31, -0.26)),
    ('Glass_Cubes_Orange', (0, 0.52), (0.95, 1.18), (-2.61, -2.4)),
    ('Hard_rough', (0.62, 0.68), (0.19, 0.35), (-1.85, -0.3)),
    ('Hard_rough', (0, 0.67), (0.22, 0.37), (0.31, 0.52)),
    ('Hard_rough', (0.17, 0.38), (0.88, 0.94), (-0.15, 0)),
    ('Hard_rough', (0.6, 0.63), (0.52, 0.68), (0.5, 0.57)),
    ('Famous', (0, 0.026), (0.74, 0.79), (0.57, 0.62)),
    ('Famous', (0, 0.25), (0.32, 0.44), (0.64, 0.66)),
    ('Famous', (0, 0.25), (0.56, 0.71), (-2.69, -2.64)),
    ('Famous', (0, 0.75), (0.19, 0.66), (-0.34, 0.42)),
    ('Famous', (0, 0.75), (0.19, 0.59), (-2.62, -0.3)),
]
GLASS = '01_-_Default'
PAINT = '02_-_Default'


def source():
    g, b = load_glb(SOURCE)
    for name, mat, t in primitives(g, b):
        if mat in ('Tire', 'Steel', 'Hard_shiny_plastic_-_dark_grey') or 'logo' in name:
            continue
        p = np.stack([t[..., 2] * SCALE, t[..., 1] * SCALE, (-t[..., 0] - HUB) * SCALE], -1)
        lo, hi = p.reshape(-1, 3).min(0), p.reshape(-1, 3).max(0)
        ax = (0 if lo[0] < 0 < hi[0] else np.abs(p[..., 0]).min(), np.abs(p[..., 0]).max())
        if any(mat.startswith(m) and ax[0] >= x[0] and ax[1] <= x[1] and lo[1] >= y[0] and hi[1] <= y[1] and lo[2] >= z[0] and hi[2] <= z[1] for m, x, y, z in GONE):
            continue
        p[..., 0] *= WIDE
        p[..., 1] -= DROP
        yield mat, p, lo, hi


def kind(mat, lo, hi):
    """The game's part material of a source piece (its box before the drop)."""
    front, y = lo[2] > 0, (lo[1] + hi[1]) / 2
    if mat == PAINT:
        return 'body'
    if mat == GLASS:
        return 'glass'
    if mat.startswith('Hard_rough'):
        bumper = lo[1] > 0.36 and hi[1] < 0.525 and (hi[2] > 0.65 or lo[2] < -2.75 or (hi[2] - lo[2] < 0.01 and front))
        if bumper:
            return 'body'
        return 'trim'
    if mat.startswith('Glass_cubes_white'):
        return 'lens'
    if mat.startswith('Glass_Cubes_Orange'):
        return 'amber' if front else 'amberweave'
    if mat.startswith('Glass_Cubes_Red'):
        return 'tailweave'
    if mat.startswith('Glass_Cubes_Grey'):
        return 'reverselamp'
    if mat == 'Chrome_Polished':
        if abs(y - 0.93) < 0.06:
            return 'mirror'
        return 'headrim' if front else 'chrome'
    return 'trim'


def outward(pieces, step=0.006):
    """The pieces with every welded shell turned to face the viewer: the model is drawn two-sided and most of its panels face
    inwards. A shell is turned when more of it is seen from behind than from the front, over 26 views from outside."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    tris = np.concatenate(pieces)
    owner = np.repeat(np.arange(len(pieces)), [len(p) for p in pieces])
    key = np.column_stack([np.round(tris.reshape(-1, 3) * 1e5).astype(np.int64), np.repeat(owner, 3)])
    ids = np.unique(key, axis=0, return_inverse=True)[1].reshape(-1, 3)
    n = ids.max() + 1
    edges = coo_matrix((np.ones(2 * len(ids)), (ids[:, [0, 1]].ravel(), ids[:, [1, 2]].ravel())), shape=(n, n))
    shell_of = connected_components(edges, directed=False)[1][ids[:, 0]]
    normal = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    area = np.linalg.norm(normal, axis=1) / 2
    normal /= np.maximum(2 * area, 1e-15)[:, None]
    # points all over the triangles
    count = np.maximum(1, np.ceil(area / step**2 * 1.5)).astype(int)
    rng = np.random.default_rng(1)
    at = np.repeat(np.arange(len(tris)), count)
    u, v = rng.random(len(at)), rng.random(len(at))
    over = u + v > 1
    u[over], v[over] = 1 - u[over], 1 - v[over]
    t = tris[at]
    points = t[:, 0] + (t[:, 1] - t[:, 0]) * u[:, None] + (t[:, 2] - t[:, 0]) * v[:, None]
    vote = np.zeros(shell_of.max() + 1)
    for d in np.array(np.meshgrid([-1, 0, 1], [-1, 0, 1], [-1, 0, 1])).reshape(3, -1).T:
        if not d.any():
            continue
        d = d / np.linalg.norm(d)  # towards the viewer
        a = np.cross(d, [0.3, 0.9, 0.2])
        a /= np.linalg.norm(a)
        cell = np.floor(np.stack([points @ a, points @ np.cross(d, a)], 1) / (2 * step)).astype(np.int64)
        cell -= cell.min(0)
        cell = cell[:, 0] * (cell[:, 1].max() + 1) + cell[:, 1]
        depth = points @ d
        nearest = np.full(cell.max() + 1, -np.inf)
        np.maximum.at(nearest, cell, depth)
        seen = depth > nearest[cell] - 0.002
        np.add.at(vote, shell_of[at[seen]], normal[at[seen]] @ d)
    turned = vote[shell_of] < 0
    tris[turned] = tris[turned][:, ::-1]
    return np.split(tris, np.cumsum([len(p) for p in pieces])[:-1])


def parts():
    out, pieces = {}, list(source())
    for (mat, _, lo, hi), p in zip(pieces, outward([p for _, p, _, _ in pieces])):
        out.setdefault(kind(mat, lo, hi), []).append(p)
    return {k: np.concatenate(v) for k, v in out.items()}


# --- cutting ---------------------------------------------------------------------------------------------------


def split(tris, f, tol=1e-6):
    """Triangles cut along f = 0 (`f(points [n, 3]) -> [n]`): (the side f > 0, the side f < 0)."""
    tris = np.asarray(tris, float)
    if not len(tris):
        return tris, tris
    d = f(tris.reshape(-1, 3)).reshape(-1, 3)
    d[np.abs(d) < tol] = 0
    pos, neg = (d >= 0).all(1), (d <= 0).all(1)
    out = [[tris[pos]], [tris[neg & ~pos]]]
    for t, e in zip(tris[~pos & ~neg], d[~pos & ~neg]):
        for side, s in enumerate((1, -1)):
            poly = []
            for i in range(3):
                j = (i + 1) % 3
                if e[i] * s >= 0:
                    poly.append(t[i])
                if e[i] * e[j] < 0:
                    a, b, fa = 0.0, 1.0, e[i]
                    m = e[i] / (e[i] - e[j])
                    for _ in range(6):
                        q = t[i] + (t[j] - t[i]) * m
                        fm = float(f(q[None])[0])
                        if (fm > 0) == (fa > 0):
                            a = m
                        else:
                            b = m
                        m = (a + b) / 2 if abs(fm) > 1e-5 else m
                        if abs(fm) <= 1e-5:
                            break
                    poly.append(t[i] + (t[j] - t[i]) * m)
            for k in range(1, len(poly) - 1):
                out[side].append(np.array([[poly[0], poly[k], poly[k + 1]]]))
    return np.concatenate(out[0]), np.concatenate(out[1])


def refine(tris, longest, where):
    """Splits the edges longer than `longest` of the triangles near `where(centres) -> bool`, so that a round cut is round."""
    tris = np.asarray(tris, float)
    for _ in range(12):
        e = np.linalg.norm(tris - np.roll(tris, -1, 1), axis=2)
        big = (e.max(1) > longest) & where(tris)
        if not big.any():
            return tris
        t, k = tris[big], e[big].argmax(1)
        i = np.arange(len(t))
        a, b, c = t[i, k], t[i, (k + 1) % 3], t[i, (k + 2) % 3]
        m = (a + b) / 2
        tris = np.concatenate([tris[~big], np.stack([a, m, c], 1), np.stack([m, b, c], 1)])
    return tris


def across(tris, y):
    """Where the left side's panels cross the height y: [(z from, z to), ...] split at the gaps between them, and x(z)."""
    t = tris[(tris[:, :, 1].min(1) < y) & (tris[:, :, 1].max(1) > y) & (tris[..., 0].min(1) > 0.6)]
    a, b = t, np.roll(t, -1, 1)
    cut = (a[..., 1] - y) * (b[..., 1] - y) < 0
    t = cut.sum(1) == 2
    a, b = a[t][cut[t]], b[t][cut[t]]
    p = (a + (b - a) * ((y - a[:, 1]) / (b[:, 1] - a[:, 1]))[:, None]).reshape(-1, 2, 3)
    p = np.take_along_axis(p, p[..., 2].argsort(1)[..., None], 1)
    p = p[p[:, 0, 2].argsort()]
    runs = [list(p[0, :, 2])]
    for q in p[1:]:
        if q[0, 2] > runs[-1][1] + 0.001:
            runs.append(list(q[:, 2]))
        runs[-1][1] = max(runs[-1][1], q[1, 2])
    p = p.reshape(-1, 3)
    p = p[p[:, 2].argsort()]
    return [r for r in runs if r[1] - r[0] > 0.02], lambda z: np.interp(z, p[:, 2], p[:, 0])


def close_strip(body):
    """The panels are open behind the rub strips a rally car has no use for: skin over the slot, with the door gaps left in it."""
    lo, hi = 0.414, 0.482
    (r0, x0), (r1, x1) = across(body, lo), across(body, hi)
    out = []
    for a, b in r0:
        c, d = max(r1, key=lambda r: min(b, r[1]) - max(a, r[0]))
        n = max(2, int((b - a) / 0.03))
        z0, z1 = np.linspace(a, b, n), np.linspace(c, d, n)
        t = np.linspace(0, 1, 5)[:, None]
        z = z0 * (1 - t) + z1 * t
        x = (x0(z0) - 0.0002) * (1 - t) + (x1(z1) - 0.0002) * t + 0.0016 * np.sin(np.pi * t)
        p = np.stack([x, np.broadcast_to(lo + (hi - lo) * t, z.shape), z], -1)
        q = np.concatenate([np.stack([p[:-1, :-1], p[1:, 1:], p[1:, :-1]], 2), np.stack([p[:-1, :-1], p[:-1, 1:], p[1:, 1:]], 2)]).reshape(-1, 3, 3)
        k = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])[:, 0] < 0
        q[k] = q[k][:, ::-1]
        out += [q, (q * (-1, 1, 1))[:, ::-1]]
    return np.concatenate([body, *out])


def seal(tris, near=0.0016, over=0.0015, under=0.0007):
    """The source's panels meet edge to edge without sharing points, which shows as dotted hairlines: narrow strips under those seams."""
    from scipy.spatial import cKDTree

    ids = np.unique(np.round(tris.reshape(-1, 3) * 2e4).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1, 3)
    e = np.concatenate([ids[:, [0, 1]], ids[:, [1, 2]], ids[:, [2, 0]]])
    at = np.tile(np.arange(len(tris)), 3)
    corner = np.repeat([0, 1, 2], len(tris))
    _, first, count = np.unique(np.sort(e, 1), axis=0, return_index=True, return_counts=True)
    open_ = first[count == 1]
    t, i = at[open_], corner[open_]
    a, b, c = tris[t, i], tris[t, (i + 1) % 3], tris[t, (i + 2) % 3]
    length = np.linalg.norm(b - a, axis=1)
    ok = length > 1e-5
    a, b, c, length = a[ok], b[ok], c[ok], length[ok]
    n = np.cross(b - a, c - a)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    out = np.cross((b - a) / length[:, None], n)
    # points along the open edges, and for each edge how close another panel's edge runs
    k = np.maximum(2, np.ceil(length / 0.001).astype(int))
    owner = np.repeat(np.arange(len(a)), k)
    f = np.concatenate([(np.arange(m) + 0.5) / m for m in k])[:, None]
    p = a[owner] * (1 - f) + b[owner] * f
    tree = cKDTree(p)
    seam = np.zeros(len(p), bool)
    side = p + out[owner] * 0.0005
    for j, near_ones in enumerate(tree.query_ball_point(side, near)):
        o = owner[near_ones]
        seam[j] = bool(((out[o] * out[owner[j]]).sum(1) < -0.5).any())
    hit = np.bincount(owner, seam, len(a)) > 0
    a, b, n, out = a[hit], b[hit], n[hit], out[hit]
    p0, p1, p2, p3 = (q + out * w - n * under for q, w in ((a, -0.002), (b, -0.002), (b, over), (a, over)))
    strips = np.concatenate([np.stack([p0, p1, p2], 1), np.stack([p0, p2, p3], 1)])
    m = np.cross(strips[:, 1] - strips[:, 0], strips[:, 2] - strips[:, 0])
    back = (m * np.concatenate([n, n])).sum(1) < 0
    strips[back] = strips[back][:, ::-1]
    print(f'seams: {hit.sum()} edges, {np.linalg.norm(b - a, axis=1).sum() / 2:.1f} m')
    return np.concatenate([tris, strips])


# --- the skin as heights --------------------------------------------------------------------------------------


class Heights:
    """The outermost surface seen along one axis, on a 4 mm grid: value(a, b), smoothed over the panel gaps."""

    def __init__(self, tris, a, b, up, lo, hi, step=0.004):
        from scipy.ndimage import distance_transform_edt, grey_closing

        self.lo, self.step = np.array(lo, float), step
        n = np.ceil((np.array(hi) - lo) / step).astype(int) + 1
        h = np.full(n, -np.inf)
        for t in tris:
            p, w = (t[:, [a, b]] - self.lo) / step, t[:, up]
            i0, i1 = np.floor(p.min(0)).astype(int).clip(0), np.ceil(p.max(0)).astype(int)
            i1 = np.minimum(i1, n - 1)
            if (i1 < i0).any():
                continue
            u, v = np.meshgrid(np.arange(i0[0], i1[0] + 1), np.arange(i0[1], i1[1] + 1), indexing='ij')
            m = np.array([p[1] - p[0], p[2] - p[0]]).T
            det = np.linalg.det(m)
            if abs(det) < 1e-9:
                continue
            q = np.linalg.inv(m) @ np.stack([u.ravel() - p[0, 0], v.ravel() - p[0, 1]])
            ok = (q[0] > -0.01) & (q[1] > -0.01) & (q.sum(0) < 1.01)
            val = w[0] + q[0] * (w[1] - w[0]) + q[1] * (w[2] - w[0])
            uu, vv = u.ravel()[ok], v.ravel()[ok]
            h[uu, vv] = np.maximum(h[uu, vv], val[ok])
        bad = ~np.isfinite(h)
        near = distance_transform_edt(bad, return_distances=False, return_indices=True)
        h = h[tuple(near)]
        self.h = grey_closing(h, size=(5, 5))

    def __call__(self, a, b):
        from scipy.ndimage import map_coordinates

        a, b = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float))
        q = np.stack([(a - self.lo[0]) / self.step, (b - self.lo[1]) / self.step])
        return map_coordinates(self.h, q.reshape(2, -1), order=1, mode='nearest').reshape(a.shape)


class Skin:
    def __init__(self, body, glass):
        n = np.cross(body[:, 1] - body[:, 0], body[:, 2] - body[:, 0])
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        c = body.mean(1)
        bumper = (c[:, 1] < 0.485) & ((c[:, 2] > 0.4) | (c[:, 2] < -2.5))
        side = (c[:, 0] > 0.45) & ~bumper
        pane = glass[np.abs(glass.mean(1)[:, 0]) > 0.45]
        self.side = Heights(np.concatenate([body[side], pane]), 2, 1, 0, (-2.75, 0.15), (0.65, 1.38))
        self.top = Heights(np.concatenate([body[c[:, 1] > 0.6], glass]), 0, 2, 1, (-0.85, -2.75), (0.85, 0.65))

    def x(self, z, y):
        """Half width of the body side at (z, y)."""
        return self.side(z, y)

    def y(self, x, z):
        """Height of the body's top (bonnet, screens, roof) at (x, z)."""
        return self.top(x, z)
