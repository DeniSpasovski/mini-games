"""Bake the heights of a ground tile from its own normal map: what `?earth=march` walks through (engine/gpu/earth.ts).

usage: python3 -I scripts/ground/bake-height.py [tile ...]        (default: all; reads and writes engine/ground/)

`<name>_n.webp` (scripts/ground/bake.py) -> `<name>_h.webp`, 512 px, lossless, two grey halves side by side:
left  = height 0..1 (0.5 % and 99.5 % of the tile are the ends), the normals' slopes summed up over the tile (it wraps, so
        in one step with a Fourier transform), without the slow waves a normal map's small errors add up to;
right = the free cone over each point: how far (m, `CONE` = 1) one may go for every full height above it and meet no
        higher ground. The walk takes steps of that length instead of many small ones.
"""
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import reduce

import numpy as np
from PIL import Image

DIR = 'src/games/rally/engine/ground'
# tile: (size on the ground in m as `GROUND_SCAN`, waves longer than this many m are left out)
TILES = {'gravel': (2.0, 0.35), 'soil': (1.3, 0.35)}
CONE = 0.25  # m
REACH = 48  # texels looked at round each point


def heights(n, size, longest):
    nx, ny = n[..., 0], n[..., 1]
    nz = np.sqrt(np.maximum(1 - nx * nx - ny * ny, 0.04))
    # (+y is up the image in an OpenGL map, rows go down)
    gx, gy = -nx / nz, ny / nz
    w = n.shape[0]
    f = np.fft.fftfreq(w, size / w) * 2 * np.pi
    fx, fy = np.meshgrid(f, f)
    k2 = fx * fx + fy * fy
    k2[0, 0] = 1
    h = (-1j * fx * np.fft.fft2(gx) - 1j * fy * np.fft.fft2(gy)) / k2
    h *= 1 - np.exp(-k2 * (longest / (2 * np.pi)) ** 2)
    h[0, 0] = 0
    return np.fft.ifft2(h).real.astype(np.float32)


def cones(h, size):
    """Per texel the smallest distance / rise to any higher texel round it (h 0..1, so per full height)."""
    w = h.shape[0]

    def rows(dy):
        out = np.full_like(h, CONE)
        for dx in range(-REACH, REACH + 1):
            d = np.hypot(dx, dy)
            # (a texel further off than the widest cone cannot narrow it)
            if d == 0 or d > REACH or d * size / w >= CONE:
                continue
            rise = np.maximum(np.roll(h, (-dy, -dx), (0, 1)) - h, 1e-4)
            np.minimum(out, d * size / w / rise, out=out)
        return out

    with ThreadPoolExecutor(6) as pool:
        return reduce(np.minimum, pool.map(rows, range(-REACH, REACH + 1)))


for name in sys.argv[1:] or TILES:
    size, longest = TILES[name]
    both = np.asarray(Image.open(os.path.join(DIR, f'{name}_n.webp')).convert('L')).astype(np.float32) / 255 * 2 - 1
    w = both.shape[0]
    h = heights(np.dstack([both[:, :w], both[:, w:]]), size, longest)
    lo, hi = np.percentile(h, [0.5, 99.5])
    print(name, f'range {1000 * (hi - lo):.1f} mm, spread {1000 * h.std():.1f} mm')
    h = np.clip((h - lo) / (hi - lo), 0, 1)
    c = cones(h, size)
    print('  cone cm at 5 / 50 / 95 %', np.round(np.percentile(c, [5, 50, 95]) * 100, 1), 'mean height', round(float(h.mean()), 3))
    pair = np.concatenate([h, np.sqrt(np.clip(c / CONE, 0, 1))], axis=1)
    Image.fromarray((pair * 255 + 0.5).astype(np.uint8), 'L').save(os.path.join(DIR, f'{name}_h.webp'), lossless=True, method=6)
    print('  ', os.path.getsize(os.path.join(DIR, f'{name}_h.webp')) // 1024, 'KB')
