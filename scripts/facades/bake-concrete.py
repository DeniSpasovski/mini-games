"""Bake the cast-concrete tiles of the road engine v2 walls and structures (engine/facades/cast-concrete*.webp) from the
Poly Haven (CC0) scan `concrete_wall_008`: smooth, light, slightly weathered cast concrete (the parkway's retaining walls).

usage: python3 -I scripts/facades/bake-concrete.py <dir with concrete_wall_008/concrete_wall_008_{diff,nor_gl,rough}_2k.jpg> [out dir]
(the scan lives in sources/rally/polyhaven/concrete_wall_008/)

The whole 2.71 m scan per tile (`CAST_SCAN_M` in world/v2/mesh.ts); Poly Haven scans tile seamlessly, the resize keeps that
(it wraps). Colour: mostly grey with a little of the scan's own warmth, brought to the mean brightness of the old `block`
tile, so the walls' vertex colours keep their look. Normal: RGB OpenGL (three.js' convention), its relief kept. Roughness:
the scan's pattern around a dull mean (raw scans read wet under a low sun).
"""
import os
import sys

import numpy as np
from PIL import Image

PID = 'concrete_wall_008'
SZ = 1024
ROUGH_SZ = 512
# mean sRGB brightness of the old `block` tile (the vertex colours were chosen against it), colour kept, contrast
LUM = 0.78
SAT = 0.15
CONTRAST = 1.15
# roughness mean and spread (p5..p95)
ROUGH = (0.9, 0.12)
LUMA = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def load(src, kind):
    for p in (os.path.join(src, PID, f'{PID}_{kind}_2k.jpg'), os.path.join(src, f'{PID}_{kind}_2k.jpg')):
        if os.path.exists(p):
            return Image.open(p).convert('RGB')
    raise SystemExit(f'missing {PID}_{kind}_2k.jpg in {src}')


def wrap_resize(im, sz):
    """Resize a tileable image so it still tiles: pad by wrapping, resize, crop the centre."""
    a = np.asarray(im)
    h, w = a.shape[:2]
    pad = h // 16
    big = np.pad(a, ((pad, pad), (pad, pad), (0, 0)), mode='wrap')
    s = sz / h
    out = Image.fromarray(big).resize((round(big.shape[1] * s), round(big.shape[0] * s)), Image.LANCZOS)
    p = round(pad * s)
    return np.asarray(out)[p : p + sz, p : p + sz]


def main():
    src = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else 'src/games/rally/engine/facades'
    os.makedirs(out, exist_ok=True)

    a = wrap_resize(load(src, 'diff'), SZ).astype(np.float32) / 255
    L = (a * LUMA).sum(2, keepdims=True)
    a = L + (a - L) * SAT
    a = a * (LUM / L.mean())
    m = a.mean()
    a = np.clip((a - m) * CONTRAST + m, 0, 1)
    Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(os.path.join(out, 'cast-concrete.webp'), quality=85, method=6)

    n = wrap_resize(load(src, 'nor_gl'), SZ).astype(np.float32) / 255 * 2 - 1
    n /= np.linalg.norm(n, axis=2, keepdims=True) + 1e-6
    Image.fromarray(((n * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8)).save(
        os.path.join(out, 'cast-concrete_n.webp'), quality=92, method=6
    )

    r = wrap_resize(load(src, 'rough'), ROUGH_SZ).astype(np.float32)[..., 0] / 255
    lo, hi = np.percentile(r, [5, 95])
    r = ROUGH[0] + (r - (lo + hi) / 2) / max(hi - lo, 1e-3) * ROUGH[1]
    r = np.clip(r, 0, 1)
    Image.fromarray((r * 255 + 0.5).astype(np.uint8), 'L').save(os.path.join(out, 'cast-concrete_r.webp'), quality=85, method=6)
    print('cast-concrete', PID, f'mean {a.mean():.3f}', f'rough {r.mean():.3f}')


if __name__ == '__main__':
    main()
