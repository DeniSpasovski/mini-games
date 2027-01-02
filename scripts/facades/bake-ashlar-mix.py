"""Bake the Kew Gardens cut's stone wall (engine/facades/ashlar_mix.webp): long flat blocks, mostly yellow
tan with some grey and orange ones, in broken courses with thin joints, as the 1930s parkway walls are.

usage: python3 scripts/facades/bake-ashlar-mix.py [out file] [preview.png]

Every stone is cut from the faces in `rough_stone.webp` (Poly Haven `rustic_stone_wall`, CC0, baked by bake.py), turned
or mirrored and given one of the wall's tones. The tile repeats every 4.8 m both ways (world/v2/mesh-base.ts `MIXED_TILE`).
"""
import sys

import numpy as np
from PIL import Image

HERE = 'src/games/rally/engine/facades/'
SZ = 1024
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
# The stones' tones (sRGB) and how often each comes: mostly yellow tan, some grey, a few orange ones.
TONES = [
    ((158, 131, 97), 10), ((148, 124, 94), 9), ((170, 145, 110), 6), ((162, 127, 88), 5), ((143, 128, 105), 5),
    ((162, 120, 86), 3), ((134, 121, 103), 2), ((116, 98, 78), 2), ((180, 156, 116), 2), ((146, 104, 76), 0.5),
]
MEAN = np.array([152, 127, 96], float)
JOINT = np.array([92, 79, 64], float)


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
    """Stones as (x, y, w, h) in cells on the repeating grid: broken courses of long flat blocks, tall ones among them."""
    out = []
    y = 0
    for h in split(rng, N, 3, 6):
        x = int(rng.integers(0, N))
        for w in split(rng, N, 6, 13):
            rows = [h]
            if h >= 4 or rng.random() < 0.25:
                a = int(rng.integers(1 if rng.random() < 0.3 else 2, h - 1)) if h > 3 else 1
                rows = [a, h - a]
            cy = 0
            for ch in rows:
                lo = 3 if ch < 3 else 4
                n = 2 if w >= 2 * lo and (w > 8 or rng.random() < 0.6) else 1
                cuts = split(rng, w, lo, w - lo) if n == 2 else [w]
                cx = 0
                for cw in cuts:
                    out.append((x + cx, y + cy, cw, ch))
                    cx += cw
                cy += ch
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
        tone = (MEAN + (tone - MEAN) * 0.75) * rng.uniform(0.9, 1.1)
        # (the scan gives the grain, the tone most of the colour)
        a = a * 0.45 + a.mean(2, keepdims=True) * 0.55
        mean = a.reshape(-1, 3).mean(0)
        a = tone + (a * (tone / mean) - tone) * 0.85
        # the edge: a thin joint, rounded corners, a lit upper and a shaded lower arris
        yy, xx = np.mgrid[0:ph, 0:pw].astype(float)
        g = 0.7
        dl = xx - g - wave(rng, ph, 1.2)[:, None]
        dr = pw - 1 - xx - g - wave(rng, ph, 1.2)[:, None]
        dt = yy - g - wave(rng, pw, 1.2)[None, :]
        db = ph - 1 - yy - g - wave(rng, pw, 1.2)[None, :]
        dx, dy = np.minimum(dl, dr), np.minimum(dt, db)
        d = np.where((dx < 3) & (dy < 3), 3 - np.hypot(3 - dx, 3 - dy), np.minimum(dx, dy))
        m = np.clip(d, 0, 1)[..., None]
        light = 1 + 0.1 * np.clip(1 - dt / 3, 0, 1) - 0.24 * np.clip(1 - db / 3, 0, 1) - 0.06 * np.clip(1 - dx / 3, 0, 1)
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
