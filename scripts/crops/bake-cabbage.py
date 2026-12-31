"""Draws the leaves of the garden cabbages (src/games/rally/assets/builders/cabbage/leaf.webp and leaf-n.webp): our own
picture, no photo in it. Left half: an outer leaf, blue-green under its wax, spread open; right half: a paler leaf of the
head. Stem at the bottom, ribs and veins branching to the rim, the leaf puckered between them.

usage: python3 -I scripts/crops/bake-cabbage.py
Output: 1024 x 512 px colour with the outline in its alpha; 512 x 256 px normal map (OpenGL).
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

OUT = Path(__file__).resolve().parents[2] / 'src/games/rally/assets/builders/cabbage'
SIZE = 512
S = SIZE * 2  # drawn at twice the size


def noise(rng, cell, octaves=3):
    """Smooth noise about 0 (-1..1), its largest features `cell` px of the output."""
    out = np.zeros((S, S), np.float32)
    amp = 1.0
    for o in range(octaves):
        n = max(3, round(SIZE / cell * 2**o) + 3)
        grid = rng.uniform(-1, 1, (n, n)).astype(np.float32)
        big = nd.zoom(grid, S / (n - 3) if n > 3 else S, order=3)
        out += amp * big[:S, :S]
        amp *= 0.5
    return out / (2 - 0.5 ** (octaves - 1))


def cells(rng, size):
    """The net of the finest veins: 0 on a vein to 1 in the middle of a mesh `size` px of the output wide."""
    n = round((SIZE / size) ** 2 * 1.3)
    pts = rng.uniform(-0.05, 1.05, (n, 2)) * S
    from scipy.spatial import cKDTree
    y, x = np.mgrid[0:S:2, 0:S:2]
    d, _ = cKDTree(pts).query(np.stack([y, x], -1).reshape(-1, 2), k=2)
    e = ((d[:, 1] - d[:, 0]) / (size * 2)).reshape(S // 2, S // 2)
    return np.clip(nd.zoom(e, 2, order=1), 0, 1).astype(np.float32)


def outline(t, head):
    """Half width of the leaf (share of its length) at t = 0 (stem) .. 1 (tip): round, broadest past the middle."""
    broad = np.maximum(np.sin(np.pi * np.clip(t, 0, 1) ** (0.92 if head else 1.12)), 0) ** (0.5 if head else 0.62)
    s = np.clip(t / 0.42, 0, 1)
    return 0.46 * broad * (0.07 + 0.93 * s * s * (3 - 2 * s))


def draw_leaf(rng, head):
    ribs = Image.new('F', (S, S))
    pen = ImageDraw.Draw(ribs)

    def vein(x, y, a, length, width, bend, level):
        """A vein from (x, y) in direction a (0 = to the tip), thinning, turning by `bend`, with its own branches."""
        steps = max(6, int(length / 8))
        every = max(4, round(steps / (7 if level == 0 else 5)))
        side = rng.choice([-1, 1])
        for i in range(steps):
            f = i / steps
            w = width * (1 - 0.8 * f)
            nx, ny = x + np.sin(a) * length / steps, y - np.cos(a) * length / steps
            value = [1.0, 0.8, 0.5, 0.32][level] * (1 - 0.35 * f)
            pen.line([(x, y), (nx, ny)], fill=float(value), width=max(1, round(w)))
            r = w / 2
            pen.ellipse([nx - r, ny - r, nx + r, ny + r], fill=float(value))
            x, y = nx, ny
            a += bend / steps + (rng.normal(0, 0.012) if level else 0)
            if level and level < 3 and i and i % every == 0:
                side = -side
                branch(x, y, a, side, length * (1 - f) * rng.uniform(0.5, 0.7), w, level)
        return x, y

    later = []

    def branch(x, y, a, side, length, w, level):
        later.append((x, y, a + side * rng.uniform(0.6, 0.85), length, max(1.0, w * 0.6), -side * 0.35, level + 1))

    # The side ribs first, each from the midrib to the rim, then what branches off them; the midrib over all.
    pairs = 7
    for k in range(pairs):
        for side in (-1, 1):
            t = 0.07 + 0.78 * (k + (0.25 if side > 0 else 0) + rng.uniform(-0.12, 0.12)) / pairs
            reach = S * (0.54 - 0.32 * t) * rng.uniform(0.92, 1.08)
            later.append((S / 2, S * (0.98 - 0.96 * t), side * (1.02 - 0.45 * t), reach,
                          S * (0.02 - 0.012 * t), -side * 0.42, 1))
    while later:
        x, y, a, length, w, bend, level = later.pop(0)
        if length > 12:
            vein(x, y, a, length, w, bend, level)
    vein(S / 2, S * 0.995, 0, S * 0.93, S * (0.05 if head else 0.044), 0, 0)
    ribs = np.asarray(ribs, np.float32)

    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    t = (0.985 - y) / 0.965
    across = x - 0.5
    # Its rim: waves, small teeth, a tear or two.
    angle = np.arctan2(across, t - 0.45)
    rim = np.zeros_like(x)
    for freq, amp in ((5, 0.012), (9, 0.011), (17, 0.007), (31, 0.004)):
        rim += amp * np.sin(angle * freq + rng.uniform(0, 7))
    inside = outline(t, head) + rim * np.clip(t * 4, 0, 1) - np.abs(across)
    alpha = np.clip(inside * S / 2 + 0.5, 0, 1) * (t > 0) * (t < 1)
    if not head:
        # (caterpillars)
        for _ in range(7):
            hy, hx = rng.uniform(0.15, 0.6), rng.uniform(0.2, 0.8)
            r = rng.uniform(0.006, 0.016)
            d = np.hypot((x - hx), (y - hy) * rng.uniform(0.7, 1.4)) + 0.004 * noise(rng, 14, 2)
            alpha *= np.clip((d - r) * S / 2 + 0.5, 0, 1) if ribs[int(hy * S), int(hx * S)] < 0.3 else 1

    soft = nd.gaussian_filter(ribs, S * 0.0015)
    near = nd.gaussian_filter(ribs, S * 0.012)
    net, fine = cells(rng, 26), cells(rng, 10)
    # Height: bulging between the veins, which lie sunk in it; the midrib and the thick ribs stand proud.
    bulge = nd.gaussian_filter(np.sqrt(net), S * 0.003)
    height = (0.55 * bulge + 0.16 * np.sqrt(fine) + 0.8 * noise(rng, 90)) * (1 - np.clip(near * 2.2, 0, 0.85))
    height += 1.1 * nd.gaussian_filter(np.clip(ribs - 0.55, 0, 1), S * 0.004) * 2
    height *= S * 0.0062 if not head else S * 0.0042

    wax, deep, pale, old = (
        [np.array(c, np.float32) / 255 for c in ((118, 134, 113), (70, 89, 63), (204, 210, 178), (158, 152, 92))]
        if not head else
        [np.array(c, np.float32) / 255 for c in ((150, 166, 128), (106, 130, 84), (208, 214, 178), (172, 174, 116))])
    k = np.clip(0.55 + 0.5 * noise(rng, 120) + 0.22 * noise(rng, 22) + 0.12 * (bulge - 0.6), 0, 1)[..., None]
    rgb = deep * (1 - k) + wax * k
    vein_net = np.clip(1 - net * 5, 0, 1) * 0.22 + np.clip(1 - fine * 4, 0, 1) * 0.1
    v = np.clip(np.maximum(soft * 0.95, vein_net), 0, 1)[..., None]
    rgb = rgb * (1 - v) + pale * v
    # Darker down in the creases beside the ribs and towards the stem, where the leaves over it keep the light off.
    crease = np.clip(near * 1.6 - soft * 1.8, 0, 1)
    rgb *= (1 - 0.3 * crease - 0.1 * (1 - bulge))[..., None]
    rgb *= (0.72 + 0.28 * np.clip(t * 2.2, 0, 1))[..., None]
    # The rim: thin and paler, yellowing here and there.
    edge = np.clip(1 - inside * 38, 0, 1)
    spots = np.clip(noise(rng, 60) * 1.6 - 0.3, 0, 1) * np.clip(1 - inside * 9, 0, 1)
    m = np.clip(0.35 * edge + 0.7 * spots, 0, 0.8)[..., None]
    rgb = rgb * (1 - m) + old * m
    grain = noise(rng, 4, 2)[..., None] * 0.035
    rgb = np.clip(rgb * (1 + grain), 0, 1)

    gy, gx = np.gradient(nd.gaussian_filter(height, 1.2))
    n = np.stack([-gx, gy, np.ones_like(gx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    # (the leaf's colour goes on past its outline: no dark fringe in the smaller mips)
    far = nd.distance_transform_edt(alpha < 0.9, return_distances=False, return_indices=True)
    rgb = rgb[far[0], far[1]]
    return rgb, alpha, n


def shrink(a, size):
    f = S // size
    return a.reshape(size, f, size, f, -1).mean((1, 3))


def main():
    OUT.mkdir(exist_ok=True)
    halves = [draw_leaf(np.random.default_rng(seed), head) for seed, head in ((5, False), (8, True))]
    colour = np.concatenate([shrink(np.dstack([rgb, a]), SIZE) for rgb, a, _ in halves], 1)
    normal = np.concatenate([shrink(n, SIZE // 2) for *_, n in halves], 1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    Image.fromarray(np.uint8(np.round(colour * 255)), 'RGBA').save(
        OUT / 'leaf.webp', quality=82, alpha_quality=90, method=6, exact=True)
    Image.fromarray(np.uint8(np.round(normal * 127.5 + 127.5))).save(OUT / 'leaf-n.webp', quality=82, method=6)
    for f in ('leaf.webp', 'leaf-n.webp'):
        print(f, (OUT / f).stat().st_size)


if __name__ == '__main__':
    main()
