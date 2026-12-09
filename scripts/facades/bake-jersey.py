"""Bake the Jersey barrier tiles of the road engine v2 (engine/facades/jersey*.webp) from the Poly Haven (CC0) model
`concrete_road_barrier_02` (Amal Kumar): the face chart of its texture - a weathered precast barrier face, tan up top, the
grey aggregate and road grime at the foot - cropped, then mirrored once along so the tile repeats without a seam.

usage: python3 -I scripts/facades/bake-jersey.py <dir with concrete_road_barrier_02/textures/concrete_road_barrier_02_{diff,nor_gl,arm}_1k.jpg> [out dir]
(the model lives in sources/rally/polyhaven/concrete_road_barrier_02/)

Tile: u along the barrier (`JERSEY_TEX_M` m in world/v2/mesh.ts), v from the foot (bottom row) to the top. Colour kept
(a little desaturated), its mean brought to LUM so the sections' vertex tints darken / lighten it. Normal: RGB OpenGL.
Roughness: the ARM map's green channel around a dull mean.
"""
import os
import sys

import numpy as np
from PIL import Image

PID = 'concrete_road_barrier_02'
# the face chart inside the 1k texture (px): left, top, right, bottom (inside its padded edge)
CROP = (250, 168, 828, 972)
OUT = (1024, 512)
# mean sRGB brightness of the colour tile, saturation kept, contrast
LUM = 0.56
SAT = 0.8
CONTRAST = 1.1
# roughness mean and spread (p5..p95)
ROUGH = (0.9, 0.1)
LUMA = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def load(src, kind):
    for p in (
        os.path.join(src, PID, 'textures', f'{PID}_{kind}_1k.jpg'),
        os.path.join(src, 'textures', f'{PID}_{kind}_1k.jpg'),
        os.path.join(src, f'{PID}_{kind}_1k.jpg'),
    ):
        if os.path.exists(p):
            return Image.open(p).convert('RGB')
    raise SystemExit(f'missing {PID}_{kind}_1k.jpg in {src}')


def tile(im, flip_normal=False):
    """The face chart, then its mirror image along u: one seamless tile (OUT px). A mirrored normal map flips its x."""
    a = np.asarray(im.crop(CROP)).astype(np.float32) / 255
    m = a[:, ::-1].copy()
    if flip_normal:
        m[..., 0] = 1 - m[..., 0]
    both = np.concatenate([a, m], axis=1)
    out = Image.fromarray((both * 255 + 0.5).astype(np.uint8)).resize(OUT, Image.LANCZOS)
    return np.asarray(out).astype(np.float32) / 255


def main():
    src = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else 'src/games/rally/engine/facades'
    os.makedirs(out, exist_ok=True)

    a = tile(load(src, 'diff'))
    L = (a * LUMA).sum(2, keepdims=True)
    a = L + (a - L) * SAT
    a = a * (LUM / L.mean())
    m = a.mean()
    a = np.clip((a - m) * CONTRAST + m, 0, 1)
    Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(os.path.join(out, 'jersey.webp'), quality=85, method=6)

    n = tile(load(src, 'nor_gl'), flip_normal=True) * 2 - 1
    n /= np.linalg.norm(n, axis=2, keepdims=True) + 1e-6
    Image.fromarray(((n * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8)).save(
        os.path.join(out, 'jersey_n.webp'), quality=92, method=6
    )

    r = tile(load(src, 'arm'))[..., 1]
    lo, hi = np.percentile(r, [5, 95])
    r = ROUGH[0] + (r - (lo + hi) / 2) / max(hi - lo, 1e-3) * ROUGH[1]
    r = np.clip(r, 0, 1)
    Image.fromarray((r * 255 + 0.5).astype(np.uint8), 'L').save(os.path.join(out, 'jersey_r.webp'), quality=85, method=6)
    print('jersey', PID, f'mean {a.mean():.3f}', f'rough {r.mean():.3f}')


if __name__ == '__main__':
    main()
