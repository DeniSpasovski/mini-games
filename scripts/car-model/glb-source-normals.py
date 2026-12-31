"""Give a converted car the source model's own normals back (its smooth shading, without the streaks of thinned triangles).

    python scripts/car-model/glb-source-normals.py <car>/model.source.json <in.glb>      (right after stl-to-glb.mjs)

stl-to-glb.mjs works from an STL, which has no vertex normals, so it computes them from the triangles left after thinning: long
thin ones shade as streaks on doors and lamp glass. Thinning keeps source vertices where they were, so each vertex of
`output` takes the source normal at its own place (of several, at a hard edge, the one nearest its computed normal; none within
`LIMIT` degrees or `REACH` metres = the computed one stays: patches added in code, cut edges).
"""
import json
import sys

import numpy as np
from scipy.spatial import cKDTree

from gltfio import accessor, load_glb, node_matrix

LIMIT = 50
REACH = 2e-4


def meshes(g):
    """(primitive, world matrix) of every mesh in the scene."""
    stack = [(i, np.eye(4)) for i in g['scenes'][g.get('scene', 0)]['nodes']]
    while stack:
        i, M = stack.pop()
        node = g['nodes'][i]
        M = M @ node_matrix(node)
        stack += [(c, M) for c in node.get('children', [])]
        if 'mesh' in node:
            yield from ((p, M) for p in g['meshes'][node['mesh']]['primitives'])


cfg = json.load(open(sys.argv[1], encoding='utf8'))
src, src_bin = load_glb(sys.argv[2])
axes = [('xyz'.index(a[-1]), -1 if a[0] == '-' else 1) for a in cfg['axes']]
turn = lambda v: np.stack([v[:, i] * s for i, s in axes], 1)
P, N = [], []
for p, M in meshes(src):
    if 'NORMAL' not in p['attributes']:
        continue
    v = accessor(src, src_bin, p['attributes']['POSITION'])
    n = accessor(src, src_bin, p['attributes']['NORMAL'])
    P.append(turn(v @ M[:3, :3].T + M[:3, 3]) * cfg['scale'] + cfg['offset'])
    N.append(turn(n @ np.linalg.inv(M[:3, :3])))
P, N = np.concatenate(P), np.concatenate(N)
N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
tree = cKDTree(P)

raw = bytearray(open(cfg['output'], 'rb').read())
out, out_bin = load_glb(cfg['output'])
start = len(raw) - len(out_bin)
cos = np.cos(np.radians(LIMIT))
for p in out['meshes'][0]['primitives']:
    at = p['attributes']
    v = accessor(out, out_bin, at['POSITION'])
    n = accessor(out, out_bin, at['NORMAL'])
    new, hit = n.astype('<f4'), 0
    for i, near in enumerate(tree.query_ball_point(v, REACH)):
        if not near:
            continue
        d = N[near] @ n[i]
        # A two-sided source sheet may have its normals on either side: the sign of the computed one counts.
        k = int(np.argmax(np.abs(d)))
        if abs(d[k]) >= cos:
            new[i] = N[near[k]] * np.sign(d[k])
            hit += 1
    acc = out['accessors'][at['NORMAL']]
    view = out['bufferViews'][acc['bufferView']]
    if acc['componentType'] != 5126 or view.get('byteStride', 12) != 12:
        raise SystemExit('run this before the normals are packed (glb-meshopt.mjs)')
    o = start + view.get('byteOffset', 0) + acc.get('byteOffset', 0)
    raw[o:o + new.nbytes] = new.tobytes()
    print(f"  {out['materials'][p['material']]['name']:14s} {hit}/{len(v)} normals from the source")
open(cfg['output'], 'wb').write(raw)
