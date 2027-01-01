"""Bake the Kew Gardens cut's stone wall (engine/facades/ashlar_mix.webp): small squared stones of many browns, greys and
rust laid at random heights with thin dark joints, as the 1930s parkway walls are.

usage: python3 scripts/facades/bake-ashlar-mix.py [out file] [preview.png]

Every stone is cut from the faces in `rough_stone.webp` (Poly Haven `rustic_stone_wall`, CC0, baked by bake.py), turned
or mirrored and given one of the wall's tones. The tile repeats every TILE_M m both ways (world/v2/mesh-base.ts `MASONRY`).
"""
import sys

import numpy as np
from PIL import Image

HERE = 'src/games/rally/engine/facades/'
SZ = 1024
TILE_M = 4.8
CELL = 16  # px, 7.5 cm
N = SZ // CELL
# Clean stone faces in the scan (px: left, top, right, bottom).
FACES = [
    (4, 26, 68, 76), (118, 24, 166, 78), (176, 28, 298, 76), (330, 28, 446, 78), (70, 92, 200, 168), (216, 92, 250, 166),
    (288, 92, 342, 166), (360, 92, 382, 170), (396, 92, 480, 164), (8, 188, 78, 220), (90, 186, 146, 218),
    (152, 186, 226, 220), (244, 184, 306, 218), (326, 184, 396, 220), (450, 186, 508, 220), (30, 244, 210, 290),
    (230, 240, 334, 292), (354, 234, 460, 288), (8, 308, 58, 364), (82, 314, 120, 356), (136, 314, 276, 362),
    (292, 310, 380, 364), (396, 312, 480, 362), (46, 380, 158, 446), (174, 384, 254, 446), (284, 384, 340, 442),
    (360, 384, 500, 444),
]
# The stones' tones (sRGB) and how often each comes.
TONES = [
    ((126, 104, 76), 7), ((112, 96, 74), 7), ((140, 112, 74), 5), ((104, 98, 88), 6), ((88, 86, 82), 4),
    ((128, 120, 104), 3), ((124, 82, 54), 3), ((74, 66, 58), 3), ((150, 128, 92), 2),
]
MEAN = np.array([112, 97, 78], float)
JOINT = np.array([58, 51, 43], float)


def split(rng, total, lo, hi):
    """Lengths of lo..hi that add up to `total`."""
    while True:
        out = []
        while sum(out) < total:
            out.append(int(rng.integers(lo, hi + 1)))
        out[-1] -= sum(out) - total
        if out[-1] >= lo:
            return out


def layout(rng):
    """Stones as (x, y, w, h) in cells on the repeating grid: broken courses, each block one stone or a few fitted in."""
    out = []
    y = 0
    for h in split(rng, N, 4, 8):
        x = int(rng.integers(0, N))
        for w in split(rng, N, 5, 11):
            cuts = [(0, 0, w, h)]
            if h >= 5 and rng.random() < 0.85:
                a = int(rng.integers(2, h - 1))
                cuts = [(0, 0, w, a), (0, a, w, h - a)]
            for cx, cy, cw, ch in cuts:
                if cw >= 7 or (cw >= 6 and ch <= 3 and rng.random() < 0.6):
                    b = int(rng.integers(3, cw - 2))
                    out += [(x + cx, y + cy, b, ch), (x + cx + b, y + cy, cw - b, ch)]
                else:
                    out.append((x + cx, y + cy, cw, ch))
            x += w
        y += h
    return out


def wave(rng, n, amp):
    """A slow wobble for a stone's edge (px)."""
    k = max(2, n // 14)
    return np.interp(np.linspace(0, k - 1, n), np.arange(k), rng.uniform(-amp, amp, k))


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else HERE + 'ashlar_mix.webp'
    rng = np.random.default_rng(1935)
    scan = Image.open(HERE + 'rough_stone.webp').convert('RGB')
    img = np.ones((SZ, SZ, 3)) * JOINT
    img *= rng.normal(1, 0.1, (SZ, SZ, 1))
    weights = np.array([t[1] for t in TONES], float)
    for x, y, w, h in layout(rng):
        pw, ph = w * CELL, h * CELL
        # a face at about its own scale, filling the stone
        l, t, r, b = FACES[rng.integers(len(FACES))]
        turned = (pw > ph) != (r - l > b - t) and rng.random() < 0.8
        fw, fh = (ph, pw) if turned else (pw, ph)
        k = max(fw / (r - l), fh / (b - t), 1.0)
        cw, ch = fw / k, fh / k
        cx = l + rng.random() * (r - l - cw)
        cy = t + rng.random() * (b - t - ch)
        face = scan.resize((fw, fh), Image.LANCZOS, (cx, cy, cx + cw, cy + ch))
        if turned:
            face = face.transpose(Image.ROTATE_90)
        if rng.random() < 0.5:
            face = face.transpose(Image.FLIP_LEFT_RIGHT)
        a = np.asarray(face, float)
        tone = np.array(TONES[rng.choice(len(TONES), p=weights / weights.sum())][0], float)
        tone = (MEAN + (tone - MEAN) * 0.62) * rng.uniform(0.88, 1.12)
        mean = a.reshape(-1, 3).mean(0)
        a = tone + (a * (tone / mean) - tone) * 1.15
        # the edge: a thin joint, rounded corners, a lit upper and a shaded lower arris
        yy, xx = np.mgrid[0:ph, 0:pw].astype(float)
        g = 1.1
        dl = xx - g - wave(rng, ph, 1.2)[:, None]
        dr = pw - 1 - xx - g - wave(rng, ph, 1.2)[:, None]
        dt = yy - g - wave(rng, pw, 1.2)[None, :]
        db = ph - 1 - yy - g - wave(rng, pw, 1.2)[None, :]
        dx, dy = np.minimum(dl, dr), np.minimum(dt, db)
        d = np.where((dx < 5) & (dy < 5), 5 - np.hypot(5 - dx, 5 - dy), np.minimum(dx, dy))
        m = np.clip(d, 0, 1)[..., None]
        light = 1 + 0.16 * np.clip(1 - dt / 4, 0, 1) - 0.3 * np.clip(1 - db / 5, 0, 1) - 0.1 * np.clip(1 - dx / 4, 0, 1)
        a = a * light[..., None]
        iy, ix = (y * CELL + np.arange(ph)) % SZ, (x * CELL + np.arange(pw)) % SZ
        at = np.ix_(iy, ix)
        img[at] = img[at] * (1 - m) + a * m
    im = Image.fromarray(np.clip(img, 0, 255).astype('uint8'))
    im.save(out, quality=80, method=6)
    lin = (np.asarray(im, float) / 255) ** 2.2
    print(out, im.size, 'mean', [round(v) for v in (lin.reshape(-1, 3).mean(0) ** (1 / 2.2) * 255)])
    if len(sys.argv) > 2:
        im.save(sys.argv[2])


if __name__ == '__main__':
    main()
