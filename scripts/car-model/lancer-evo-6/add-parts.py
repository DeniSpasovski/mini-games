"""Lancer EVO VI: adds the parts of the real car that the source model does not have, each its own node and material.

    python scripts/car-model/lancer-evo-6/add-parts.py <model.source.json> <in.glb> <out.glb>      (after glb-crease.py, before glb-to-parts-stl.py)

- `boot_lamp`: the lens of the two red lamps on the boot lid (`bootLamp` corners), flush with the main lamp beside it (lamps.py builds the inside)
- `skirt`: the shaped sills, swept along the flat ones: a sloping top, an upright face, a deeper block at each wheel
- `repeater`: the oval indicator on the front wing

In the car's own axes (+x left, +y up, +z nose), mirrored to both sides. Shapes by eye after photos.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from gltfio import load_glb, primitives  # noqa: E402

# Corners (x, y) seen from behind: inner bottom, outer bottom, outer top, inner top.
CORNERS = np.array(json.loads(Path(sys.argv[1]).read_text())['bootLamp'], float)
THICK = 0.006
EDGE = 0.0035  # the rounded edge
NU, NV = 14, 18

g, binary = load_glb(sys.argv[2])
binary = bytearray(binary)


def grid_mesh(P, outward):
    """Triangles and smooth normals of a grid of points (rows, columns, 3), facing `outward`."""
    r, c = P.shape[:2]
    pos = P.reshape(-1, 3)
    j, i = np.mgrid[0:r - 1, 0:c - 1]
    a = (j * c + i).ravel()
    tri = np.concatenate([np.stack([a, a + 1, a + c + 1], 1), np.stack([a, a + c + 1, a + c], 1)])
    face = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
    if (face @ outward).sum() < 0:
        tri, face = tri[:, ::-1], -face
    nrm = np.zeros_like(pos)
    for k in range(3):
        np.add.at(nrm, tri[:, k], face)
    return pos, nrm / (np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-15), tri


T = np.concatenate([t for _, m, t in primitives(g, bytes(binary)) if m == 'car_paint'])
T = T[(T[:, :, 2].max(1) < -1.9) & (T[:, :, 1].max(1) > 0.7) & (T[:, :, 1].min(1) < 1) & (T[:, :, 0].min(1) > 0.2)]
A, B, C = T[:, 0], T[:, 1], T[:, 2]
D = (B[:, 1] - C[:, 1]) * (A[:, 0] - C[:, 0]) + (C[:, 0] - B[:, 0]) * (A[:, 1] - C[:, 1])
A, B, C, D = (k[np.abs(D) > 1e-12] for k in (A, B, C, D))


def skin(x, y):
    """Depth (z) of the outermost painted panel at (x, y)."""
    a = ((B[:, 1] - C[:, 1]) * (x - C[:, 0]) + (C[:, 0] - B[:, 0]) * (y - C[:, 1])) / D
    b = ((C[:, 1] - A[:, 1]) * (x - C[:, 0]) + (A[:, 0] - C[:, 0]) * (y - C[:, 1])) / D
    hit = (a >= 0) & (b >= 0) & (a + b <= 1)
    if not hit.any():
        return skin(x - 0.004, y)  # the gap round the lid
    return (a * A[:, 2] + b * B[:, 2] + (1 - a - b) * C[:, 2])[hit].min()


# The lens is flush with the main lamp beside it and with the lid above and below: it fills the recess of the number plate.
at = lambda c, s, t: (c[0] * (1 - s) + c[1] * s) * (1 - t) + (c[3] * (1 - s) + c[2] * s) * t
terms = lambda p: np.stack([np.ones(len(p)), p[:, 0], p[:, 1], p[:, 0] ** 2, p[:, 0] * p[:, 1], p[:, 1] ** 2], 1)
GLASS = np.concatenate([t for _, m, t in primitives(g, bytes(binary)) if m in ('Glass.002', 'Glass.005', 'Glass.006')])
GLASS = GLASS[(GLASS[:, :, 2].max(1) < -1.9) & (GLASS[:, :, 0].min(1) > 0.3)].reshape(-1, 3)
target = []
for t in np.linspace(0.05, 0.95, 10):
    inside, outside = at(CORNERS, 0, t), at(CORNERS, 1, t)
    band = GLASS[abs(GLASS[:, 1] - outside[1]) < 0.012]
    beside = band[(band[:, 0] < band[:, 0].min() + 0.03) & (band[:, 0] > band[:, 0].min() + 0.004)][:, 2].min()
    turn = np.array([skin(x, 0.952) * t + skin(x, 0.7545) * (1 - t) for x in (outside[0], (inside[0] + outside[0]) / 2, inside[0])])
    for s, z in zip((1, 0.5, 0), beside + turn - turn[0]):
        target.append([*at(CORNERS, s, t), z + THICK])
target = np.array(target)
fit, *_ = np.linalg.lstsq(terms(target), target[:, 2], rcond=None)

size = [np.linalg.norm(CORNERS[1] - CORNERS[0]), np.linalg.norm(CORNERS[2] - CORNERS[1])]
rows = lambda n, length: np.concatenate([[0, 0, EDGE / length / 3], np.linspace(EDGE / length, 1 - EDGE / length, n), [1 - EDGE / length / 3, 1, 1]])
rise = lambda n: np.concatenate([[-0.6, 0.45, 0.85], np.ones(n), [0.85, 0.45, -0.6]])
S, R = rows(NU, size[0]), rows(NV, size[1])
hs, hr = rise(NU), rise(NV)
flat = np.array([at(CORNERS, s, t) for t in R for s in S])
up = np.minimum(hr[:, None], hs[None]).reshape(-1)
pos = np.column_stack([flat, terms(flat) @ fit - THICK * up])
w = len(S)
lamp = grid_mesh(pos.reshape(len(R), w, 3), np.array([0, 0, -1.0]))

# The skirt. SILL = [z, x of the flat sill]; a section = [y, how far out in the middle, how far out at the wheels].
SILL = np.array([[-0.945, 0.8445], [-0.6, 0.8572], [0, 0.8714], [0.4, 0.88], [0.8, 0.888]])
SECTION = [
    [0.312, -0.006, -0.006],
    [0.293, -0.003, -0.003],
    [0.289, 0.003, 0.004],
    [0.266, 0.018, 0.021],
    [0.257, 0.024, 0.032],
    [0.245, 0.026, 0.037],
    [0.226, 0.026, 0.038],
    [0.214, 0.012, 0.038],
    [0.2, 0.009, 0.034],
    [0.193, 0.003, 0.028],
    [0.191, -0.05, -0.05],
]
ROUND = 0.0015  # both sides of a section's corner
prof = np.array(SECTION, float)
fine = [prof[0]]
for a, b, c in zip(prof, prof[1:], prof[2:]):
    for d in (a - b, c - b):
        fine.append(b + d * min(0.4, ROUND / np.hypot(d[0], d[1])))
prof = np.array(fine + [prof[-1]])
zs = np.concatenate([[-0.945, -0.943, -0.938], np.linspace(-0.93, -0.72, 15), np.linspace(-0.7, 0.58, 24), np.linspace(0.6, 0.79, 14), [0.798, 0.803, 0.805]])
smooth = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
rowsof = []
for z in zs:
    y = prof[:, 0]
    # The blocks end in a slanted step: longer at the bottom.
    slant = (0.257 - y) * 0.9
    end = np.maximum(smooth((-0.765 + slant - z) / 0.035 + 0.5), smooth((z - 0.63 + slant) / 0.035 + 0.5))
    size = np.interp(z, [-0.945, 0.8], [1.3, 0.72])
    out = (prof[:, 1] * (1 - end) + prof[:, 2] * end * np.where(prof[:, 2] > 0, size, 1))
    close = np.interp(z, [-0.945, -0.938, 0.798, 0.805], [0, 1, 1, 0])
    out = np.where(out > 0, out * close, out)
    rowsof.append(np.stack([np.interp(z, SILL[:, 0], SILL[:, 1]) + out, y, np.full(len(y), z)], 1))
skirt = grid_mesh(np.array(rowsof), np.array([1.0, 0, 0]))

# The indicator on the wing: an oval dome.
CENTRE, HALF, HIGH = np.array([0.8535, 0.715, 0.875]), (0.0235, 0.0155), 0.008
turns, rings = np.linspace(0, 2 * np.pi, 25), [(1.06, -0.3), (1, 0.25), (0.93, 0.55), (0.75, 0.8), (0.45, 0.95), (0.0, 1.0)]
dome = np.array([[CENTRE + [HIGH * h, HALF[1] * r * np.sin(t), HALF[0] * r * np.cos(t)] for t in turns] for r, h in rings])
repeater = grid_mesh(dome, np.array([1.0, 0, 0]))
repeater[1][-len(turns):] = [1, 0, 0]


def store(data, kind, comp, **extra):
    binary.extend(b'\0' * (-len(binary) % 4))
    g['bufferViews'].append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': data.nbytes})
    binary.extend(data.tobytes())
    g['accessors'].append({'bufferView': len(g['bufferViews']) - 1, 'componentType': comp, 'count': len(data), 'type': kind, **extra})
    return len(g['accessors']) - 1


def add(name, pos, nrm, tri):
    flip = np.array([-1, 1, 1])
    p = np.concatenate([pos, pos * flip]).astype('<f4')
    n = np.concatenate([nrm, nrm * flip]).astype('<f4')
    t = np.concatenate([tri, tri[:, ::-1] + len(pos)]).astype('<u4').reshape(-1)
    at = {'POSITION': store(p, 'VEC3', 5126, min=p.min(0).tolist(), max=p.max(0).tolist()), 'NORMAL': store(n, 'VEC3', 5126)}
    g['materials'].append({'name': name})
    g['meshes'].append({'primitives': [{'attributes': at, 'indices': store(t, 'SCALAR', 5125), 'material': len(g['materials']) - 1}]})
    g['nodes'].append({'name': name, 'mesh': len(g['meshes']) - 1})
    g['scenes'][g.get('scene', 0)]['nodes'].append(len(g['nodes']) - 1)
    print(f'{name}: {len(t) // 3} triangles, {p.min(0).round(3)} .. {p.max(0).round(3)}')


add('boot_lamp', *lamp)
add('skirt', *skirt)
add('repeater', *repeater)
binary.extend(b'\0' * (-len(binary) % 4))
g['buffers'][0]['byteLength'] = len(binary)
js = json.dumps(g, separators=(',', ':')).encode()
js += b' ' * (-len(js) % 4)
with open(sys.argv[3], 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(binary)))
    f.write(struct.pack('<I4s', len(js), b'JSON') + js)
    f.write(struct.pack('<I4s', len(binary), b'BIN\0') + binary)
