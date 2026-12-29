"""Darken the walls of a model's own panel gaps, in the labelled STL (between glb-to-parts-stl.py and stl-to-glb.mjs).

    python3 scripts/car-model/stl-dark-slots.py <car>/model.source.json <parts.stl>        (rewrites the STL)

For models whose doors and lids are already separate panels with real gaps (cars/audi-rs6/): the walls of each gap are
body paint, lit like the skin, so the gap reads as a bright hairline or not at all. A paint triangle turned more than
`tilt` degrees from the skin beside it, with another paint surface close across the way, is the inside of a gap (rolled
edge or wall) and gets the dark material (`recess` = the car's own paint in shadow; a floor is added under each gap). No vertex
of the body moves.

`darkSlots` block of the config (metres): `of` the paint material, `into` the dark one (listed in `parts.materials`),
`reach` how far across the gap to look, `tilt` how far a
triangle turns in from the skin before it counts, `minIsland` the smallest connected piece that counts (door handles and other
small solids over their own recess are left alone), `skip` boxes ({x, y, z}, |x|) that are not shut lines.
"""
import json
import struct
import sys

import numpy as np

cfg = json.load(open(sys.argv[1], encoding='utf-8'))
C = cfg['darkSlots']
mats = cfg['parts']['materials']
path = sys.argv[2]
REC = np.dtype([('n', '<3f4'), ('v', '<9f4'), ('a', '<u2')])
data = open(path, 'rb').read()
count = struct.unpack_from('<I', data, 80)[0]
rec = np.frombuffer(data, REC, count, 84).copy()

paint = np.flatnonzero(rec['a'] == mats.index(C['of']))
V = rec['v'][paint].reshape(-1, 3, 3).astype(float)
N = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0])
N /= np.linalg.norm(N, axis=1)[:, None] + 1e-20

# --- connected pieces (triangles sharing vertices) -------------------------------------------------------------------
_, ids = np.unique(np.round(V.reshape(-1, 3) / 1e-4).astype(np.int64), axis=0, return_inverse=True)
F = ids.reshape(-1, 3)
parent = np.arange(F.max() + 1)


def root(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]
        x = parent[x]
    return x


for a, b, c in F:
    r = root(a)
    parent[root(b)] = r
    parent[root(c)] = r
piece = np.array([root(a) for a in F[:, 0]])
_, piece, size = np.unique(piece, return_inverse=True, return_counts=True)
big = size[piece] >= C['minIsland']

# --- a grid of the paint triangles -----------------------------------------------------------------------------------
reach = C['reach']
TILT = np.sin(np.radians(C['tilt']))
CELL = reach * 2
grid = {}
lo = np.floor((V.min(1) - 1e-6) / CELL).astype(int)
hi = np.floor((V.max(1) + 1e-6) / CELL).astype(int)
for t in np.flatnonzero(big):
    for i in range(lo[t, 0], hi[t, 0] + 1):
        for j in range(lo[t, 1], hi[t, 1] + 1):
            for k in range(lo[t, 2], hi[t, 2] + 1):
                grid.setdefault((i, j, k), []).append(t)


def hits(origin, d, tris):
    """Per triangle of `tris`: does the ray from `origin` along `d` cross it within `reach`? (Moller-Trumbore)"""
    a = V[tris, 0]
    e1, e2 = V[tris, 1] - a, V[tris, 2] - a
    p = np.cross(d, e2)
    det = (e1 * p).sum(1)
    ok = np.abs(det) > 1e-12
    inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
    s = origin - a
    u = (s * p).sum(1) * inv
    q = np.cross(s, e1)
    v = (d * q).sum(1) * inv
    t = (e2 * q).sum(1) * inv
    return ok & (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > 3e-4) & (t < reach)


# --- the skin each triangle turns in from: its largest near neighbour facing the same way and out of the car --------
area = np.linalg.norm(np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0]), axis=1) / 2
around = [[] for _ in range(F.max() + 1)]
for t, f in enumerate(F):
    for v in f:
        around[v].append(t)

dark = np.zeros(len(V), bool)
turned = {}
under = {}
skip = C.get('skip', [])
for t in np.flatnonzero(big):
    mid = V[t].mean(0)
    at = (abs(mid[0]), mid[1], mid[2])
    if any(all(b[ax][0] <= at[k] <= b[ax][1] for k, ax in enumerate('xyz')) for b in skip):
        continue
    ring = {u for v in F[t] for u in around[v]}
    ring |= {w for u in ring for v in F[u] for w in around[v]}
    ring = np.array(sorted(ring))
    # skin faces out of the car (away from its long axis); a panel's own inner flange does not, however large it is
    out = mid - [0, 0.7, np.clip(mid[2], -1.6, 1.6)]
    out /= np.linalg.norm(out) + 1e-20
    ring = ring[(N[ring] @ N[t] > -0.2) & (N[ring] @ out > 0.3)]
    if not len(ring):
        continue
    skin = N[ring[np.argmax(area[ring])]]
    across = N[t] - (N[t] @ skin) * skin  # along the skin, towards the other side of the gap
    tilt = np.linalg.norm(across)
    if tilt < TILT:
        continue
    across /= tilt
    turned[t] = across
    under[t] = skin
    near = set()
    lo_, hi_ = np.floor((mid - reach) / CELL).astype(int), np.floor((mid + reach) / CELL).astype(int)
    for i in range(lo_[0], hi_[0] + 1):
        for j in range(lo_[1], hi_[1] + 1):
            for k in range(lo_[2], hi_[2] + 1):
                near.update(grid.get((i, j, k), ()))
    near.discard(t)
    near = np.array(sorted(near), int)
    near = near[(N[near] @ across) < -0.3] if len(near) else near  # the other side faces back
    if not len(near):
        continue
    down = across - skin * 0.35
    rays = (across, down / np.linalg.norm(down))
    # from the middle and near each corner: a long strip triangle may face the other side only at one end
    points = [mid] + [mid * 0.2 + corner * 0.8 for corner in V[t]]
    dark[t] = any(hits(o + N[t] * 3e-4, d, near).any() for o in points for d in rays)

# A turned triangle with dark ones on two sides is part of the same edge: no saw teeth along a line.
edges = {}
for t, f in enumerate(F):
    for a, b in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0])):
        edges.setdefault((min(a, b), max(a, b)), []).append(t)
beside = [set() for _ in F]
for ts in edges.values():
    for t in ts:
        beside[t].update(u for u in ts if u != t)
while True:
    more = [t for t in turned if not dark[t] and sum(dark[u] for u in beside[t]) >= 2]
    if not more:
        break
    dark[more] = True

rec['a'][paint[dark]] = mats.index(C['into'])

# A floor under each gap, so nothing lit shows through it: from the deeper edge of every dark triangle across to under the
# other side. It hides under that side's skin.
floors = []
for t in np.flatnonzero(dark):
    s, across = under[t], turned[t]
    p, q = V[t][np.argsort(V[t] @ s)[:2]]
    a, b = p + across * C['floor'] - s * 0.0015, q + across * C['floor'] - s * 0.0015
    for tri in ((p, q, b), (p, b, a)):
        n = np.cross(tri[1] - tri[0], tri[2] - tri[0])
        if np.linalg.norm(n) > 1e-9:
            floors.append(tri if n @ s > 0 else (tri[0], tri[2], tri[1]))
add = np.zeros(len(floors), REC)
add['v'] = np.array(floors).reshape(-1, 9)
add['a'] = mats.index(C['into'])
with open(path, 'wb') as f:
    f.write(data[:80])
    f.write(struct.pack('<I', count + len(add)))
    f.write(rec.tobytes())
    f.write(add.tobytes())
print(f'{dark.sum()} of {len(V)} {C["of"]} triangles are gap walls -> {C["into"]}, {len(add)} floor triangles added')
