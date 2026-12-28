"""
Makes the Click Click Connect table texture: felt with leaves and paw prints pressed into it, a tile that repeats without a seam.
It is only light and shade (white or black with alpha), so one file goes over every table colour (game/connect.css).

    python3 scripts/click-click-connect/table.py        -> src/games/click-click-connect/assets/table.webp

Needs numpy, scipy and pillow. Made from code; nothing is downloaded.
"""
import math
import os

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter

N = 640
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/games/click-click-connect/assets/table.webp')
rng = np.random.default_rng(12)
yy, xx = np.mgrid[0:N, 0:N].astype(float)


def local(cx, cy, turn, size):
    """Tile coordinates round a motif, wrapped at the edges, in units of its size."""
    dx, dy = (xx - cx + N / 2) % N - N / 2, (yy - cy + N / 2) % N - N / 2
    c, s = math.cos(turn), math.sin(turn)
    return (dx * c + dy * s) / size, (-dx * s + dy * c) / size


def paw(u, v):
    m = (u / 0.62) ** 2 + ((v - 0.3) / 0.5) ** 2 < 1
    for a, b in ((-0.72, -0.22), (-0.27, -0.62), (0.27, -0.62), (0.72, -0.22)):
        m |= ((u - a) / 0.21) ** 2 + ((v - b) / 0.29) ** 2 < 1
    return m


def leaf(u, v):
    """A long leaf with a rib and side veins."""
    t = (v + 1) / 2
    w = 0.5 * np.sin(np.pi * np.clip(t, 0, 1) ** 0.8) * (t > 0) * (t < 1)
    veins = np.abs((v + np.abs(u) * 0.8) * 5 % 1 - 0.5) < 0.06
    return (np.abs(u) < w) & (np.abs(u) > 0.03) & ~(veins & (np.abs(u) < w * 0.85))


def frond(u, v):
    """A palm leaf: a rib with narrow leaflets on both sides."""
    m = (np.abs(u) < 0.03) & (np.abs(v) < 0.95)
    for i in range(8):
        b = 0.6 - i * 0.19
        size = 0.62 * math.sin(math.pi * (0.22 + i * 0.09)) + 0.06
        x, y = np.abs(u) - 0.05, -(v - b)
        along, across = x * 0.82 + y * 0.57, -x * 0.57 + y * 0.82
        m |= ((along - size / 2) / (size / 2)) ** 2 + (across / 0.065) ** 2 < 1
    return m


mask = np.zeros((N, N), bool)
spots = []
for size, make, count in ((92, frond, 5), (74, leaf, 8), (34, paw, 9), (46, leaf, 10)):
    for _ in range(4000):
        if count == 0:
            break
        x, y = rng.uniform(0, N, 2)
        if all(math.hypot((x - a + N / 2) % N - N / 2, (y - b + N / 2) % N - N / 2) > (size + s) * 0.86 for a, b, s in spots):
            spots.append((x, y, size))
            mask |= make(*local(x, y, rng.uniform(0, 6.28), size))
            count -= 1

big = np.tile(mask, (3, 3))
inside = distance_transform_edt(big)[N:2 * N, N:2 * N]
height = gaussian_filter(np.minimum(inside, 7.0) / 7, 1.4, mode='wrap')

# felt: short fibres in every direction
felt = np.zeros((N, N))
for i in range(10):
    f = np.fft.fft2(rng.normal(size=(N, N)))
    ky, kx = np.meshgrid(np.fft.fftfreq(N), np.fft.fftfreq(N), indexing='ij')
    a = math.pi * i / 10
    along, across = kx * math.cos(a) + ky * math.sin(a), -kx * math.sin(a) + ky * math.cos(a)
    felt += np.fft.ifft2(f * np.exp(-(along / 0.03) ** 2 - (across / 0.26) ** 2)).real
felt /= felt.std()
mottle = gaussian_filter(rng.normal(size=(N, N)), 26, mode='wrap')
mottle /= mottle.std()

light = lambda h: (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * -0.75 + (np.roll(h, 1, 1) - np.roll(h, -1, 1)) * -0.45  # noqa: E731
shade = light(height) * 0.5 + height * -0.075 + felt * 0.028 + mottle * 0.018
out = np.zeros((N, N, 4), np.uint8)
out[..., :3] = np.where(shade > 0, 255, 0)[..., None]
out[..., 3] = np.clip(np.abs(shade), 0, 0.5) * 255
Image.fromarray(out).save(OUT, quality=30, alpha_quality=40, method=6)
print(f'{OUT}: {os.path.getsize(OUT) / 1024:.0f} KB')
