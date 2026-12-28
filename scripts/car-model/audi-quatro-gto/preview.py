"""
Quick perspective picture of the body without the game: python3 -I preview.py <out.png> [cell 0.014] [view ...]
Views: front34 front side rear34 rear top (default: all, on one sheet).
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, '..', 'norma-m20-fc')]
import cv2  # noqa: E402
import numpy as np  # noqa: E402

import build  # noqa: E402

VIEWS = {
    'nose': ((2.4, 1.1, 3.0), (0.45, 0.45, 0.5), 32),
    'tail': ((2.0, 1.1, -5.6), (0.2, 0.55, -3.3), 32),
    'photo1': ((6.2, 1.15, 8.2), (0.2, 0.55, -1.2), 26),
    'photo2': ((7.6, 1.5, -10.0), (0.1, 0.6, -1.4), 21),
    'right': ((-7, 1.0, 1.5), (0, 0.55, -1.3), 34),  # camera, target, field of view (degrees)
    'front34': ((3.9, 1.0, 6.9), (0.1, 0.5, -1.3), 30),
    'front': ((0, 1.0, 10.5), (0, 0.6, 0), 14),
    'side': ((22, 0.7, -1.37), (0, 0.62, -1.37), 12.6),
    'rear34': ((4.2, 1.7, -8.4), (0.1, 0.5, -1.5), 30),
    'rear': ((0, 1.0, -14), (0, 0.6, 0), 12),
    'top': ((0, 22, -1.37), (0, 0, -1.3701), 12.6),
}  # fmt: skip
COLOURS = {
    'body': (232, 230, 226), 'bodyred': (196, 30, 24), 'bodygrey': (150, 146, 142), 'bodychar': (48, 48, 54), 'glass': (40, 52, 60),
    'bodylamp': (195, 199, 203), 'tailweave': (150, 20, 18), 'tail': (180, 40, 34), 'interior': (70, 72, 76), 'steel': (150, 150, 150), 'mirror': (170, 180, 190),
}  # fmt: skip


def draw(tris, part, view, w=1100, h=520):
    eye, at, fov = VIEWS[view]
    eye, at = np.array(eye, float), np.array(at, float)
    f = at - eye
    f /= np.linalg.norm(f)
    r = np.cross(f, (0, 1, 0) if abs(f[1]) < 0.99 else (1, 0, 0))
    r /= np.linalg.norm(r)
    u = np.cross(r, f)
    p = tris - eye
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    keep = (n * (tris[:, 0] - eye)).sum(1) < 0
    p, n, part = p[keep], n[keep], part[keep]
    z = p @ f
    k = w / 2 / np.tan(np.radians(fov) / 2)
    q = np.stack([w / 2 + k * (p @ r) / z, h / 2 - k * (p @ u) / z], -1)
    light = np.array([0.45, 0.8, 0.4 if f[2] < 0.2 else -0.4])
    light /= np.linalg.norm(light)
    base = np.array([COLOURS.get(m, (26, 27, 30)) for m in build.MATERIALS], float)[part]
    col = base * (0.42 + 0.58 * np.clip(n @ light, 0, 1))[:, None]
    img = np.full((h, w, 3), (120, 128, 136), np.uint8)
    for i in np.argsort(-z.mean(1)):
        cv2.fillConvexPoly(img, np.round(q[i] * 16).astype(np.int32), col[i], shift=4)
    cv2.putText(img, view, (8, 20), 0, 0.6, (255, 255, 0), 1)
    return img


if __name__ == '__main__':
    out = sys.argv[1]
    cell = float(sys.argv[2]) if len(sys.argv) > 2 else 0.014
    names = sys.argv[3:] or list(VIEWS)
    tris, part = build.build(cell, shift=False)
    from solids import both, lathe

    for z in (0, -build.body.WHEELBASE):  # stand-in wheels (the game draws its own)
        for name, prof in (('trim', [(0, 0.31), (0.25, 0.31), (0.275, 0.285), (0.275, 0.24)]), ('body', [(0.2, 0.245), (0.277, 0.245), (0.25, 0.22), (0.235, 0.05)])):
            t = both(lathe((0.69, 0.31, z), (1, 0, 0), prof, sides=48))
            tris = np.concatenate([tris, t])
            part = np.concatenate([part, np.full(len(t), build.MATERIALS.index(name), part.dtype)])
    pics = [draw(tris, part, v) for v in names]
    if len(pics) % 2 and len(pics) > 1:
        pics.append(np.zeros_like(pics[0]))
    rows = [np.hstack(pics[i : i + 2]) for i in range(0, len(pics), 2)] if len(pics) > 1 else pics
    cv2.imwrite(out, np.vstack(rows)[:, :, ::-1])
