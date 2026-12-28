"""
Makes the Click Click Connect table textures: felt with shapes pressed into it, a tile that repeats without a seam. Leaves and
paw prints lie under the animal cards, tyre tracks, wheels, nuts, bolts and spanners under the cars.
They are only light and shade (white or black with alpha), so each goes over every table colour (game/connect.css).

    python3 scripts/click-click-connect/table.py        -> src/games/click-click-connect/assets/table{,-cars}.webp

Needs numpy, scipy and pillow. Made from code; nothing is downloaded.
"""
import math
import os

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter

N = 640
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/games/click-click-connect/assets')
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


def ring(d, r, w):
    return np.abs(d - r) < w / 2


def wheel(u, v):
    """A tyre with tread blocks round it, and a five spoke rim with its nuts."""
    d, a = np.hypot(u, v), np.arctan2(v, u)
    edge = (d > 0.9) & ((a / math.tau * 30 + (d - 0.9) * 2) % 1 < 0.24)
    m = (d < 0.98) & (d > 0.63) & ~edge & (np.abs(d - 0.8) > 0.018)
    turn = (a / math.tau * 5 % 1 - 0.5) * math.tau / 5
    m |= ring(d, 0.545, 0.07) | (np.abs(d * np.sin(turn)) < 0.115 - 0.06 * d) & (d < 0.55)
    m |= d < 0.24
    m &= np.hypot(u, v) > 0.07
    for i in range(5):
        x, y = 0.155 * math.cos(math.tau * i / 5), 0.155 * math.sin(math.tau * i / 5)
        m &= np.hypot(u - x, v - y) > 0.035
    return m


def hexagon(u, v, r):
    return np.maximum(np.abs(u), np.abs(u) * 0.5 + np.abs(v) * 0.866) < r


def nut(u, v):
    return hexagon(u, v, 0.8) & (np.hypot(u, v) > 0.42)


def bolt(u, v):
    """A bolt from the side: a head and a threaded shank."""
    shank = (np.abs(u) < 0.23) & (v > -0.42) & (v < 0.95)
    thread = (v > 0.0) & (np.abs(u) > 0.11) & (v * 6 % 1 < 0.45)
    head = (np.abs(u) < 0.46) & (v > -0.9) & (v < -0.48) & (np.abs(np.abs(u) - 0.21) > 0.025)
    return head | (shank & ~thread)


def spanner(u, v):
    """An open end above, a ring end below."""
    m = (np.abs(u) < 0.115) & (np.abs(v) < 0.6)
    top, low = np.hypot(u, v + 0.7), np.hypot(u, v - 0.72)
    m |= (top < 0.29) & ~((np.abs(u) < 0.125) & (v < -0.66))
    return (m | (low < 0.25)) & ~hexagon(u, v - 0.72, 0.135)


def track(shift, half=32):
    """A tyre track that winds from corner to corner and meets itself at the edges: (its tread, how far each pixel is from it)."""
    bend, k = 46.0, math.tau / N
    slope = 1 + bend * k * np.cos(k * yy)
    across = ((xx - yy - bend * np.sin(k * yy) - shift + N / 2) % N - N / 2) / np.sqrt(1 + slope**2)
    step = np.sqrt(1 + (1 + bend * k * np.cos(k * np.arange(N))) ** 2)
    along = (np.cumsum(step) / step.sum() * 34)[:, None] + across * slope / np.sqrt(1 + slope**2) * 34 / step.sum()
    u = across / half
    blocks = (along + np.abs(u) * 0.9) % 1 < 0.64
    grooves = (np.abs(u) < 0.06) | (np.abs(np.abs(u) - 0.6) < 0.05)
    return (np.abs(u) < 1) & blocks & ~grooves, np.abs(across) - half


def scatter(rng, shapes, mask, free, apart=0.86):
    """Lays `shapes` (size, shape, count) at random places clear of one another and of whatever `free` is short of."""
    spots = []
    for size, make, count in shapes:
        for _ in range(4000):
            if count == 0:
                break
            x, y = rng.uniform(0, N, 2)
            if free[int(y), int(x)] < size * 0.9:
                continue
            if all(math.hypot((x - a + N / 2) % N - N / 2, (y - b + N / 2) % N - N / 2) > (size + s) * apart for a, b, s in spots):
                spots.append((x, y, size))
                mask |= make(*local(x, y, rng.uniform(0, 6.28), size))
                count -= 1
    return mask


LEAVES = ((92, frond, 5), (74, leaf, 8), (34, paw, 9), (46, leaf, 10))
leaves = scatter(rng, LEAVES, np.zeros((N, N), bool), np.full((N, N), N))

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


def save(name, mask, deep=7.0):
    """Presses the shapes into the felt; `deep` = px from an edge to the flat bottom."""
    inside = distance_transform_edt(np.tile(mask, (3, 3)))[N:2 * N, N:2 * N]
    height = gaussian_filter(np.minimum(inside, deep) / deep, 1.4, mode='wrap')
    shade = light(height) * 0.5 + height * -0.075 + felt * 0.028 + mottle * 0.018
    out = np.zeros((N, N, 4), np.uint8)
    out[..., :3] = np.where(shade > 0, 255, 0)[..., None]
    out[..., 3] = np.clip(np.abs(shade), 0, 0.5) * 255
    file = os.path.join(OUT, name)
    Image.fromarray(out).save(file, quality=30, alpha_quality=40, method=6)
    print(f'{name}: {os.path.getsize(file) / 1024:.0f} KB')


GARAGE = ((92, wheel, 2), (66, wheel, 2), (72, spanner, 3), (46, bolt, 6), (24, nut, 8))
save('table.webp', leaves)
(left, near), (right, far) = track(0), track(176)
save('table-cars.webp', scatter(np.random.default_rng(4), GARAGE, left | right, np.minimum(near, far), 0.98), 4.0)
