"""Bake the needle boughs of the finer conifers (WebGPU): fir and pine shoots cut from the in-repo leaf textures of
the CC BY 4.0 LOLIPOP packs (THIRD-PARTY.md) into trees/leaves/{fir,bough}.webp and their normals.

Usage:
  python -I scripts/trees/bake-boughs.py

Reads src/games/rally/assets/builders/tree-packs/{fir,pine}-leaf.webp and -leaf-n.webp, writes the atlases and prints
the `fir` and `bough` entries of src/games/rally/trees/leaf-photos.data.ts (paste them there, then run prettier).
Needs numpy, scipy and Pillow, like bake-leaves.py, whose steps it shares.
"""
import importlib.util
import json
import os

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
PINE = {
    'e': (2, 140, 800, 1000, 6, 582),
    'g': (722, 640, 1023, 805, 1018, 786),
    'h': (590, 825, 1023, 995, 1016, 962),
}
STYLES = {
    'fir': ('fir', dict(image=512, scale=0.85, sprays=sprays(
        FIR, [('a', 0), ('b', 0), ('c', 0), ('a', 1), ('b', 1), ('c', 1), ('b', 0), ('a', 0)]))),
    'bough': ('pine', dict(image=512, scale=1.0, sprays=sprays(
        PINE, [('e', 0), ('g', 0), ('h', 0), ('e', 1), ('g', 1), ('h', 1), ('e', 0), ('e', 1)]))),
}

if __name__ == '__main__':
    for style, (pack, cut) in STYLES.items():
        print(f'{style}: {json.dumps(bl.bake_style(style, bl.spray_images(Source(pack), cut)))},')
