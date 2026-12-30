"""Press a sharp swage line (a small ledge) into the flanks of a source model that only has a soft bend there.

    python scripts/car-model/glb-crease.py <car>/model.source.json <in.glb> <out.glb>      (after glb-orient.py, before glb-to-parts-stl.py)

Block `crease` of the JSON, metres in the car's own axes (+y up, +z nose), done alike on both sides:
  materials  source materials to press
  minX       only what lies further out than this
  line       [[z, y], ...] the crease seen from the side: the upper, inner edge of the ledge
  depth      how far the panel above steps in, running out over `above` (metres upwards)
  ledge      height of the ledge below the line
  round      half the width of the rounding at its two edges
  ends       [z0, z1, z2, z3] pressed from z0 (nothing) to z1 (full), and from z2 (full) to z3 (nothing)

Triangles are cut along the ledge's edges, then the vertices move sideways and their normals turn with the surface, so the
source's shading stays everywhere else.
"""
import json
import struct
import sys

import numpy as np

from gltfio import accessor, load_glb, node_matrix

cfg = json.load(open(sys.argv[1], encoding='utf8'))['crease']
g, binary = load_glb(sys.argv[2])
binary = bytearray(binary)
line = np.array(sorted(cfg['line']), float)
DEPTH, ABOVE, LEDGE, R = cfg['depth'], cfg['above'], cfg['ledge'], cfg['round']

# Slope of the step against the height over the line, and the step itself.
S = np.linspace(-LEDGE - 0.02, ABOVE + 0.02, 20001)
knots = [-LEDGE - R, -LEDGE + R, -R, R]
steep = -DEPTH / LEDGE
gentle = 2 * DEPTH / ABOVE
SLOPE = np.interp(S, knots + [ABOVE], [0, steep, steep, gentle, 0])
STEP = np.concatenate([[0], np.cumsum((SLOPE[1:] + SLOPE[:-1]) / 2 * np.diff(S))])
SLOPE = np.where(S > 0, SLOPE - STEP[-1] * np.gradient(np.clip(S / ABOVE, 0, 1), S), SLOPE)
STEP -= STEP[-1] * np.clip(S / ABOVE, 0, 1)


def over(p):
    return p[..., 1] - np.interp(p[..., 2], line[:, 0], line[:, 1])


def share(z):
    a, b, c, d = cfg['ends']
    t = np.clip(np.minimum((z - a) / (b - a), (d - z) / (d - c)), 0, 1)
    return t * t * (3 - 2 * t)


def cut(tris, at):
    """Cut corner rows (n, 3, k) where the height over the line is `at`."""
    d = over(tris) - at
    d[np.abs(d) < 1e-6] = 0
    crossing = (d.min(1) < 0) & (d.max(1) > 0)
    out = [tris[~crossing]]
    for t, e in zip(tris[crossing], d[crossing]):
        for side in (-1, 1):
            ring = []
            for i in range(3):
                j = (i + 1) % 3
                if e[i] * side >= 0:
                    ring.append(t[i])
                if e[i] * e[j] < 0:
                    # From the lower end up, so both triangles of an edge get the very same point.
                    lo, hi = (i, j) if e[i] < 0 else (j, i)
                    ring.append(t[lo] + (t[hi] - t[lo]) * (e[lo] / (e[lo] - e[hi])))
            out += [np.array([[ring[0], ring[k], ring[k + 1]]]) for k in range(1, len(ring) - 1)]
    return np.concatenate(out)


def store(rows, kind, extra=()):
    binary.extend(b'\0' * (-len(binary) % 4))
    data = rows.astype('<u4' if kind == 'SCALAR' else '<f4')
    g['bufferViews'].append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': data.nbytes})
    binary.extend(data.tobytes())
    g['accessors'].append({'bufferView': len(g['bufferViews']) - 1, 'componentType': 5125 if kind == 'SCALAR' else 5126, 'count': len(rows), 'type': kind, **dict(extra)})
    return len(g['accessors']) - 1


def press(prim, M):
    at = prim['attributes']
    keys = [k for k in ('POSITION', 'NORMAL', 'TEXCOORD_0') if k in at]
    col = {k: accessor(g, bytes(binary), at[k]) for k in keys}
    turn = np.linalg.inv(M[:3, :3])
    P = col['POSITION'] @ M[:3, :3].T + M[:3, 3]
    N = col['NORMAL'] @ turn
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    rest = [col['TEXCOORD_0']] if 'TEXCOORD_0' in col else []
    idx = accessor(g, bytes(binary), prim['indices']).astype(int).reshape(-1, 3)
    tris = np.hstack([P, N] + rest)[idx]
    s = over(tris)
    z = tris[:, :, 2]
    near = (np.abs(tris[:, :, 0]).min(1) > cfg['minX']) & (s.max(1) > -LEDGE - R) & (s.min(1) < ABOVE)
    near &= (z.max(1) > cfg['ends'][0]) & (z.min(1) < cfg['ends'][3])
    if not near.any():
        return 0
    work = tris[near]
    for k in knots:
        work = cut(work, k)
    v = np.concatenate([tris[~near], work]).reshape(-1, tris.shape[2])
    # A vertex moves by where it is, whichever triangle it belongs to: nothing tears.
    side = np.where(np.abs(v[:, 0]) > cfg['minX'], np.sign(v[:, 0]), 0)
    s, w = over(v), share(v[:, 2])
    step, slope = np.interp(s, S, STEP), np.interp(s, S, SLOPE)
    e = 1e-4
    lean = (np.interp(v[:, 2] + e, line[:, 0], line[:, 1]) - np.interp(v[:, 2] - e, line[:, 0], line[:, 1])) / (2 * e)
    fade = (share(v[:, 2] + e) - share(v[:, 2] - e)) / (2 * e)
    nx = v[:, 3].copy()
    v[:, 0] += side * step * w
    v[:, 4] -= side * slope * w * nx
    v[:, 5] -= side * (step * fade - slope * lean * w) * nx
    v[:, 3:6] /= np.linalg.norm(v[:, 3:6], axis=1, keepdims=True) + 1e-12
    _, first, inv = np.unique(np.round(v, 6), axis=0, return_index=True, return_inverse=True)
    v = v[first]
    pos = (v[:, :3] - M[:3, 3]) @ turn.T
    nrm = v[:, 3:6] @ M[:3, :3]
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-12
    lo, hi = pos.astype('<f4').min(0), pos.astype('<f4').max(0)
    at['POSITION'] = store(pos, 'VEC3', {'min': lo.tolist(), 'max': hi.tolist()})
    at['NORMAL'] = store(nrm, 'VEC3')
    if rest:
        at['TEXCOORD_0'] = store(v[:, 6:8], 'VEC2')
    prim['indices'] = store(inv.reshape(-1), 'SCALAR')
    return len(work) - near.sum()


stack = [(i, np.eye(4)) for i in g['scenes'][g.get('scene', 0)]['nodes']]
while stack:
    i, M = stack.pop()
    node = g['nodes'][i]
    M = M @ node_matrix(node)
    stack += [(c, M) for c in node.get('children', [])]
    for prim in g['meshes'][node['mesh']]['primitives'] if 'mesh' in node else []:
        if g['materials'][prim['material']].get('name') in cfg['materials']:
            print(f"{node.get('name')}: {press(prim, M)} triangles added")

binary.extend(b'\0' * (-len(binary) % 4))
g['buffers'][0]['byteLength'] = len(binary)
js = json.dumps(g, separators=(',', ':')).encode()
js += b' ' * (-len(js) % 4)
with open(sys.argv[3], 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(binary)))
    f.write(struct.pack('<I4s', len(js), b'JSON') + js)
    f.write(struct.pack('<I4s', len(binary), b'BIN\0') + binary)
