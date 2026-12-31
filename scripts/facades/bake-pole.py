"""Bakes the surface of an old spun-concrete power pole (src/games/rally/engine/facades/cast-pole.webp) from the repo's
cast-concrete scan (Poly Haven, CC0, see bake-concrete.py): the scan's plain concrete quilted without its form joints and
tie holes, then a pole's own wear - blotches, rain streaks, the seams of its mould - over it.

usage: python3 -I scripts/facades/bake-pole.py
Output: 512 x 512 px = once round the pole (1.2 m) x 2.4 m up it; repeats both ways; grey, for a vertex colour on top.
"""

from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parents[2] / 'src/games/rally/engine/facades'
PX = 1024 / 2.71  # the scan's pixels per metre
W, H = round(1.2 * PX), round(2.4 * PX)
# Plain concrete between the joints and the tie holes of the scan (x0, y0, x1, y1 of its 1024 px).
CLEAN = [(284, 312, 382, 790), (590, 312, 718, 790), (806, 312, 892, 790)]
P, F = 80, 26  # patch and its feathered rim (px)
rng = np.random.default_rng(7)


def smooth(w, h, fx, fy, octaves=4):
    """Tileable noise, about -1..1, fx x fy waves over the tile."""
    y, x = np.mgrid[0:h, 0:w]
    out = np.zeros((h, w), np.float32)
    for o in range(octaves):
        for _ in range(7):
            a = rng.integers(-fx, fx + 1) * 2**o
            b = rng.integers(-fy, fy + 1) * 2**o
            out += 0.55**o * np.sin(2 * np.pi * (a * x / w + b * y / h) + rng.uniform(0, 7))
    return out / out.std() / 2


def main():
    scan = np.asarray(Image.open(HERE / 'cast-concrete.webp').convert('RGB'), np.float32)
    ramp = np.clip((np.minimum(np.arange(P), np.arange(P)[::-1]) + 0.5) / F, 0, 1)
    mask = np.minimum.outer(ramp, ramp)[..., None]
    mask = mask * mask * (3 - 2 * mask)
    out = np.full((H, W, 3), scan[312:790, 284:382].mean((0, 1)), np.float32)
    step = P - F
    for y in range(0, H, step):
        for x in range(0, W, step):
            x0, y0, x1, y1 = CLEAN[rng.integers(len(CLEAN))]
            sx, sy = rng.integers(x0, x1 - P + 1), rng.integers(y0, y1 - P + 1)
            patch = scan[sy : sy + P, sx : sx + P]
            if rng.random() < 0.5:
                patch = patch[:, ::-1]
            iy, ix = np.ix_((y + np.arange(P)) % H, (x + np.arange(P)) % W)
            out[iy, ix] += (patch - out[iy, ix]) * mask
    # A stronger grain than a wall's: the pole weathers down to its sand.
    mean = out.mean((0, 1))
    out = mean + (out - mean) * 2.3
    v, u = np.mgrid[0:H, 0:W].astype(np.float32)
    blotch = smooth(W, H, 2, 4)
    mottle = smooth(W, H, 9, 18, 3)
    streak = np.clip(smooth(W, H, 9, 1, 3), 0, None)
    rings = np.exp(-((v / H - 0.5) ** 2) / 0.00001) * (0.6 + 0.4 * blotch)
    seam = np.exp(-(((u / W * 2) % 1 - 0.5) ** 2) / 0.00004)
    tone = 1 + 0.11 * blotch + 0.06 * mottle - 0.2 * streak - 0.14 * rings - 0.09 * seam
    out *= tone[..., None]
    out *= 1 + 0.011 * np.clip(blotch, 0, 1)[..., None] * np.array([1, 0.3, -1.4])  # (dust in the paler parts)
    im = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS)
    im.save(HERE / 'cast-pole.webp', quality=82, method=6)


main()
