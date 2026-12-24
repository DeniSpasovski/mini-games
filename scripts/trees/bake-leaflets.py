"""Draw the leaf atlases the packs have no photo of (WebGPU trees): the feathered leaves of the black locust and the
walnut, and the few broad toothed leaves of a hazel or bramble shoot, into trees/leaves/<style>.webp and their normals.

Usage:
  python -I scripts/trees/bake-leaflets.py [feather|walnut|broad ...]       (default: all)

Prints the styles' entries of src/games/rally/trees/leaf-photos.data.ts (paste them there, then run prettier).
Needs numpy, scipy and Pillow, like bake-leaves.py, whose last steps it shares. Sizes are of the image's side; the
species' `spriteSize` (trees/refine.ts) makes them the real ones: a locust leaf 25 cm with 11 to 17 leaflets of 4 cm,
a walnut leaf 35 cm with 7 or 9 of up to 15 cm, a hazel leaf 8 cm.
"""
import importlib.util
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('bake_leaves', os.path.join(HERE, 'bake-leaves.py'))
bl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bl)

LEAF = np.array([0.075, 0.13, 0.035])
WOOD = np.array([0.075, 0.05, 0.032])
SS = 3


class Canvas:
    """An image under way: premultiplied alpha, linear colour and normal x / y, drawn at SS times its size."""

    def __init__(self, size, rng):
        self.n = size * SS
        self.img = np.zeros((self.n, self.n, 6))
        self.rng = rng

    def patch(self, lo, hi):
        """Pixel centres (image units) of the box and its slice."""
        x0, y0 = (int(max(0, np.floor(v * self.n))) for v in lo)
        x1, y1 = (int(min(self.n, np.ceil(v * self.n))) for v in hi)
        if x1 <= x0 or y1 <= y0:
            return None
        yy, xx = np.mgrid[y0:y1, x0:x1]
        return (slice(y0, y1), slice(x0, x1)), (xx + 0.5) / self.n, (yy + 0.5) / self.n

    def put(self, where, cover, rgb, nx, ny):
        layer = np.dstack([cover, *(cover * rgb[..., c] for c in range(3)), cover * nx, cover * ny])
        self.img[where] = bl.over(self.img[where], layer)

    def stem(self, points, r0, r1):
        """A twig or leaf stalk along `points`, `r0` to `r1` thick."""
        p = np.asarray(points)
        for i, (a, b) in enumerate(zip(p[:-1], p[1:])):
            r = r0 + (r1 - r0) * (i + 0.5) / (len(p) - 1)
            got = self.patch(np.minimum(a, b) - 2 * r, np.maximum(a, b) + 2 * r)
            if not got:
                continue
            where, x, y = got
            d = b - a
            t = np.clip(((x - a[0]) * d[0] + (y - a[1]) * d[1]) / max(d @ d, 1e-12), 0, 1)
            ox, oy = x - a[0] - t * d[0], y - a[1] - t * d[1]
            cover = (np.hypot(ox, oy) < r).astype(float)
            rgb = np.broadcast_to(WOOD if r0 > 0.004 else LEAF * 1.1, (*x.shape, 3))
            self.put(where, cover, rgb, ox / r * 0.7, oy / r * 0.7)

    def leaf(self, base, angle, length, width, blunt, teeth=0):
        """One leaf or leaflet from `base`: folded a little along its midrib, paler on it and between its veins."""
        rng = self.rng
        reach = np.array([length, length]) * 1.05
        got = self.patch(np.asarray(base) - reach, np.asarray(base) + reach)
        if not got:
            return
        where, x, y = got
        c, s = np.cos(angle), np.sin(angle)
        u = ((x - base[0]) * c + (y - base[1]) * s) / length
        v = (-(x - base[0]) * s + (y - base[1]) * c) / length
        # The tip bends off a little to one side.
        v = v - 0.12 * (rng.random() - 0.5) * u * u
        inside = np.clip(u, 0, 1)
        # Widest below the middle with a pointed tip (blunt 0) or an even oval (1).
        point = np.sin(np.pi * inside ** 0.75) ** 0.9 * (1 - 0.35 * inside)
        oval = np.sqrt(np.clip(1 - (2 * inside - 1) ** 2, 0, 1))
        half = 0.5 * width / length * ((1 - blunt) * point / 0.86 + blunt * oval)
        if teeth:
            saw = (inside * teeth) % 1 + 0.4 * ((inside * teeth * 3) % 1)
            half = half * (1 - 0.13 * saw)
        cover = ((u > 0) & (u < 1) & (np.abs(v) < half)).astype(float)
        across = np.clip(np.abs(v) / np.maximum(half, 1e-6), 0, 1)
        side = np.sign(v)
        vein = 0.5 + 0.5 * np.cos(2 * np.pi * (inside * (teeth or 9) * 0.8 - across * 1.1))
        tone = (0.72 + 0.5 * rng.random()) * (0.96 + 0.08 * vein) * (1.08 - 0.12 * across)
        # The fold: the two halves catch the light apart.
        fold, tilt = 0.10 + 0.12 * rng.random(), 0.7 * (rng.random() - 0.5)
        tone = np.where(np.abs(v) < 0.012, tone * 1.35, tone * (1 + side * fold * 0.5))
        hue = np.array([1 + 0.25 * (rng.random() - 0.4), 1, 1 + 0.2 * (rng.random() - 0.5)])
        rgb = tone[..., None] * LEAF * hue
        lean = side * (fold * 1.6) + tilt + 0.12 * (vein - 0.5)
        self.put(where, cover, rgb, -s * lean, c * lean)

    def done(self):
        n = self.n // SS
        return self.img.reshape(n, SS, n, SS, 6).mean((1, 3))


def curve(p, angle, length, bend, n=14):
    """Points of a stalk from `p`, turning by `bend` over its length, and the heading at each."""
    pts, heads = [np.asarray(p, float)], [angle]
    for i in range(n):
        a = angle + bend * (i + 0.5) / n
        pts.append(pts[-1] + length / n * np.array([np.cos(a), np.sin(a)]))
        heads.append(a)
    return np.array(pts), np.array(heads)


def feather(cv, p, angle, length, pairs, size, grade, blunt, width):
    """A pinnate leaf: leaflets in pairs along a stalk and one at its end; `grade` = how much smaller the lowest are."""
    rng = cv.rng
    pts, heads = curve(p, angle, length, 0.9 * (rng.random() - 0.5))
    cv.stem(pts, 0.0032, 0.002)
    at = lambda t: tuple(np.interp(t * (len(pts) - 1), range(len(pts)), a) for a in (pts[:, 0], pts[:, 1], heads))
    for k in range(pairs):
        t = 0.2 + 0.74 * k / max(1, pairs - 1)
        s = size * (1 - grade * (1 - t)) * (0.9 + 0.2 * rng.random())
        for side in (-1, 1):
            x, y, h = at(min(1, t + 0.012 * side))
            cv.leaf((x, y), h + side * (1.12 + 0.3 * (rng.random() - 0.5)), s, s * width, blunt)
    x, y, h = at(1)
    cv.leaf((x, y), h, size * 1.08, size * width * 1.08, blunt)


def shoot(size, rng, leaves, draw, bend=0.35, wood=0.007, twig=0.5):
    """An image: a twig from the card's foot with `leaves` leaves by turns left and right, `draw` drawing each."""
    cv = Canvas(size, rng)
    pts, heads = curve((0.5 - bl.SPRAY_BASE, 0.5), 0.0, twig, bend * (rng.random() - 0.5))
    cv.stem(pts, wood, wood * 0.45)
    side = 1 if rng.random() < 0.5 else -1
    n = int(rng.integers(leaves[0], leaves[1] + 1))
    todo = []
    for k in range(n):
        t = 0.12 + 0.85 * k / (n - 1) if n > 1 else 1
        i = t * (len(pts) - 1)
        p = [np.interp(i, range(len(pts)), pts[:, c]) for c in (0, 1)]
        h = np.interp(i, range(len(pts)), heads)
        last = k == n - 1
        todo.append((p, h + (0.15 * side if last else side * (1.0 - 0.35 * t + 0.35 * (rng.random() - 0.5))), t))
        side = -side
    # (the lower leaves lie over the upper ones' feet)
    for p, a, t in reversed(todo):
        draw(cv, p, a, t)
    return cv.done()


def fit(cv_image):
    """No leaf cut by the image's edge (the atlas neighbours it)."""
    a = cv_image[..., 0]
    edge = max(a[0].max(), a[-1].max(), a[:, 0].max(), a[:, -1].max())
    return edge < 0.05


def images(size, seed, leaves, draw, **kw):
    rng = np.random.default_rng(seed)
    out = []
    while len(out) < bl.COLS * bl.ROWS:
        img = shoot(size, rng, leaves, draw, **kw)
        if fit(img):
            out.append(img)
    return out


def locust(cv, p, a, t):
    r = cv.rng
    feather(cv, p, a, 0.3 + 0.1 * r.random(), int(r.integers(5, 9)), 0.062, 0.2, 0.85, 0.42)


def walnut(cv, p, a, t):
    r = cv.rng
    feather(cv, p, a, 0.29 + 0.07 * r.random(), int(r.integers(3, 5)), 0.13, 0.4, 0.45, 0.36)


def broad(cv, p, a, t):
    r = cv.rng
    s = 0.15 + 0.05 * r.random()
    tip = np.asarray(p) + (0.04 + 0.06 * r.random()) * np.array([np.cos(a), np.sin(a)])
    cv.stem([p, tip], 0.004, 0.003)
    cv.leaf(tip, a + 0.5 * (r.random() - 0.5), s, s * 0.72, 0.35, teeth=9)


STYLES = {
    'feather': lambda: images(512, 11, (5, 6), locust, twig=0.44),
    'walnut': lambda: images(512, 23, (3, 4), walnut, twig=0.3),
    'broad': lambda: images(256, 37, (6, 7), broad, wood=0.008, twig=0.6),
}

if __name__ == '__main__':
    for style in sys.argv[1:] or STYLES:
        print(f'{style}: {json.dumps(bl.bake_style(style, STYLES[style]()))},')
