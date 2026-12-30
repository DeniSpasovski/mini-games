"""Ten-spoke rally rim, built here from numbers (no source model) -> wheel GLB for cars/shared/stl-wheel.ts.

    python scripts/car-model/rally-rim.py public/models/cars/lancer_evo_6_wheel.glb

A cast 18" rally wheel: a closed barrel with a drop centre and a rolled lip, ten chamfered spokes that lean out to the lip and
widen into it, a hub with five nuts in their pockets and a plain centre cap. Written in unit wheel space like
wheel-stl-to-glb.mjs (x = axle, outer face +x, 1 = tyre width; y / z 1 = tyre radius, bead seat at 0.62), from metres on the
Lancer's 235/40 R18. No `tyre` in it: the game builds its own (cars/shared/tyre-mesh.ts).
"""
import json
import struct
import sys

import numpy as np

W, R = 0.235, 0.316  # tyre width and radius the sizes below are for
SPOKES, SEG = 10, 56
CREASE = np.cos(np.radians(32))

parts = []


def lathe(profile, seg=SEG, at=(0, 0), start=0.0):
    """Turn a closed or open [x, r] profile round the axle (or round an axis parallel to it through `at`)."""
    a = start + np.linspace(0, 2 * np.pi, seg, endpoint=False)
    P = np.array([[(x, at[0] + r * np.cos(t), at[1] + r * np.sin(t)) for t in a] for x, r in profile])
    tris = []
    for i in range(len(P) - 1):
        for k in range(seg):
            j = (k + 1) % seg
            q = P[i, k], P[i, j], P[i + 1, j], P[i + 1, k]
            for t in ((q[0], q[1], q[2]), (q[0], q[2], q[3])):
                if np.linalg.norm(np.cross(t[1] - t[0], t[2] - t[0])) > 1e-12:
                    tris.append(t)
    parts.append(np.array(tris))


def spoke(angle):
    """A loft of a chamfered bar from the hub into the barrel. Stations: radius, back x, front x, half width at the back and front."""
    stations = [
        (0.050, 0.036, 0.0670, 0.0170, 0.0140),
        (0.066, 0.040, 0.0685, 0.0195, 0.0160),
        (0.071, 0.041, 0.0695, 0.0155, 0.0115),
        (0.080, 0.043, 0.0710, 0.0125, 0.0082),
        (0.095, 0.046, 0.0735, 0.0108, 0.0064),
        (0.125, 0.052, 0.0790, 0.0094, 0.0048),
        (0.155, 0.058, 0.0850, 0.0092, 0.0046),
        (0.170, 0.061, 0.0890, 0.0104, 0.0056),
        (0.179, 0.063, 0.0925, 0.0135, 0.0082),
        (0.185, 0.064, 0.0955, 0.0190, 0.0130),
        (0.190, 0.065, 0.0985, 0.0280, 0.0215),
    ]
    rings = []
    for r, b, f, hb, hf in stations:
        shoulder = f - 0.35 * (f - b)
        ring = [(b, -hb * 0.8), (b, hb * 0.8), (b + 0.004, hb), (shoulder, hb), (f - 0.0015, hf + 0.001), (f, hf - 0.0005),
                (f, -hf + 0.0005), (f - 0.0015, -hf - 0.001), (shoulder, -hb), (b + 0.004, -hb)]
        # Bent round the axle, so a wide end follows the barrel.
        rings.append([(x, r * np.cos(angle + t / r), r * np.sin(angle + t / r)) for x, t in ring])
    P = np.array(rings)
    n = P.shape[1]
    tris = []
    for i in range(len(P) - 1):
        for k in range(n):
            j = (k + 1) % n
            tris += [(P[i, k], P[i + 1, j], P[i, j]), (P[i, k], P[i + 1, k], P[i + 1, j])]
    parts.append(np.array(tris))


# Barrel: outer skin (under the tyre) from the back to the lip, round it and back along the inner skin.
seat, drop = 0.62 * R, 0.176
lathe([
    (-0.112, 0.2130), (-0.108, 0.2145), (-0.104, 0.2130), (-0.100, seat + 0.002), (-0.075, seat - 0.001), (-0.060, drop + 0.004),
    (-0.020, drop + 0.004), (0.000, seat - 0.002), (0.098, seat), (0.102, 0.2130), (0.107, 0.2150), (0.1125, 0.2145), (0.1155, 0.2120),
    (0.1160, 0.2085), (0.1140, 0.2050), (0.1060, 0.1985), (0.0990, 0.1925), (0.0930, 0.1895), (0.0600, 0.1880), (0.0050, 0.1860),
    (-0.018, drop), (-0.062, drop), (-0.078, 0.1890), (-0.100, 0.1915), (-0.108, 0.1990), (-0.112, 0.2060), (-0.112, 0.2130),
])
for i in range(SPOKES):
    spoke(2 * np.pi * i / SPOKES)
# Hub: back face to the front, a dished ring round the centre cap.
lathe([(0.034, 0.012), (0.034, 0.066), (0.037, 0.070), (0.060, 0.070), (0.0645, 0.0675), (0.0665, 0.0630), (0.0665, 0.0400),
       (0.0640, 0.0370), (0.0600, 0.0350)], 40)
lathe([(0.0590, 0.0345), (0.0670, 0.0335), (0.0695, 0.0310), (0.0705, 0.0270), (0.0710, 0.0)], 28)
for i in range(5):
    t = 2 * np.pi * (i + 0.5) / 5
    at = (0.0525 * np.cos(t), 0.0525 * np.sin(t))
    lathe([(0.0660, 0.0118), (0.0685, 0.0112), (0.0685, 0.0100)], 16, at)  # washer
    lathe([(0.0660, 0.0100), (0.0800, 0.0098), (0.0830, 0.0080), (0.0830, 0.0)], 6, at, t)

for i, P in enumerate(parts):  # every part faces outwards
    c = P.reshape(-1, 3).mean(0)
    if np.einsum('ij,ij->i', P[:, 0] - c, np.cross(P[:, 1] - c, P[:, 2] - c)).sum() < 0:
        parts[i] = P[:, ::-1]
T = np.concatenate(parts)
N = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
area = np.linalg.norm(N, axis=1, keepdims=True)
F = N / area

# Normals: averaged over the faces that meet at a corner within the crease angle, inside one part.
pos, nrm, idx, seen = [], [], [], {}
base = 0
for P in parts:
    n = len(P)
    key = np.round(P.reshape(-1, 3) / 1e-6).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.ravel()
    order = np.argsort(inv)
    groups = np.split(order, np.flatnonzero(np.diff(inv[order])) + 1)
    out = np.zeros((n * 3, 3))
    for g in groups:
        f = base + g // 3
        D = F[f] @ F[f].T >= CREASE
        out[g] = D @ (F[f] * area[f])
    out /= np.linalg.norm(out, axis=1, keepdims=True)
    for p, m in zip(P.reshape(-1, 3), out):
        # Unit wheel space; normals go with the inverse scale.
        q = (p[0] / W, p[1] / R, p[2] / R)
        u = np.array([m[0] * W, m[1] * R, m[2] * R])
        u /= np.linalg.norm(u)
        k = (tuple(np.round(q, 6)), tuple(np.round(u, 3)))
        if k not in seen:
            seen[k] = len(pos)
            pos.append(q)
            nrm.append(u)
        idx.append(seen[k])
    base += n

pos, nrm, idx = np.array(pos, '<f4'), np.array(nrm, '<f4'), np.array(idx, '<u4')
blob = pos.tobytes() + nrm.tobytes() + idx.tobytes()
a, b = pos.nbytes, pos.nbytes + nrm.nbytes
g = {
    'asset': {'version': '2.0', 'generator': 'rally-rim.py'},
    'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': 'rim', 'mesh': 0}],
    'meshes': [{'name': 'rim', 'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1}, 'indices': 2}]}],
    'accessors': [
        {'bufferView': 0, 'componentType': 5126, 'count': len(pos), 'type': 'VEC3', 'min': pos.min(0).tolist(), 'max': pos.max(0).tolist()},
        {'bufferView': 1, 'componentType': 5126, 'count': len(nrm), 'type': 'VEC3'},
        {'bufferView': 2, 'componentType': 5125, 'count': len(idx), 'type': 'SCALAR'},
    ],
    'bufferViews': [
        {'buffer': 0, 'byteOffset': 0, 'byteLength': a, 'target': 34962},
        {'buffer': 0, 'byteOffset': a, 'byteLength': b - a, 'target': 34962},
        {'buffer': 0, 'byteOffset': b, 'byteLength': len(blob) - b, 'target': 34963},
    ],
    'buffers': [{'byteLength': len(blob)}],
}
head = json.dumps(g, separators=(',', ':')).encode()
head += b' ' * (-len(head) % 4)
with open(sys.argv[1], 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(head) + 8 + len(blob)))
    f.write(struct.pack('<II', len(head), 0x4E4F534A) + head)
    f.write(struct.pack('<II', len(blob), 0x004E4942) + blob)
print(f'{sys.argv[1]}: {len(idx) // 3} triangles, {len(pos)} vertices')
