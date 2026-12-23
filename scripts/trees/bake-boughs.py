"""Bake the needle boughs of the finer conifers (WebGPU): fir and pine shoots cut from the in-repo leaf textures of
the CC BY 4.0 LOLIPOP packs (THIRD-PARTY.md) into trees/leaves/{fir,bough}.webp and their normals.

Usage:
  python -I scripts/trees/bake-boughs.py [fir|bough ...]       (default: both)

Reads src/games/rally/assets/builders/tree-packs/{fir,pine}-leaf.webp and -leaf-n.webp, writes the atlases and prints
the `fir` and `bough` entries of src/games/rally/trees/leaf-photos.data.ts (paste them there, then run prettier).
Needs numpy, scipy and Pillow, like bake-leaves.py, whose steps it shares.
"""
import importlib.util
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
PACKS = os.path.join(HERE, '../../src/games/rally/assets/builders/tree-packs')

spec = importlib.util.spec_from_file_location('bake_leaves', os.path.join(HERE, 'bake-leaves.py'))
bl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bl)


class Source(bl.Source):
    """A pack's leaf texture as the game ships it (webp), in bake-leaves.py's premultiplied form."""

    def __init__(self, pack):
        colour = Image.open(os.path.join(PACKS, f'{pack}-leaf.webp')).convert('RGBA')
        normal = Image.open(os.path.join(PACKS, f'{pack}-leaf-n.webp')).convert('RGB').resize(colour.size)
        c = np.asarray(colour).astype(np.float64) / 255
        n = np.asarray(normal).astype(np.float64) / 255 * 2 - 1
        self.a = c[..., 3].copy()
        self.rgb = bl.lin(c[..., :3]) * self.a[..., None]
        self.n = np.stack([n[..., 0], -n[..., 1]], -1) * self.a[..., None]


def sprays(cuts, order):
    """`order`: (cut name, mirrored) of the atlas's eight images."""
    return [bl.S(*cuts[k], bool(m)) for k, m in order]


# Cuts of the source textures: x0, y0, x1, y1, stem base x, y (as in bake-leaves.py).
FIR = {
    'a': (205, 10, 1020, 592, 1010, 290),
    'b': (10, 530, 680, 985, 20, 758),
    'c': (670, 590, 985, 1000, 818, 602),
}
# Pine: single shoots, laid along a twig by `pine_images`.
PINE_SHOOTS = [
    bl.S(836, 404, 990, 665, 968, 656),
    bl.S(722, 640, 1023, 805, 1018, 786),
    bl.S(590, 825, 1023, 995, 1016, 962),
]
FIR_SPRAYS = dict(image=512, scale=0.85, sprays=sprays(
    FIR, [('a', 0), ('b', 0), ('c', 0), ('a', 1), ('b', 1), ('c', 1), ('b', 0), ('a', 0)]))


def pine_images(src, size=512):
    """Pine boughs: 4 to 6 needle shoots in turn left and right of a twig, one at its end, each a tuft of its own with
    sky between: a pine's needles sit at the ends of its shoots."""
    rng = np.random.default_rng(4242)
    shoots = [bl.spray_frame(src, rect, base) for rect, base, _ in PINE_SHOOTS]
    lengths = []
    for mask, b, ang in shoots:
        yy, xx = np.nonzero(mask)
        lengths.append(np.max((xx - b[0]) * np.cos(ang) + (yy - b[1]) * np.sin(ang)))
    foot = (0.5 - bl.SPRAY_BASE) * size
    out = []
    for _ in range(bl.COLS * bl.ROWS):
        n = int(rng.integers(4, 7))
        layers = []
        side = 1 if rng.random() < 0.5 else -1
        bend = 0.12 * (rng.random() - 0.5)

        def twig(t):
            return foot + t * size * 0.55, 0.5 * size + bend * size * t * t

        for k in range(n + 1):
            end = k == n
            t = 1.0 if end else 0.22 + 0.7 * (k + 0.5 * rng.random()) / n
            turn = 0.25 * (rng.random() - 0.5) if end else side * (0.75 + 0.35 * rng.random())
            side = -side
            j = int(rng.integers(len(shoots)))
            reach = size * ((0.27 if end else 0.42 - 0.12 * t) * (0.85 + 0.3 * rng.random()))
            mask, b, ang = shoots[j]
            layers.append(bl.render(src, mask, b, ang, bool(rng.random() < 0.5), size, twig(t), turn,
                                    reach / lengths[j]))
        img = wood(src, twig, size)
        for layer in layers:
            img = bl.over(img, layer)
        out.append(img)
    return out


def wood(src, twig, size):
    """The bare twig the shoots sit on, in the colour of the pack's own wood."""
    a = src.a > 0.9
    rgb = src.rgb[a] / src.a[a][:, None]
    brown = np.median(rgb[rgb[:, 1] < rgb[:, 0]], 0)
    yy, xx = np.mgrid[0:size, 0:size] + 0.5
    near = np.full((size, size), 1e9)
    for t in np.linspace(0, 1, 160):
        x, y = twig(t)
        near = np.minimum(near, np.hypot(xx - x, yy - y) - size * (0.009 - 0.005 * t))
    cover = np.clip(0.5 - near, 0, 1)
    return np.dstack([cover, *(cover * c for c in brown), np.zeros((size, size, 2))])


if __name__ == '__main__':
    styles = {
        'fir': lambda: bl.spray_images(Source('fir'), FIR_SPRAYS),
        'bough': lambda: pine_images(Source('pine')),
    }
    for style in sys.argv[1:] or styles:
        print(f'{style}: {json.dumps(bl.bake_style(style, styles[style]()))},')
