"""
Smooth shading for the painted body: every vertex of the converted GLB's `body` part that lies on the signed-distance
body gets the exact normal of the skin (the gradient of the field before its openings are cut, so the paint stays
crisp right up to an arch, the cockpit rim or a louvre tray) instead of the one computed from the simplified triangles,
which shows as blotchy paint. Other parts keep theirs. Run after stl-to-glb.mjs:

    python3 -I scripts/car-model/norma-m20-fc/shell_normals.py public/models/cars/norma_m20_fc.glb
"""

import json
import os
import struct
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import body  # noqa: E402
from build import AXLE_F  # noqa: E402
from sdfkit import Points, Scene  # noqa: E402

ON_SURFACE = 0.003  # m
STEP = 0.002  # m, central differences


def field(p, skin=False):
    """The body's field at points in game space; `skin`: before the openings are cut."""
    q = np.asarray(p, np.float32).copy()
    q[:, 2] -= AXLE_F
    g = Points(q)
    ops = [op for op in body.body_ops(g) if op[0] in ('add', 'bump') or not skin]
    return Scene(g).apply(ops).d.astype(np.float64)


def main(path):
    raw = bytearray(open(path, 'rb').read())
    json_len = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20 : 20 + json_len])
    bin_at = 20 + json_len + 8
    done = set()
    total = changed = 0
    worst = []
    for mesh in doc['meshes']:
        for prim in mesh['primitives']:
            pa, na = prim['attributes']['POSITION'], prim['attributes'].get('NORMAL')
            if na is None or na in done or doc['materials'][prim['material']]['name'] != 'body':
                continue
            done.add(na)

            def view(i):
                acc = doc['accessors'][i]
                bv = doc['bufferViews'][acc['bufferView']]
                assert acc['componentType'] == 5126 and acc['type'] == 'VEC3' and 'byteStride' not in bv
                at = bin_at + bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
                return at, acc['count']

            (p_at, n), (n_at, _) = view(pa), view(na)
            pos = np.frombuffer(raw, '<f4', n * 3, p_at).reshape(-1, 3).astype(np.float64)
            nrm = np.frombuffer(raw, '<f4', n * 3, n_at).reshape(-1, 3).copy()
            on = np.abs(field(pos)) < ON_SURFACE
            grad = np.zeros_like(pos)
            for k in range(3):
                e = np.zeros(3)
                e[k] = STEP
                grad[:, k] = field(pos + e, True) - field(pos - e, True)
            length = np.linalg.norm(grad, axis=1)
            ok = on & (length > 1e-6)
            g = grad / np.maximum(length, 1e-9)[:, None]
            off = np.degrees(np.arccos(np.clip((g * nrm).sum(1), -1, 1)))
            worst.append(off[ok])
            nrm[ok] = g[ok]
            raw[n_at : n_at + n * 12] = nrm.astype('<f4').tobytes()
            total += n
            changed += int(ok.sum())
    open(path, 'wb').write(raw)
    w = np.concatenate(worst)
    print(f'{changed} of {total} normals set from the field; they were off by {np.median(w):.1f} deg (median), {np.percentile(w, 95):.1f} deg (95 %)')


if __name__ == '__main__':
    main(sys.argv[1])
