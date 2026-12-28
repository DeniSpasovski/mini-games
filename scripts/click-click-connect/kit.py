"""
Modelling kit for the Click Click Connect card animals (animals.py describes them, bake-cards.py renders them).

An animal is a few `Part`s. A part is one smooth skin blown over round shapes (a signed distance field turned into a mesh),
painted by position, with a surface: 'fur' (grown as hair curves), 'skin' (soft), 'gloss' (eyes, noses, shells), 'wing'
(see-through) or 'glow' (the light in an eye).
Axes: +x the way the animal faces, +y its left, +z up; an animal is about 2 units tall.
"""
import math

import numpy as np
from skimage.measure import marching_cubes


def rgb(h):
    """'#rrggbb' (sRGB) to linear."""
    c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def rot(yaw=0, pitch=0, roll=0):
    """Degrees: yaw turns left about z, pitch lifts the nose, roll leans over to the right."""
    y, p, r = (math.radians(a) for a in (yaw, -pitch, roll))
    rz = np.array([[math.cos(y), -math.sin(y), 0], [math.sin(y), math.cos(y), 0], [0, 0, 1]])
    ry = np.array([[math.cos(p), 0, math.sin(p)], [0, 1, 0], [-math.sin(p), 0, math.cos(p)]])
    rx = np.array([[1, 0, 0], [0, math.cos(r), -math.sin(r)], [0, math.sin(r), math.cos(r)]])
    return rz @ ry @ rx


class Shape:
    """One distance field with its colour. `mirror`: the same on the other side."""

    def __init__(self, fn, lo, hi, color, k, mirror, cut):
        self.fn, self.lo, self.hi = fn, np.array(lo, float), np.array(hi, float)
        self.color, self.k, self.mirror, self.cut = color, k, mirror, cut

    def __call__(self, p):
        if not self.mirror:
            return self.fn(p)
        q = p.copy()
        q[:, 1] = -q[:, 1]
        return np.minimum(self.fn(p), self.fn(q))


class Part:
    def __init__(self, surface='fur', color='#888888', hair=0.09, density=1.0, lie=0.75, curl=0.0, step=0.022, thick=1.0,
                 spread=0.35):
        self.surface, self.color, self.hair, self.density = surface, color, hair, density
        self.lie, self.curl, self.step, self.thick, self.spread = lie, curl, step, thick, spread
        self.shapes, self.paints, self.hairs = [], [], []

    # ---- shapes
    def _add(self, fn, lo, hi, color, k, mirror, cut):
        self.shapes.append(Shape(fn, lo, hi, rgb(color or self.color), k, mirror, cut))
        return self

    def ball(self, at, r, color=None, k=0.08, mirror=False, turn=(0, 0, 0), cut=False):
        """Ellipsoid; r = one radius or (along, across, up)."""
        c, r = np.array(at, float), np.broadcast_to(np.array(r, float), 3)
        m = rot(*turn)

        def fn(p):
            q = (p - c) @ m
            k0 = np.linalg.norm(q / r, axis=1)
            k1 = np.linalg.norm(q / (r * r), axis=1)
            return np.where(k0 < 1e-6, -r.min(), k0 * (k0 - 1) / np.maximum(k1, 1e-9))

        e = np.sqrt((m ** 2) @ (r ** 2))
        return self._add(fn, c - e, c + e, color, k, mirror, cut)

    def limb(self, a, b, ra, rb=None, color=None, k=0.06, mirror=False, cut=False):
        """Rounded cone from a to b."""
        a, b = np.array(a, float), np.array(b, float)
        rb = ra if rb is None else rb
        ab = b - a

        def fn(p):
            t = np.clip((p - a) @ ab / (ab @ ab), 0, 1)
            return np.linalg.norm(p - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)

        return self._add(fn, np.minimum(a - ra, b - rb), np.maximum(a + ra, b + rb), color, k, mirror, cut)

    def tube(self, pts, radii, color=None, k=0.06, mirror=False):
        """Limbs through points, smoothed."""
        pts, radii = np.array(pts, float), np.array(radii, float)
        if len(pts) > 2:
            from scipy.interpolate import CubicSpline
            t = np.linspace(0, 1, len(pts))
            tt = np.linspace(0, 1, len(pts) * 4)
            radii = np.interp(tt, t, radii)
            pts = CubicSpline(t, pts)(tt)

        def fn(p):
            d = np.full(len(p), 1e9)
            for i in range(len(pts) - 1):
                a, ab = pts[i], pts[i + 1] - pts[i]
                s = np.clip((p - a) @ ab / (ab @ ab), 0, 1)
                d = np.minimum(d, np.linalg.norm(p - a - s[:, None] * ab, axis=1) - (radii[i] + (radii[i + 1] - radii[i]) * s))
            return d

        r = radii.max()
        return self._add(fn, pts.min(0) - r, pts.max(0) + r, color, k, mirror, False)

    # ---- paint, hair
    def dab(self, at, r, color, soft=0.12, mirror=False, turn=(0, 0, 0), amount=1.0):
        """Colour inside an ellipsoid, fading over `soft` of its size."""
        c, r = np.array(at, float), np.broadcast_to(np.array(r, float), 3)
        m, col = rot(*turn), rgb(color)

        def fn(p, n, base):
            w = np.zeros(len(p))
            for s in ((1, -1) if mirror else (1,)):
                q = (p * np.array([1, s, 1]) - c) @ m
                w = np.maximum(w, np.clip((1 + soft - np.linalg.norm(q / r, axis=1)) / (2 * soft), 0, 1))
            w = (w * w * (3 - 2 * w) * amount)[:, None]
            return base * (1 - w) + col * w

        self.paints.append(fn)
        return self

    def paint(self, mask, color):
        """`mask(p, n)` -> 0..1 for points (N, 3) and their normals."""
        col = rgb(color)

        def fn(p, n, base):
            w = np.clip(mask(p, n), 0, 1)[:, None]
            return base * (1 - w) + col * w

        self.paints.append(fn)
        return self

    def longer(self, at, r, factor, soft=0.25, mirror=False):
        """Hair length times `factor` inside an ellipsoid."""
        c, r = np.array(at, float), np.broadcast_to(np.array(r, float), 3)

        def fn(p):
            d = np.linalg.norm((p - c) / r, axis=1)
            if mirror:
                d = np.minimum(d, np.linalg.norm((p * [1, -1, 1] - c) / r, axis=1))
            w = np.clip((1 + soft - d) / (2 * soft), 0, 1)
            return 1 + (factor - 1) * w

        self.hairs.append(fn)
        return self

    def hair_at(self, p):
        f = np.ones(len(p)) * self.hair
        for h in self.hairs:
            f = f * h(p)
        return f

    # ---- mesh
    def field(self, p):
        """Smooth union (then cuts) of the shapes, with the blended colour."""
        d, col = None, None
        for s in self.shapes:
            e = s(p)
            if s.cut:
                h = np.clip(0.5 - 0.5 * (d + e) / s.k, 0, 1)
                d = d * (1 - h) - e * h + s.k * h * (1 - h)
                col = col * (1 - h[:, None]) + s.color * h[:, None]
            elif d is None:
                d, col = e, np.broadcast_to(s.color, (len(p), 3)).copy()
            else:
                h = np.clip(0.5 + 0.5 * (d - e) / s.k, 0, 1)
                d = d * (1 - h) + e * h - s.k * h * (1 - h)
                # colours meet over a narrower band than the shapes
                w = np.clip(0.5 + (h - 0.5) * 3, 0, 1)[:, None]
                col = col * (1 - w) + s.color * w
        return d, col

    def mesh(self):
        """Vertices, normals, triangles, linear colours."""
        lo = np.min([s.lo for s in self.shapes if not s.cut], 0)
        hi = np.max([s.hi for s in self.shapes if not s.cut], 0)
        for s in self.shapes:
            if s.mirror and not s.cut:
                lo[1], hi[1] = min(lo[1], -s.hi[1]), max(hi[1], -s.lo[1])
        lo, hi = lo - 0.1, hi + 0.1
        step = max(self.step, float((np.prod(hi - lo) / 4e6) ** (1 / 3)))
        n = np.ceil((hi - lo) / step).astype(int) + 1
        grid = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * step for i in range(3)], indexing='ij'), -1).reshape(-1, 3)
        d = self.field(grid)[0].reshape(n)
        v, f, _, _ = marching_cubes(d, 0.0, spacing=(step,) * 3)
        v = v + lo
        e = 1e-3
        g = np.stack([self.field(v + np.eye(3)[i] * e)[0] - self.field(v - np.eye(3)[i] * e)[0] for i in range(3)], 1)
        nrm = g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
        return v, nrm, f, self.colors(v, nrm)

    def colors(self, p, n):
        col = self.field(p)[1]
        for fn in self.paints:
            col = fn(p, n, col)
        return col


class Animal:
    """`yaw` (degrees) turns the camera from the nose towards its right side, `pitch` lifts it."""

    def __init__(self, yaw=32, pitch=12, flies=False):
        self.yaw, self.pitch, self.flies = yaw, pitch, flies
        self.parts = []

    def part(self, *a, **k):
        p = Part(*a, **k)
        self.parts.append(p)
        return p

    def fur(self, color, **k):
        return self.part('fur', color, **k)

    def skin(self, color, **k):
        return self.part('skin', color, **k)

    def gloss(self, color, **k):
        return self.part('gloss', color, **{'step': 0.012, **k})

    def eyes(self, at, r=0.1, iris=None, white=False, look=(1, 0.25, 0.1)):
        """Bead eyes with a bright catchlight (its own small glowing ball, so it is there at any size)."""
        at, look = np.array(at, float), np.array(look, float)
        look = look / np.linalg.norm(look)
        for p in self.parts:  # no hair over the eyes
            if p.surface == 'fur':
                p.longer(at, r * 1.7, 0.2, mirror=True)
        e = self.gloss('#ffffff' if white else (iris or '#120c0a'), step=r / 9)
        e.ball(at, r, mirror=True)
        if white:
            if iris:
                e.dab(at + look * r, r * 0.86, iris, soft=0.06, mirror=True)
            e.dab(at + look * r, r * 0.62 if iris else r * 0.8, '#0c0807', soft=0.06, mirror=True)
        elif iris:
            e.dab(at + look * r, r * 0.95, '#0c0807', soft=0.06, mirror=True)
        g = self.part('glow', '#ffffff', step=r / 14)
        for s in (1, -1):
            c = at * [1, s, 1]
            # up and towards the camera's side on both eyes
            out = np.array([look[0], look[1] * s, look[2]]) + np.array([0.1, -0.3, 0.5])
            g.ball(c + out / np.linalg.norm(out) * r * 0.9, r * 0.27, k=0.001)
        return e
