"""Apply a car's `atlas.chartBoxes` to its built GLB, for a car whose source model is not at hand to run stl-to-glb.mjs again.

    python scripts/car-model/glb-apply-chart-boxes.py <model.source.json>

Moves the body triangles of every `chart: "top"` box (same rule as stl-to-glb.mjs: centre inside the box, |x| mirrored, normal
y > minNy, z < maxNz) onto the top chart by rewriting their UVs in `output`. Geometry is untouched. Stops if a moved vertex is shared with
a triangle that stays (that needs the full converter). Running it twice changes nothing.
"""
import json
import struct
import sys

import numpy as np

from gltfio import accessor, load_glb

cfg = json.load(open(sys.argv[1], encoding='utf8'))
atlas = cfg['atlas']
B, C = atlas['bounds'], atlas['charts']['top']
boxes = [b for b in atlas.get('chartBoxes', []) if b['chart'] == 'top']
g, binary = load_glb(cfg['output'])
raw = bytearray(open(cfg['output'], 'rb').read())
bin_at = len(raw) - len(binary)
moved = 0
for p in g['meshes'][0]['primitives']:
    if g['materials'][p['material']]['name'] != 'body':
        continue
    pos = accessor(g, binary, p['attributes']['POSITION'])
    tri = accessor(g, binary, p['indices']).astype(int).reshape(-1, 3)
    P = pos[tri]
    c = P.mean(1)
    n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
    ny, nz = (n / np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None])[:, 1:].T
    take = np.zeros(len(tri), bool)
    for b in boxes:
        inside = (ny > b.get('minNy', 0)) & (nz < b.get('maxNz', 2))
        for v, k in ((abs(c[:, 0]), 'x'), (c[:, 1], 'y'), (c[:, 2], 'z')):
            inside &= (v >= b[k][0]) & (v <= b[k][1])
        take |= inside
    own = np.unique(tri[take])
    shared = np.intersect1d(own, np.unique(tri[~take]))
    uv = g['accessors'][p['attributes']['TEXCOORD_0']]
    assert uv['componentType'] == 5126, 'float UVs only'
    view = g['bufferViews'][uv['bufferView']]
    at = bin_at + view.get('byteOffset', 0) + uv.get('byteOffset', 0)
    step = view.get('byteStride', 8)
    to = lambda i: ((C[0] + B['z'][1] - pos[i, 2]) / atlas['width'], (C[1] + pos[i, 0] - B['x'][0]) / atlas['height'])
    # A shared vertex may stay only where it already lies on the top chart.
    stuck = [i for i in shared if np.hypot(*np.subtract(to(i), struct.unpack_from('<2f', raw, at + i * step))) > 1e-4]
    if stuck:
        sys.exit(f'{len(stuck)} of {len(own)} vertices are shared with triangles outside the boxes')
    for i in own:
        struct.pack_into('<2f', raw, at + i * step, *to(i))
    moved += int(take.sum())
open(cfg['output'], 'wb').write(raw)
print(f'{moved} triangles on the top chart in {cfg["output"]}')
