"""The M3 model's own wheel -> rim STL + tyre STL for wheel-stl-to-glb.mjs --keep.

    python scripts/car-model/bimmer-m3/rim.py <model.glb> <out-rim.stl> <out-tyre.stl>

Takes the rear left wheel (the front ones are modelled turned). The source keeps a wheel's rim and tyre in separate
groups, so glb-wheel-extract.py (one group per wheel) does not fit. Both are centred on the tyre's axle and written in
that script's layout: axle = STL z, outer face at z max.
"""
import importlib.util
import os
import struct
import sys

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('g', os.path.join(here, '..', 'glb-to-parts-stl.py'))
g2s = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g2s)

RIM, TYRE = 'Object_213', 'Object_221'


def write(path, tris):
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-20
    with open(path, 'wb') as f:
        f.write(b'wheel part (bimmer-m3/rim.py)'.ljust(80, b' '))
        f.write(struct.pack('<I', len(tris)))
        for t, nn in zip(tris, n):
            f.write(struct.pack('<12fH', *nn, *t.ravel(), 0))


def main(glb, out_rim, out_tyre):
    g, bins = g2s.load_glb(glb)
    found = {name: tri for name, _, path, tri in g2s.primitives(g, bins) for name in (RIM, TYRE) if name in path}
    pts = found[TYRE].reshape(-1, 3)
    centre = (pts.min(0) + pts.max(0)) / 2
    for name, out in ((RIM, out_rim), (TYRE, out_tyre)):
        t = found[name] - centre
        # Left wheel: its outer face is +x. A proper rotation (STL x, y, z) = (-z, y, x).
        write(out, np.stack([-t[..., 2], t[..., 1], t[..., 0]], axis=-1))
    y = found[TYRE] - centre
    r = np.hypot(y[..., 1], y[..., 2])
    rr = np.hypot(*(found[RIM] - centre).reshape(-1, 3)[:, 1:].T)
    print(f'tyre radius {r.max():.4f} bore {r.min():.4f}, rim radius {rr.max():.4f}, {len(found[RIM])} rim triangles')


if __name__ == '__main__':
    main(*sys.argv[1:4])
