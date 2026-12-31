"""Bakes the clipped face of a hedge (src/games/rally/assets/builders/hedge/face.webp and face-n.webp) from the leaf
sprigs of the bush pack (tree-packs/bush-leaf*.webp, CC BY 4.0, THIRD-PARTY.md): sprigs laid over one another from the
dark inside of the hedge out to its clipped face.

usage: python3 -I scripts/plants/bake-hedge.py
Output: 512 px = 0.7 m of face; repeats both ways; the normal map is 256 px (OpenGL, like the pack's).
"""

from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parents[2] / 'src/games/rally/assets/builders'
SIZE = 512
WORK = SIZE * 2  # composed at twice the size
SPRIGS = 560
rng = np.random.default_rng(11)


def main():
    leaf = Image.open(HERE / 'tree-packs/bush-leaf.webp').convert('RGBA')
    normal = Image.open(HERE / 'tree-packs/bush-leaf-n.webp').convert('RGB').resize(leaf.size, Image.BICUBIC)
    q = leaf.width // 2
    cells = [(x, y, x + q, y + q) for y in (0, q) for x in (0, q)]
    rgb = np.full((WORK, WORK, 3), (0.004, 0.007, 0.003), np.float32)
    nor = np.zeros((WORK, WORK, 3), np.float32)
    nor[..., 2] = 1
    for i in range(SPRIGS):
        depth = i / SPRIGS  # 0 = inside, 1 = the face
        cell = cells[rng.integers(4)]
        turn = rng.uniform(0, 360)
        size = round(q * rng.uniform(0.95, 1.3))
        art = leaf.crop(cell).resize((size, size), Image.LANCZOS).rotate(turn, Image.BICUBIC, expand=True)
        bump = normal.crop(cell).resize((size, size), Image.LANCZOS).rotate(turn, Image.BICUBIC, expand=True)
        a = np.asarray(art, np.float32) / 255
        n = np.asarray(bump, np.float32) / 127.5 - 1
        # The pixels turn with the picture, and so must the directions in them; each sprig leans its own way.
        c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn))
        lean = rng.normal(0, 0.32, 2)
        n = np.stack([n[..., 0] * c - n[..., 1] * s + lean[0], n[..., 0] * s + n[..., 1] * c + lean[1], n[..., 2]], -1)
        n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-6
        lit = (0.06 + 1.1 * depth**2.2) * rng.uniform(0.75, 1.15)
        warm = rng.normal(0, 0.05)
        col = a[..., :3] ** 2.2 * lit * np.array([1 + warm, 1, 1 - warm])
        h, w = a.shape[:2]
        iy, ix = np.ix_((rng.integers(WORK) + np.arange(h)) % WORK, (rng.integers(WORK) + np.arange(w)) % WORK)
        on = (a[..., 3] > 0.5)[..., None]
        # (leaves only: the clipped twigs end behind them)
        on &= (a[..., 0] < a[..., 1] * 0.98)[..., None]
        # (the shadow of the sprig on what lies under it)
        for d in (4, 9, 15):
            rgb[(iy + d) % WORK, ix] *= np.where(on, 0.76, 1)
        # Leaves turned up catch more of the sky.
        col = col * (1 + 0.45 * n[..., 1:2])
        rgb[iy, ix] = np.where(on, col, rgb[iy, ix])
        nor[iy, ix] = np.where(on, n, nor[iy, ix])

    # No large light and dark patches: the tile must not show along a hedge.
    def broad(x):
        f = np.fft.fftfreq(WORK) * WORK
        keep = np.exp(-(f[:, None] ** 2 + f[None] ** 2) / 2 / 2.6**2)
        return np.stack([np.fft.ifft2(np.fft.fft2(x[..., c]) * keep).real for c in range(x.shape[-1])], -1)

    lum = broad(rgb)
    rgb = (rgb * (lum.mean((0, 1)) / np.maximum(lum, 1e-3))).astype(np.float32)
    nor[..., :2] -= broad(nor[..., :2]).astype(np.float32)

    def down(x, k):
        m = WORK // k
        return x.reshape(k, m, k, m, 3).mean((1, 3))

    # The pack's leaves are a strong green: down to a real hedge's (red / green about 0.65, blue / green 0.3).
    rgb = rgb @ np.array([[0.8, 0.02, 0.07], [0.22, 0.86, 0.19], [0, 0.02, 0.7]])
    out = HERE / 'hedge'
    out.mkdir(exist_ok=True)
    face = np.clip(down(rgb, SIZE), 0, 1) ** (1 / 2.2)
    Image.fromarray((face * 255 + 0.5).astype(np.uint8)).save(out / 'face.webp', quality=82, method=6)
    n = down(nor, SIZE // 2)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    Image.fromarray(((n + 1) * 127.5 + 0.5).astype(np.uint8)).save(out / 'face-n.webp', quality=82, method=6)
    print('mean', (face**2.2).mean((0, 1)).round(4))


main()
