"""Apply later edits of a car's model.source.json to its built GLB, for a car whose source model is not at hand to run
glb-to-parts-stl.py + stl-to-glb.mjs again (which read the same entries and give the same result).

    python scripts/car-model/glb-patch.py <model.source.json>

1. `gltf.parts` rules with `"from": "<material>"`: triangles of that built part inside the rule's x / y / z box, `arch` and
   `facing` (source coordinates, as in glb-to-parts-stl.py) move to the rule's `material`; onto the body they get the atlas UVs of
   the chart they face. With `"whole": true` and `"move": [dx, dy, dz]` (same `material`): whole islands inside the box are moved
   (a door mirror to its place on the door); body triangles keep their chart and read the paint of the new place. The box must
   not reach the new place.
2. `atlas.chartBoxes` with `chart: "top"`, `"front"` or `"rear"`: body triangles inside the box (centre, |x|) with
   normal y > minNy (top: and z < maxNz), or every one with `any`, read that chart; with `chart: "side"` and `maxNy`, those with normal y between minNy
   and maxNy read the side chart of their own side.
Nothing else of the shape is touched. Running it twice changes nothing.
"""
import importlib.util
import json
import os
import struct
import sys

import numpy as np

from gltfio import accessor, load_glb

spec = importlib.util.spec_from_file_location('parts', os.path.join(os.path.dirname(__file__), 'glb-to-parts-stl.py'))
parts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(parts)

cfg = json.load(open(sys.argv[1], encoding='utf8'))
A = cfg['atlas']
B, C = A['bounds'], A['charts']
offset, scale = np.array(cfg.get('offset', [0, 0, 0]), float), cfg.get('scale', 1)
g, binary = load_glb(cfg['output'])
prims = g['meshes'][0]['primitives']
name = lambda p: g['materials'][p['material']]['name']
ATTRS = ('POSITION', 'NORMAL', 'TEXCOORD_0')
# Every part as loose corners (n, 3 corners, xyz | normal | uv), welded again on writing.
data = {}
for p in prims:
    tri = accessor(g, binary, p['indices']).astype(int).reshape(-1, 3)
    data[name(p)] = np.concatenate([accessor(g, binary, p['attributes'][a]) for a in ATTRS], 1)[tri]


def normals(D):
    n = np.cross(D[:, 1, :3] - D[:, 0, :3], D[:, 2, :3] - D[:, 0, :3])
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-20)[:, None]


def project(D, chart):
    """Atlas UVs of corners D on a chart (chartUv in stl-to-glb.mjs)."""
    x, y, z = D[..., 0], D[..., 1], D[..., 2]
    u = {'left': B['z'][1] - z, 'right': z - B['z'][0], 'top': B['z'][1] - z, 'bottom': B['z'][1] - z,
         'front': x - B['x'][0], 'rear': B['x'][1] - x}[chart]
    v = x - B['x'][0] if chart in ('top', 'bottom') else B['y'][1] - y
    D[..., 6] = (C[chart][0] + u) / A['width']
    D[..., 7] = (C[chart][1] + v) / A['height']


def shift(D, by, painted):
    """Move corners D; painted ones take the UVs of the new place on the chart they are on."""
    charts = []
    for chart in C if painted else ():
        S = D.copy()
        project(S, chart)
        charts.append((chart, np.abs(S[..., 6:] - D[..., 6:]).max((1, 2)) < 1e-4))
    if painted and not np.any([m for _, m in charts], 0).all():
        sys.exit('body triangles to move are on no chart')
    D[..., :3] += by
    for chart, m in charts:
        S = D[m]
        project(S, chart)
        D[m] = S


touched = set()
for r in cfg['gltf']['parts'] if 'gltf' in cfg else []:
    if 'from' not in r:
        continue
    D = data[r['from']]
    T = (D[..., :3] - offset) / scale
    lo = hi = T.mean(1)
    if r.get('whole'):
        iid, lo, hi, _ = parts.islands(T)
        lo, hi = lo[iid], hi[iid]
    take = np.ones(len(T), bool)
    for k, ax in enumerate('xyz'):
        if ax in r:
            take &= (lo[:, k] >= r[ax][0]) & (hi[:, k] <= r[ax][1])
    if 'arch' in r:
        take &= parts.arch_mask(T, r['arch'])
    if 'facing' in r:
        take &= parts.facing_mask(T, r['facing'])
    print(f'{take.sum()} triangles {r["from"]} -> {r["material"]}')
    if not take.any():
        continue
    M = D[take]
    if 'move' in r:
        if r['material'] != r['from']:
            sys.exit('a rule with "from" and "move" keeps its material')
        shift(M, np.array(r['move'], float) * scale, r['from'] == 'body')
        D[take] = M
        touched.add(r['from'])
        continue
    if r['material'] == 'body':
        n = normals(M)
        k = np.abs(n).argmax(1)
        up = n[np.arange(len(n)), k] > 0
        for i, (pos, neg) in enumerate((('left', 'right'), ('top', 'bottom'), ('front', 'rear'))):
            for chart, m in ((pos, (k == i) & up), (neg, (k == i) & ~up)):
                S = M[m]
                project(S, chart)
                M[m] = S
    data[r['from']] = D[~take]
    data[r['material']] = np.concatenate([data[r['material']], M])
    touched |= {r['from'], r['material']}

D = data['body']
c, n = D[..., :3].mean(1), normals(D)
for chart in ('top', 'front', 'rear', 'left', 'right'):
    side = chart in ('left', 'right')
    take = np.zeros(len(D), bool)
    for b in A.get('chartBoxes', []):
        if b['chart'] != ('side' if side else chart) or side and 'maxNy' not in b:
            continue
        m = n[:, 1] > (-2 if b.get('any') else b.get('minNy', -b['maxNy'] if side else 0))
        if side:
            m &= (n[:, 1] < b['maxNy']) & ((c[:, 0] > 0) == (chart == 'left'))
        if chart == 'top':
            m &= n[:, 2] < b.get('maxNz', 2)
        for v, k in ((abs(c[:, 0]), 'x'), (c[:, 1], 'y'), (c[:, 2], 'z')):
            m &= (v >= b[k][0]) & (v <= b[k][1])
        take |= m
    S = D[take]
    project(S, chart)
    moved = np.abs(S[..., 6:] - D[take][..., 6:]).max((1, 2)) > 1e-5
    print(f'{moved.sum()} body triangles to the {chart} chart')
    if moved.any():
        D[np.flatnonzero(take)[moved]] = S[moved]
        touched.add('body')
if not touched:
    sys.exit()

# Same layout as stl-to-glb.mjs: the buffer views of each primitive in turn; untouched parts keep their bytes.
out, views = bytearray(), {}


def put(old, raw):
    while len(out) % 4:
        out.append(0)
    views[old] = (len(out), len(raw))
    out.extend(raw)


for p in prims:
    acc = [g['accessors'][p['attributes'][a]] for a in ATTRS] + [g['accessors'][p['indices']]]
    if name(p) not in touched:
        for a in acc:
            v = g['bufferViews'][a['bufferView']]
            put(a['bufferView'], binary[v['byteOffset']:v['byteOffset'] + v['byteLength']])
        continue
    V, first, idx = np.unique(data[name(p)].reshape(-1, 8).astype('<f4'), axis=0, return_index=True, return_inverse=True)
    order = np.argsort(first)  # first use first, like the converter
    rank = np.empty(len(order), int)
    rank[order] = np.arange(len(order))
    V, idx = V[order], rank[idx.reshape(-1)]
    for a, (lo, hi) in zip(acc, ((0, 3), (3, 6), (6, 8))):
        a['count'] = len(V)
        put(a['bufferView'], V[:, lo:hi].tobytes())
    acc[0]['min'], acc[0]['max'] = V[:, :3].min(0).astype(float).tolist(), V[:, :3].max(0).astype(float).tolist()
    wide = len(V) > 65535
    acc[3].update(componentType=5125 if wide else 5123, count=len(idx))
    put(acc[3]['bufferView'], idx.astype('<u4' if wide else '<u2').tobytes())
while len(out) % 4:
    out.append(0)
for i, (at, size) in views.items():
    g['bufferViews'][i].update(byteOffset=at, byteLength=size)
g['buffers'][0]['byteLength'] = len(out)
js = json.dumps(g, separators=(',', ':'), ensure_ascii=False).encode()
js += b' ' * (-len(js) % 4)
with open(cfg['output'], 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(out)))
    f.write(struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(out), b'BIN\0') + out)
print('wrote', cfg['output'], ', '.join(sorted(touched)))
