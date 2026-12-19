"""
Small signed-distance modelling kit for a hand-built car body (used by build.py next to it).

A body is a set of volumes on one voxel grid: each volume is a distance-like field (negative inside), volumes are joined
with a smooth union and openings are cut with a smooth subtraction, so every edge gets a small fillet instead of a
stair-stepped crease. Every voxel remembers which volume / cut shaped it (its label = the part material of the faces
there). `Scene.surface()` runs marching cubes, `labelled()` splits the result along the part borders; `ortho()` draws a shaded view straight
from the voxels for checking a silhouette against a drawing.

Axes: x = left, y = up, z = forward (metres). Arrays are indexed [z, y, x].
"""

import struct

import numpy as np
from scipy.interpolate import PchipInterpolator
from skimage import measure


def prof(*pts):
    """Smooth monotone curve through (z, value) points; held constant outside them."""
    pts = sorted(pts)
    zs = np.array([p[0] for p in pts], float)
    vs = np.array([p[1] for p in pts], float)
    f = PchipInterpolator(zs, vs)
    return lambda q: f(np.clip(q, zs[0], zs[-1])).astype(np.float32)


def lin(*pts):
    """Straight segments through (z, value) points; held constant outside them."""
    pts = sorted(pts)
    zs = np.array([p[0] for p in pts], float)
    vs = np.array([p[1] for p in pts], float)
    return lambda q: np.interp(q, zs, vs).astype(np.float32)


def smax(a, b, k):
    """Smooth maximum (intersection of two fields) with a fillet of about k metres."""
    if k <= 0:
        return np.maximum(a, b)
    h = np.clip(0.5 + 0.5 * (a - b) / k, 0, 1)
    return b + (a - b) * h + k * h * (1 - h)


def smin(a, b, k):
    return -smax(-a, -b, k)


def inter(k, *fields):
    """Smooth intersection of several fields (each negative inside)."""
    out = fields[0]
    for f in fields[1:]:
        out = smax(out, f, k)
    return out


def slab(v, lo, hi):
    """Negative where lo < v < hi."""
    return np.maximum(lo - v, v - hi)


class Grid:
    def __init__(self, half_width, y_range, z_range, cell):
        self.cell = cell
        n = int(np.ceil(half_width / cell))
        self.xs = (np.arange(-n, n + 1) * cell).astype(np.float32)
        self.ys = np.arange(y_range[0], y_range[1] + cell / 2, cell).astype(np.float32)
        self.zs = np.arange(z_range[0], z_range[1] + cell / 2, cell).astype(np.float32)
        self.X = self.xs[None, None, :]
        self.Y = self.ys[None, :, None]
        self.Z = self.zs[:, None, None]
        self.shape = (len(self.zs), len(self.ys), len(self.xs))


class Points:
    """The volumes evaluated at loose points instead of a grid (same X / Y / Z interface)."""

    def __init__(self, p):
        self.X, self.Y, self.Z = (np.ascontiguousarray(p[:, i], np.float32) for i in range(3))
        self.shape = self.X.shape


class Scene:
    """Applies a list of ops (kind 'add' | 'cut' | 'paint' | 'bump', field, label, fillet k) on a grid or on points."""

    def __init__(self, grid):
        self.g = grid
        self.d = np.full(grid.shape, 10.0, np.float32)
        self.lab = np.zeros(grid.shape, np.uint8)
        self.margins = []  # per op: > 0 where that op owns the surface (kept only on Points)
        self.labels = []

    def _full(self, d):
        return np.broadcast_to(np.asarray(d, np.float32), self.g.shape)

    def add(self, d, label=0, k=0.03):
        d = self._full(d)
        self._own(self.d - d, label)
        self.d = smin(self.d, d, k).astype(np.float32)

    def cut(self, d, label, k=0.012):
        c = -self._full(d)
        self._own(c - self.d, label)
        self.d = smax(self.d, c, k).astype(np.float32)

    def bump(self, h, label):
        """Raises the skin by h metres (0 = untouched): a low hood or gill on whatever shape is under it."""
        h = self._full(h)
        self._own(h - 1e-6, label)
        self.d = (self.d - h).astype(np.float32)

    def _own(self, margin, label):
        self.lab[margin > 0] = label
        if isinstance(self.g, Points):
            self.margins.append(margin.astype(np.float32))
            self.labels.append(label)

    def paint(self, d, label):
        """Relabels the surface inside d (negative inside) without changing the shape: a second paint colour, a dark underside."""
        self._own(-self._full(d), label)

    def apply(self, ops):
        for kind, d, label, k in ops:
            if kind == 'paint':
                self.paint(d, label)
            elif kind == 'bump':
                self.bump(d, label)
            else:
                (self.add if kind == 'add' else self.cut)(d, label, k)
        return self

    def surface(self):
        """Marching cubes -> (vertices [n, 3] in x, y, z; faces [m, 3], wound outwards)."""
        g = self.g
        verts, faces, _, _ = measure.marching_cubes(
            self.d, level=0.0, spacing=(g.cell, g.cell, g.cell)
        )
        p = np.stack(
            [verts[:, 2] + g.xs[0], verts[:, 1] + g.ys[0], verts[:, 0] + g.zs[0]], axis=1
        ).astype(np.float32)
        t = p[faces]
        if np.einsum('ij,ij->i', t[:, 0], np.cross(t[:, 1], t[:, 2])).sum() < 0:
            faces = faces[:, ::-1]
        return p, faces


def labelled(verts, faces, build):
    """
    Labels a marching-cubes surface exactly: the ops of `build(points)` are evaluated at the vertices and every triangle
    that an op's border crosses is split along it, so a part's edge is a clean line instead of voxel steps.
    Returns (triangles [n, 3, 3], label per triangle).
    """
    s = Scene(Points(verts)).apply(build(Points(verts)))
    M = np.stack(s.margins, axis=1)[faces]  # [faces, corner, op]
    tris = verts[faces]
    lab = np.zeros(len(tris), np.uint8)
    for j, label in enumerate(s.labels):
        tris, M, lab = _split(tris, M, lab, j)
        lab[M[:, :, j].mean(axis=1) > 0] = label
    return tris, lab


def _split(tris, M, lab, j):
    pos = M[:, :, j] > 0
    cnt = pos.sum(axis=1)
    mixed = (cnt == 1) | (cnt == 2)
    if not mixed.any():
        return tris, M, lab
    T, MM, pp, L = tris[mixed], M[mixed], pos[mixed], lab[mixed]
    lone = np.where(cnt[mixed] == 1, pp.argmax(axis=1), (~pp).argmax(axis=1))
    idx = (lone[:, None] + np.arange(3)) % 3
    T = np.take_along_axis(T, idx[:, :, None], 1)
    MM = np.take_along_axis(MM, idx[:, :, None], 1)

    def cross(i0, i1):
        # the same expression from both triangles of an edge: start from its positive end
        sw = (MM[:, i0, j] <= 0)[:, None]
        p, q = np.where(sw, T[:, i1], T[:, i0]), np.where(sw, T[:, i0], T[:, i1])
        mp, mq = np.where(sw, MM[:, i1], MM[:, i0]), np.where(sw, MM[:, i0], MM[:, i1])
        t = (mp[:, j] / (mp[:, j] - mq[:, j]))[:, None]
        m = mp + t * (mq - mp)
        m[:, j] = 0
        return p + t * (q - p), m

    ab, mab = cross(0, 1)
    ac, mac = cross(0, 2)
    a, b, c = T[:, 0], T[:, 1], T[:, 2]
    ma, mb, mc = MM[:, 0], MM[:, 1], MM[:, 2]
    nt = np.concatenate(
        [np.stack([a, ab, ac], 1), np.stack([ab, b, c], 1), np.stack([ab, c, ac], 1)]
    )
    nm = np.concatenate(
        [np.stack([ma, mab, mac], 1), np.stack([mab, mb, mc], 1), np.stack([mab, mc, mac], 1)]
    )
    return (
        np.concatenate([tris[~mixed], nt]),
        np.concatenate([M[~mixed], nm]),
        np.concatenate([lab[~mixed], L, L, L]),
    )


LABEL_COLOURS = {
    0: (200, 40, 40),
    1: (40, 40, 44),
    2: (70, 72, 78),
    3: (30, 30, 30),
    4: (245, 190, 30),
    5: (55, 55, 60),
    6: (20, 20, 22),
}


def ortho(scene, view):
    """
    Shaded orthographic picture straight from the voxels. view: 'side' (from the left), 'top', 'front', 'rear'.
    Returns (rgb uint8 [h, w, 3], hit mask, horizontal coords, vertical coords): pixel [i, j] is at (horiz[j], vert[i]).
    """
    g = scene.g
    inside = scene.d < 0
    if view == 'side':
        vol = inside[:, :, ::-1]
        idx = vol.argmax(axis=2)
        hit = vol.any(axis=2)
        ix = g.shape[2] - 1 - idx
        iz, iy = np.meshgrid(np.arange(g.shape[0]), np.arange(g.shape[1]), indexing='ij')
        light = np.array([0.55, 0.6, 0.35])
    elif view == 'top':
        vol = inside[:, ::-1, :]
        idx = vol.argmax(axis=1)
        hit = vol.any(axis=1)
        iy = g.shape[1] - 1 - idx
        iz, ix = np.meshgrid(np.arange(g.shape[0]), np.arange(g.shape[2]), indexing='ij')
        light = np.array([0.35, 0.75, 0.45])
    else:
        vol = inside[::-1] if view == 'front' else inside
        idx = vol.argmax(axis=0)
        hit = vol.any(axis=0)
        iz = g.shape[0] - 1 - idx if view == 'front' else idx
        iy, ix = np.meshgrid(np.arange(g.shape[1]), np.arange(g.shape[2]), indexing='ij')
        light = np.array([0.4, 0.65, 0.5 if view == 'front' else -0.5])
    light = light / np.linalg.norm(light)

    def at(dz, dy, dx):
        return scene.d[
            np.clip(iz + dz, 0, g.shape[0] - 1),
            np.clip(iy + dy, 0, g.shape[1] - 1),
            np.clip(ix + dx, 0, g.shape[2] - 1),
        ]

    n = np.stack(
        [at(0, 0, 1) - at(0, 0, -1), at(0, 1, 0) - at(0, -1, 0), at(1, 0, 0) - at(-1, 0, 0)],
        axis=-1,
    )
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    shade = 0.28 + 0.72 * np.clip(n @ light, 0, 1)
    lab = scene.lab[iz, iy, ix]
    col = np.zeros(hit.shape + (3,), np.float32)
    for k, c in LABEL_COLOURS.items():
        col[lab == k] = c
    rgb = np.where(hit[..., None], col * shade[..., None], 235).astype(np.uint8)
    if view == 'side':  # rows = y (up), cols = z (forward to the left)
        return rgb.transpose(1, 0, 2)[::-1, ::-1], hit.T[::-1, ::-1], g.zs[::-1], g.ys[::-1]
    if view == 'top':  # rows = z (forward down), cols = x
        return rgb, hit, g.xs, g.zs
    return rgb[::-1], hit[::-1], g.xs, g.ys[::-1]


def write_stl(path, tris, parts):
    """Binary STL whose attribute bytes hold the part index of each triangle (what stl-to-glb.mjs reads)."""
    tris = np.asarray(tris, np.float32)
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    rec = np.zeros(
        len(tris), dtype=[('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')]
    )
    rec['n'] = n
    rec['v'] = tris
    rec['a'] = parts
    with open(path, 'wb') as f:
        f.write(b'norma m20 fc parts'.ljust(80, b' '))
        f.write(struct.pack('<I', len(tris)))
        f.write(rec.tobytes())
