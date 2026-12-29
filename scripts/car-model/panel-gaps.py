"""Turn an imported body's shallow shut-line grooves into real panel gaps, in its built GLB.

    python scripts/car-model/panel-gaps.py <car>/model.source.json        (after stl-to-glb.mjs and glb-src-parts.py)

Reads the config's `output` GLB, or the one given as a second argument, and always writes to `output`.

The model draws every shut line (doors, lids, bumper joins) as a groove a few mm deep with a dark floor, which in game reads
as a hairline: the walls are painted and lit like the skin. The groove's walls and floor are taken out and built again from
the two skin edges: a rounded edge in the paint (it catches the light), a dark wall and a floor well below the skin. The rest
of the mesh is the model's own; a skin edge moves at most `roll` + half of `width`, only where the groove was narrower.
Running it twice changes nothing.

A line the model only draws (a thin dark strip lying on the skin, no groove: the 930's fuel flap) is named in `cut`: the
skin is opened along the strip's convex outline and gets the same edges.

`gaps` block (model space, metres): `floor` the material of the model's floor strips, `into` the material of the new walls
(part-materials.ts), `floorMax` the widest floor strip triangle, `width` the dark opening, `roll` the edge radius, `depth`
the floor's depth below the skin, `skip` boxes ({x, y, z}, |x|) where a line stays as the model has it (not a shut line, or its
last cm into a lamp), `shallow` boxes ({x, y, z, depth}, |x|) where another surface
lies just under the skin (the 930's cowl lip), `beside` boxes ({x, y, z}, |x|) where
two grooves run side by side (its engine lid and spoiler foot, the bonnet's rear corners), `cut` boxes ({x, y, z},
model space, `width`) round one drawn outline each. Prints what it did.
"""
import json
import struct
import sys
from collections import defaultdict

import numpy as np

from gltfio import accessor, load_glb

ATTRS = ('POSITION', 'NORMAL', 'TEXCOORD_0')
cfg = json.load(open(sys.argv[1], encoding='utf8'))
G, A = cfg['gaps'], cfg['atlas']
g, binary = load_glb(sys.argv[2] if len(sys.argv) > 2 else cfg['output'])
if g['asset'].get('extras', {}).get('panelGaps'):
    sys.exit(print('panel gaps are already cut'))
prims = g['meshes'][0]['primitives']
name = lambda p: g['materials'][p['material']]['name']
data = {}
for p in prims:
    tri = accessor(g, binary, p['indices']).astype(int).reshape(-1, 3)
    data[name(p)] = np.concatenate([accessor(g, binary, p['attributes'][a]) for a in ATTRS], 1)[tri]


def clip(poly, n, d, keep_inside):
    """Convex polygon of 8-float corners against the 2D half plane dot(q, n) <= d (q = corner[8:10])."""
    out = []
    side = [(p[8:10] @ n - d) * (1 if keep_inside else -1) for p in poly]
    for i, p in enumerate(poly):
        q, a, b = poly[(i + 1) % len(poly)], side[i], side[(i + 1) % len(poly)]
        if a <= 0:
            out.append(p)
        if (a < 0 < b) or (b < 0 < a):
            out.append(p + (q - p) * (a / (a - b)))
    return out


def stitch(tris, lo, hi):
    """Split every triangle edge (within lo..hi) that another corner lies on, so the cut leaves no pinholes and no rim
    side runs on past its corner."""
    near_ = ((tris[..., :3] >= lo) & (tris[..., :3] <= hi)).all(-1).any(1)
    P = np.unique(np.round(tris[near_][..., :3].reshape(-1, 3), 6), axis=0)
    out = list(tris[~near_])
    for t in tris[near_]:
        poly, added = [], False
        for i in range(3):
            a, b = t[i], t[(i + 1) % 3]
            e = b[:3] - a[:3]
            L2 = e @ e
            poly.append(a)
            if L2 < 1e-12:
                continue
            k = (P - a[:3]) @ e / L2
            on = (k > 1e-3) & (k < 1 - 1e-3) & (np.linalg.norm(P - a[:3] - k[:, None] * e, axis=1) < 3e-5)
            for x in np.unique(np.round(k[on], 4)):
                poly.append(a + (b - a) * x)
                added = True
        if not added:
            out.append(t)
            continue
        c = t.mean(0)
        for i in range(len(poly)):
            tt = np.array([c, poly[i], poly[(i + 1) % len(poly)]])
            if np.linalg.norm(np.cross(tt[1, :3] - tt[0, :3], tt[2, :3] - tt[0, :3])) > 1e-10:
                out.append(tt)
    return np.array(out)


def hull_of(q):
    """Counter-clockwise convex hull of 2D points, nearly straight corners dropped."""
    pts = sorted(set(map(tuple, np.round(q, 6))))
    turn = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    def half(seq):
        h = []
        for p in seq:
            while len(h) > 1 and turn(h[-2], h[-1], p) <= 2e-6:
                h.pop()
            h.append(p)
        return h[:-1]
    return np.array(half(pts) + half(pts[::-1]))


# 0. Open the skin along a line the model only draws.
rims = []  # (centre, u, v, [(edge normal, offset)]) of each cut side
for c in G.get('cut', []):
    inside = lambda P: ((P >= [c[k][0] for k in 'xyz']) & (P <= [c[k][1] for k in 'xyz'])).all(-1)
    dark, body = data[G['floor']], data['body']
    strip = inside(dark[..., :3]).all(1)
    pts = dark[strip][..., :3].reshape(-1, 3)
    centre = pts.mean(0)
    face = body[inside(body[..., :3].mean(1))]
    n = np.cross(face[:, 1, :3] - face[:, 0, :3], face[:, 2, :3] - face[:, 0, :3]).sum(0)
    n /= np.linalg.norm(n)
    u = np.cross([0, 0, 1], n)
    u /= np.linalg.norm(u)
    v = np.cross(n, u)
    flat = np.stack([(pts - centre) @ u, (pts - centre) @ v], 1)
    hull = list(hull_of(flat))
    for i in range(len(hull) - 1, -1, -1):  # no near-twin corners, so no slivers
        if len(hull) > 3 and np.linalg.norm(hull[i] - hull[i - 1]) < 0.008:
            del hull[i]
    hull = np.array(hull)
    tri = dark[strip][..., :3]
    longest = np.max([np.linalg.norm(tri[:, (i + 1) % 3] - tri[:, i], axis=1) for i in range(3)], axis=0)
    line = np.median(np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) / longest) / 2
    planes = []
    for i, a in enumerate(hull):
        e = hull[(i + 1) % len(hull)] - a
        en2 = np.array([e[1], -e[0]]) / np.linalg.norm(e)
        planes.append((en2, en2 @ a - line))
    open_ = c['width'] / 2 + G['roll']
    inner = [(en2, d - open_) for en2, d in planes]
    outer = [(en2, d + open_) for en2, d in planes]
    new, cut_n = [], 0
    for t in body:
        q = np.stack([(t[:, :3] - centre) @ u, (t[:, :3] - centre) @ v], 1)
        near_ = np.abs((t[:, :3] - centre) @ n).max() < 0.06 and all((q @ en2 - d).min() < 0 for en2, d in outer)
        if not near_:
            new.append(t)
            continue
        cut_n += 1
        rest = [np.concatenate([t[i], q[i]]) for i in range(3)]
        lid = rest
        for en2, d in inner:
            lid = clip(lid, en2, d, True) if lid else lid
        pieces = [lid]
        for en2, d in outer:
            if not rest:
                break
            pieces.append(clip(rest, en2, d, False))
            rest = clip(rest, en2, d, True)
        for poly in pieces:
            for i in range(1, len(poly) - 1):
                tt = np.array([poly[0], poly[i], poly[i + 1]])[:, :8]
                if np.linalg.norm(np.cross(tt[1, :3] - tt[0, :3], tt[2, :3] - tt[0, :3])) > 1e-9:
                    new.append(tt)
    data['body'] = stitch(np.array(new), pts.min(0) - 0.04, pts.max(0) + 0.04)
    data[G['floor']] = dark[~strip]
    rims += [(centre, u, v, n, inner, 1), (centre, u, v, n, outer, -1)]
    print(f'{strip.sum()} drawn line triangles removed, {cut_n} skin triangles cut ({c.get("name", "cut")})')
body, dark = data['body'], data[G['floor']]

# Weld positions across every part, so an edge shared by the body and a floor strip is one edge.
everything = np.concatenate([D[..., :3].reshape(-1, 3) for D in data.values()])
V, inv = np.unique(np.round(everything, 4), axis=0, return_inverse=True)
F, at = {}, 0
for k, D in data.items():
    F[k] = inv[at:at + len(D) * 3].reshape(-1, 3)
    at += len(D) * 3
FB, FD = F['body'], F[G['floor']]


def normals(P):
    n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
    return n / np.maximum(np.linalg.norm(n, axis=1), 1e-20)[:, None]


def edges_of(f):
    return [(min(f[i], f[(i + 1) % 3]), max(f[i], f[(i + 1) % 3])) for i in range(3)]


def within(c, b):
    return b['x'][0] <= abs(c[0]) <= b['x'][1] and b['y'][0] <= c[1] <= b['y'][1] and b['z'][0] <= c[2] <= b['z'][1]


def skipped(c):
    return any(within(c, b) for b in G.get('skip', []))


def depth_at(c):
    return next((b['depth'] for b in G.get('shallow', []) if within(c, b)), G['depth'])


# 1. The floor strips: narrow dark triangles along the body's edges, grown to the middle rows of a wider strip.
P = V[FD]
area = np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1) / 2
longest = np.max([np.linalg.norm(P[:, (i + 1) % 3] - P[:, i], axis=1) for i in range(3)], axis=0)
narrow = 2 * area / np.maximum(longest, 1e-9) < G['floorMax']
on_body = np.zeros(len(V), bool)
on_body[FB] = True
narrow &= np.array([not skipped(c) for c in P.mean(1)])
floor = narrow & (on_body[FD].sum(1) >= 2)
by_edge = defaultdict(list)
for i, f in enumerate(FD):
    for e in edges_of(f):
        by_edge[e].append(i)
todo = list(np.flatnonzero(floor))
while todo:
    for e in edges_of(FD[todo.pop()]):
        for j in by_edge[e]:
            if narrow[j] and not floor[j]:
                floor[j] = True
                todo.append(j)

# 2. The walls: body triangles hugging a floor strip and turned away from it (or all but on it).
CELL = 0.006
grid = defaultdict(list)
for tri, n in zip(P[floor], normals(P[floor])):
    for i in range(3):
        a, b = tri[i], tri[(i + 1) % 3]
        for t in np.linspace(0, 1, max(2, int(np.linalg.norm(b - a) / 0.0007))):
            q = a + (b - a) * t
            grid[tuple((q // CELL).astype(int))].append((q, n))
for k in grid:
    grid[k] = (np.array([q for q, _ in grid[k]]), np.array([n for _, n in grid[k]]))


def nearest(q):
    key = (q // CELL).astype(int)
    best, bn = 1.0, None
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = grid.get((key[0] + dx, key[1] + dy, key[2] + dz))
                if c is None:
                    continue
                d = np.linalg.norm(c[0] - q, axis=1)
                i = d.argmin()
                if d[i] < best:
                    best, bn = d[i], c[1][i]
    return best, bn


near = [nearest(q) for q in V]
dist = np.array([d for d, _ in near])
skin_n = normals(V[FB])
wall = np.zeros(len(FB), bool)
for i, f in enumerate(FB):
    if dist[f].max() < 0.0055:
        turned = max(abs(skin_n[i] @ near[v][1]) for v in f) < np.cos(np.radians(17))
        wall[i] = turned or dist[f].max() < 0.0022
# In a `beside` box two grooves run side by side and the nearest strip can be the other one's: a face that stands on its own
# strip is a wall too, and so is the rest of that flat face.
strip_n = normals(V[FD])
strips, faces = defaultdict(list), defaultdict(list)
for i in np.flatnonzero(floor):
    for e in edges_of(FD[i]):
        strips[e].append(i)
for i, f in enumerate(FB):
    for e in edges_of(f):
        faces[e].append(i)
small = np.array([dist[f].max() < 0.0065 and any(within(V[f].mean(0), b) for b in G.get('beside', [])) for f in FB])
todo = [i for i in np.flatnonzero(small & ~wall)
        if any(abs(skin_n[i] @ strip_n[j]) < 0.8 for e in edges_of(FB[i]) for j in strips.get(e, []))]
beside = 0
while todo:
    i = todo.pop()
    if wall[i]:
        continue
    wall[i] = True
    beside += 1
    todo += [j for e in edges_of(FB[i]) for j in faces[e] if small[j] and not wall[j] and skin_n[i] @ skin_n[j] > 0.97]
print(f'{beside} more wall triangles between grooves side by side')


def on_rim(a, b):
    """Is the edge a-b a side of a cut outline?"""
    for centre, u, v, n, planes, _ in rims:
        q = np.array([[(V[p] - centre) @ u, (V[p] - centre) @ v] for p in (a, b)])
        if abs((V[a] - centre) @ n) > 0.06:
            continue
        s = np.array([q @ en2 - d for en2, d in planes])
        if s.max() < 2e-4 and (np.abs(s).max(1) < 2e-4).any():
            return True
    return False


# 3. The skin edges left along the groove.
kept = ~wall
count = defaultdict(int)
for f in FB[kept]:
    for e in edges_of(f):
        count[e] += 1
gone = set()
for f in np.concatenate([FB[wall], FD[floor]]):
    gone.update(edges_of(f))
E = []  # (a, b, triangle, corner of a, corner of b)
for i in np.flatnonzero(kept):
    f = FB[i]
    # The underside and ends of a lip are not skin: a groove built on them would poke up through it. That is a face looking
    # down high on the body, and in a `shallow` box (where a lip lies over a surface) any face not looking up.
    c = V[f].mean(0)
    if (skin_n[i][1] < -0.2 and c[1] > 0.6) or (skin_n[i][1] < 0.7 and depth_at(c) < G['depth']):
        continue
    for k in range(3):
        a, b = f[k], f[(k + 1) % 3]
        e = (min(a, b), max(a, b))
        if a != b and count[e] == 1 and (e in gone or on_rim(a, b)):
            E.append((a, b, i, k, (k + 1) % 3))
pos = V.copy()
mid = np.array([(V[a] + V[b]) / 2 for a, b, *_ in E])
along_e = np.array([V[b] - V[a] for a, b, *_ in E])
along_e /= np.linalg.norm(along_e, axis=1)[:, None]
en = skin_n[[e[2] for e in E]]
gd = np.cross(along_e, en)
gd /= np.linalg.norm(gd, axis=1)[:, None]
third = np.array([V[FB[i][(k + 2) % 3]] for _, _, i, k, _ in E])
gd[np.sum((third - mid) * gd, 1) > 0] *= -1

# Half the old opening per edge: to the facing edge across the groove.
samples, owner = [], []
for j, (a, b, *_) in enumerate(E):
    for t in np.linspace(0, 1, max(2, int(np.linalg.norm(V[b] - V[a]) / 0.001))):
        samples.append(V[a] + (V[b] - V[a]) * t)
        owner.append(j)
samples, owner = np.array(samples), np.array(owner)
half = np.full(len(E), np.nan)
for j, (a, b, *_) in enumerate(E):
    found = []
    for t in (0.2, 0.5, 0.8):
        d = samples - (V[a] + (V[b] - V[a]) * t)
        d_o, d_up, d_t = d @ gd[j], d @ en[j], d @ along_e[j]
        c = (np.abs(d_t) < 0.002) & (d_o > 0.0003) & (d_o < 0.014) & (np.abs(d_up) < 0.006) & (gd[owner] @ gd[j] < -0.5)
        if c.any():
            found.append(d_o[c].min())
    if found:
        half[j] = np.median(found) / 2
paired = ~np.isnan(half)
half[~paired] = np.median(half[paired])
drawn = np.array([on_rim(a, b) for a, b, *_ in E])
half[drawn] = G['roll'] + G['width'] / 2  # already opened to size

# A cut outline knows its own directions: into the gap, square to its side.
for j, (a, b, *_) in enumerate(E):
    for centre, u, v, n, planes, sign in rims:
        q = np.array([[(V[p] - centre) @ u, (V[p] - centre) @ v] for p in (a, b)])
        for en2, d in planes:
            if np.abs(q @ en2 - d).max() < 2e-4 and abs((V[a] - centre) @ n) < 0.06 and on_rim(a, b):
                o = sign * (en2[0] * u + en2[1] * v)
                o -= en[j] * (o @ en[j])
                gd[j] = o / np.linalg.norm(o)

# Per vertex: the offset direction (mitred), half opening, and whether the line ends here.
at_vertex = defaultdict(list)
for j, (a, b, *_) in enumerate(E):
    at_vertex[a].append(j)
    at_vertex[b].append(j)
out_dir, hv = {}, {}
length = np.array([np.linalg.norm(V[b] - V[a]) for a, b, *_ in E])
for v, js in at_vertex.items():  # long edges count, slivers don't
    d = (gd[js] * np.minimum(length[js], 0.02)[:, None]).sum(0)
    d = d / max(np.linalg.norm(d), 1e-9)
    mitre = 1 / max(min([float(gd[j] @ d) for j in js if length[j] > 0.003] or [1.0]), 0.6)
    out_dir[v] = d * mitre
    hv[v] = float(np.mean(half[js]))
for _ in range(2):  # no steps in the width along a line
    hv = {v: (h + np.mean([hv[E[j][0]] + hv[E[j][1]] - h for j in at_vertex[v]])) / 2 for v, h in hv.items()}

W, R = G['width'], G['roll']
move, ext = {}, {}
for v, h in hv.items():
    move[v] = max(0.0, W / 2 + R - h)
    ext[v] = min(max(0.0, h - W / 2 - R), 0.004)
    pos[v] = V[v] - out_dir[v] * move[v]
# Where the move would fold a skin triangle over its neighbour (slivers at a junction), move less.
skin = FB[kept]
wide_ = np.cross(V[skin[:, 1]] - V[skin[:, 0]], V[skin[:, 2]] - V[skin[:, 0]])
area2 = np.linalg.norm(wide_, axis=1)
height = area2 / np.maximum(np.max([np.linalg.norm(V[skin[:, i]] - V[skin[:, i - 1]], axis=1) for i in range(3)], axis=0), 1e-9)
for _ in range(8):
    now = np.cross(pos[skin[:, 1]] - pos[skin[:, 0]], pos[skin[:, 2]] - pos[skin[:, 0]])
    folded = (np.sum(now * wide_, 1) < 0.2 * area2 ** 2) & (height > 0.0005)
    if not folded.any():
        break
    for v in set(skin[folded].ravel()) & set(move):
        move[v] *= 0.6
        pos[v] = V[v] - out_dir[v] * move[v]


# Move the skin's own corners with their edge, keeping the livery where it was drawn (the chart its UVs came from).
def chart_uv(chart, p):
    B = A['bounds']
    x, y, z = p
    u = {'left': B['z'][1] - z, 'right': z - B['z'][0], 'top': B['z'][1] - z, 'bottom': B['z'][1] - z,
         'front': x - B['x'][0], 'rear': B['x'][1] - x}[chart]
    w = x - B['x'][0] if chart in ('top', 'bottom') else B['y'][1] - y
    return np.array([(A['charts'][chart][0] + u) / A['width'], (A['charts'][chart][1] + w) / A['height']])


flipped = 0
for key, D in data.items():
    FK = F[key]
    old_n = normals(D[..., :3])
    for i, f in enumerate(FK):
        for k, v in enumerate(f):
            if move.get(v, 0) > 0:
                p, uv = D[i, k, :3].copy(), D[i, k, 6:8]
                q = p + (pos[v] - V[v])
                if key == 'body':
                    for c in A['charts']:
                        if np.abs(chart_uv(c, p) - uv).max() < 2e-4:
                            D[i, k, 6:8] = chart_uv(c, q)
                            break
                D[i, k, :3] = q
    use = kept if key == 'body' else (~floor if key == G['floor'] else np.ones(len(D), bool))
    flipped += int((np.sum(old_n[use] * normals(D[use][..., :3]), 1) < 0).sum())

# 4. Rounded edge in the paint, dark wall, floor. The line runs out shallow where it ends.
ends = {v for v, js in at_vertex.items() if len(js) == 1}
# Ends where the model's own groove goes on, uncut (a skip box starts there).
uncut = np.array([V[q] for f in FD[~floor] for q in f if skipped(V[f].mean(0))])
goes_on = {v for v in ends if np.linalg.norm(uncut - V[v], axis=1).min() < 0.004} if len(uncut) else set()
paint, black = [], []
tilt = np.array([0.37, 0.71, 0.59])
for j, (a, b, i, ka, kb) in enumerate(E):
    # The cap across a groove's end gets a short floor: a long one would run out over the skin.
    cap = not paired[j] and not drawn[j] and length[j] < 0.0035 and (a in ends or b in ends)
    reach = W + 0.001 if paired[j] else 0.003 if cap else 0.014
    rows = {}
    for v, k in ((a, ka), (b, kb)):
        corner = body[i, k]
        p, n, uv = corner[:3], corner[3:6], corner[6:8]
        d, m = out_dir[v], np.linalg.norm(out_dir[v])
        u = d / m
        deep = max(depth_at(V[v]) * (0.3 if v in ends else 1), R + 0.0003) + (0.0006 if gd[j] @ tilt > 0 else 0)
        e = ext[v]

        def vert(o, h, normal):
            normal = normal / np.linalg.norm(normal)
            return np.concatenate([p + d * o - n * h, normal, uv])

        top = [np.concatenate([p, n, uv])]
        if e > 0.0002:
            top.append(vert(e, 0, n))
        else:
            top.append(top[0])
        for th in np.radians((30, 60, 90)):
            top.append(vert(e + R * np.sin(th), R * (1 - np.cos(th)), np.cos(th) * n + np.sin(th) * u))
        wall_rows = [vert(e + R, R, u), vert(e + R, deep, u)]
        # The floor reaches under the other side; further where no skin edge faces this one (a bumper's rubber does).
        floor_rows = [vert(e + R, deep, n), vert(e + R + reach, deep, n)]
        rows[v] = (top, wall_rows, floor_rows)
    for out, part in ((paint, 0), (black, 1), (black, 2)):
        ra, rb = rows[a][part], rows[b][part]
        for s in range(len(ra) - 1):
            for tri in ((rb[s], ra[s], ra[s + 1]), (rb[s], ra[s + 1], rb[s + 1])):
                t = np.array(tri)
                if np.linalg.norm(np.cross(t[1, :3] - t[0, :3], t[2, :3] - t[0, :3])) > 1e-9:
                    out.append(t)
    # Where a line ends in an uncut groove its floor goes on a little under the skin, or a pinhole stays at the join.
    for v, way in ((a, -1), (b, 1)):
        if v in goes_on:
            r0, r1 = rows[v][2]
            q0, q1 = r0.copy(), r1.copy()
            q0[:3] += along_e[j] * way * 0.003
            q1[:3] += along_e[j] * way * 0.003
            near, far = ((r0, r1), (q0, q1)) if way > 0 else ((q0, q1), (r0, r1))
            black.append(np.array((far[0], near[0], near[1])))
            black.append(np.array((far[0], near[1], far[1])))
floor_n = np.zeros((len(V), 3))
for f, n in zip(FD[floor], normals(V[FD[floor]])):
    floor_n[f] += n
bare = np.linalg.norm(floor_n, axis=1) == 0
for f, n in zip(FB[kept], skin_n[kept]):
    floor_n[f[bare[f]]] += n
floor_n /= np.maximum(np.linalg.norm(floor_n, axis=1), 1e-9)[:, None]
# The other parts' edges along a groove (a bumper's rubber, a seal) get a dark wall down the skin too.
for key, D in data.items():
    if key == 'body':
        continue
    other = ~floor if key == G['floor'] else np.ones(len(D), bool)
    for i in np.flatnonzero(other):
        for k in range(3):
            a, b = F[key][i][k], F[key][i][(k + 1) % 3]
            if a == b or (min(a, b), max(a, b)) not in gone or skipped((V[a] + V[b]) / 2):
                continue
            top = D[i, [k, (k + 1) % 3]]
            low = top.copy()
            low[:, :3] -= floor_n[[a, b]] * np.array([[depth_at(V[a])], [depth_at(V[b])]])
            black += [np.array((top[1], top[0], low[0])), np.array((top[1], low[0], low[1]))]
# The model's own floor strips stay, let down to the new depth: they back every line, whatever is across it.
low = dark[floor].copy()
low[..., :3] -= floor_n[FD[floor]] * (np.array([depth_at(q) for q in V])[FD[floor]][..., None] + 0.0006)
black = np.concatenate([np.array(black), low])
black[..., 6:8] = np.stack([black[..., 0], black[..., 1] + black[..., 2]], -1)
data['body'] = np.concatenate([body[kept], np.array(paint)])
data[G['floor']] = dark[~floor]
data[G['into']] = black

print(f'{floor.sum()} floor and {wall.sum()} wall triangles rebuilt along {len(E)} skin edges ({int(paired.sum())} facing pairs); '
      f'{sum(m > 0 for m in move.values())} of {len(move)} edge points widened (max {max(move.values()) * 1000:.1f} mm), '
      f'{flipped} triangles turned over; +{len(paint)} paint, +{len(black)} dark triangles')

# Same layout as stl-to-glb.mjs: the buffer views of each primitive in turn; untouched parts keep their bytes.
out, views = bytearray(), {}


def put(old, raw):
    while len(out) % 4:
        out.append(0)
    views[old] = (len(out), len(raw))
    out.extend(raw)


touched = {'body', G['floor'], G['into']} | {k for k, f in F.items() if any(move.get(v, 0) > 0 for v in f.reshape(-1))}
if G['into'] not in map(name, prims):  # a new material, primitive and its accessors
    g['materials'].append({**g['materials'][prims[0]['material']], 'name': G['into']})
    at = len(g['accessors'])
    for i, kind in enumerate(('VEC3', 'VEC3', 'VEC2', 'SCALAR')):
        g['accessors'].append({'bufferView': len(g['bufferViews']), 'componentType': 5126 if i < 3 else 5123, 'count': 0, 'type': kind})
        g['bufferViews'].append({'buffer': 0, 'byteOffset': 0, 'byteLength': 0, 'target': 34962 if i < 3 else 34963})
    prims.append({'attributes': dict(zip(ATTRS, range(at, at + 3))), 'indices': at + 3, 'material': len(g['materials']) - 1})
for p in prims:
    acc = [g['accessors'][p['attributes'][a]] for a in ATTRS] + [g['accessors'][p['indices']]]
    if name(p) not in touched:
        for a in acc:
            v = g['bufferViews'][a['bufferView']]
            put(a['bufferView'], binary[v['byteOffset']:v['byteOffset'] + v['byteLength']])
        continue
    rows, first, idx = np.unique(data[name(p)].reshape(-1, 8).astype('<f4'), axis=0, return_index=True, return_inverse=True)
    order = np.argsort(first)  # first use first, like the converter
    rank = np.empty(len(order), int)
    rank[order] = np.arange(len(order))
    rows, idx = rows[order], rank[idx.reshape(-1)]
    for a, (lo, hi) in zip(acc, ((0, 3), (3, 6), (6, 8))):
        a['count'] = len(rows)
        put(a['bufferView'], rows[:, lo:hi].tobytes())
    acc[0]['min'], acc[0]['max'] = rows[:, :3].min(0).astype(float).tolist(), rows[:, :3].max(0).astype(float).tolist()
    wide = len(rows) > 65535
    acc[3].update(componentType=5125 if wide else 5123, count=len(idx))
    put(acc[3]['bufferView'], idx.astype('<u4' if wide else '<u2').tobytes())
while len(out) % 4:
    out.append(0)
for i, (start, size) in views.items():
    g['bufferViews'][i].update(byteOffset=start, byteLength=size)
g['buffers'][0]['byteLength'] = len(out)
g['asset'].setdefault('extras', {})['panelGaps'] = True
js = json.dumps(g, separators=(',', ':'), ensure_ascii=False).encode()
js += b' ' * (-len(js) % 4)
with open(cfg['output'], 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(out)))
    f.write(struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(out), b'BIN\0') + out)
print('wrote', cfg['output'])
