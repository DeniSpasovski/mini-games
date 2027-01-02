"""Drop the triangles of a converted car GLB that no view from outside can reach (inner skins, the cockpit's floor, backs of trim).

    pip install numpy embreex
    python3 scripts/car-model/glb-drop-hidden.py <car>/model.source.json

Last step, after stl-to-glb.mjs and glb-src-parts.py (bake park-lods.mjs before it: the inner triangles plug the parked
car's holes): rewrites `output`. Nothing visible changes: no vertex moves, normals and
UVs stay. From random points on each triangle rays go out in random directions; the first one that leaves the car keeps it. So does
any of the CAMERAS having it in view (a sliver seen down a narrow gap, which random rays miss).
Glass and lamp covers let rays through (SEE_THROUGH), and so does the back of a single-sided face, which the game does not draw;
`<part>:2s` parts block from both sides. The car's shadow stays whole: a hidden triangle is kept
where a line to the sun meets no other shadow-casting triangle, neither above it nor as the next thing below it (NO_SHADOW_PARTS
in cars/shared/car-model.ts, cockpit and glass among them, count as casting none). One closer to the road than ROAD_BIAS does not count: the
shadow map's bias lets the sun under it. Big triangles get more rays (RAYS_PER_CM2). Fixed seeds: same input, same output.
Every camera of the game is outside the car: do not use it for a car with a cockpit camera.
"""
import json
import os
import re
import struct
import sys
from multiprocessing import Pool

import numpy as np

SEE_THROUGH = {'glass', 'ventglass', 'lens', 'lenscover', 'lensclear', 'lampclear', 'redcover', 'lampfilter', 'lampflutes', 'lampgloss', 'smokedred', 'brakecover', 'brakered', 'clearweave'}
RAYS = 4000  # per triangle without a way out before it counts as hidden
RAYS_PER_CM2 = 100
BATCH = 8  # rays per triangle and round
LOW_SUN = 0.05  # sine of the lowest sun
ROAD_BIAS = 0.35  # metres along the sun line (the map's own bias is 0.24)
PIXELS = (2000, 1100)  # a camera's picture, over the car alone
CAMERAS = [  # all round the car: (metres from its middle, metres up)
    (r * np.sin(a), y, r * np.cos(a))
    for a in np.radians(np.arange(0, 360, 5))
    for r, y in ((2.9, 0.75), (2.9, 1.55), (5.5, 0.12), (5.5, 1.35), (4, 3.6), (9, 0.5))
]
STEP = 1e-4  # metres past a surface before the ray goes on
TYPES = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}
SIZES = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def load(path):
    data = open(path, 'rb').read()
    n = struct.unpack_from('<I', data, 12)[0]
    return json.loads(data[20:20 + n]), data[28 + n:]


def accessor(j, bin_, i):
    a = j['accessors'][i]
    k = SIZES[a['type']]
    start = j['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(bin_, TYPES[a['componentType']], a['count'] * k, start).reshape(-1, k)


def hidden(ids):
    """The triangles of `ids` whose rays all end on the car."""
    from embreex import rtcore_scene
    from embreex.mesh_construction import TriangleMesh

    scene = rtcore_scene.EmbreeScene()
    TriangleMesh(scene, V[solid])
    sn, s2 = N[solid], two[solid]
    rng = np.random.default_rng(int(ids[0]))
    alive, out, done = ids, [], 0
    while len(alive):
        m = len(alive) * BATCH
        t = np.repeat(alive, BATCH)
        d = rng.normal(size=(m, 3))
        d /= np.linalg.norm(d, axis=1)[:, None]
        d[painted[t] & ((d * N[t]).sum(1) < 0)] *= -1  # the paint is only drawn from its front
        w = rng.dirichlet((1, 1, 1), m)
        o = np.einsum('rk,rkc->rc', w, V[t]) + d * 2 * STEP
        act, free = np.arange(m), np.zeros(m, bool)
        for _ in range(64):
            hit = scene.run(o[act].astype(np.float32), d[act].astype(np.float32), query='INTERSECT', output=1)
            on = hit['primID'] >= 0
            free[act[~on]] = True
            act, g, far = act[on], hit['primID'][on], hit['tfar'][on]
            back = ~s2[g] & ((sn[g] * d[act]).sum(1) <= 0)  # seen from outside this face shows its back: not drawn
            act = act[back]
            o[act] += d[act] * (far[back] + STEP)[:, None]
            if not len(act):
                break
        done += BATCH
        alive = alive[~free.reshape(-1, BATCH).any(1)]
        out.append(alive[need[alive] <= done])
        alive = alive[need[alive] > done]
    return np.concatenate(out)


def seen(camera):
    """The triangles a camera at `camera` (x, y, z) has in view: rays miss a sliver behind a shut line, pixels do not."""
    from embreex import rtcore_scene
    from embreex.mesh_construction import TriangleMesh

    scene = rtcore_scene.EmbreeScene()
    TriangleMesh(scene, V)
    eye = np.array(camera, np.float32)
    ahead = (V.reshape(-1, 3).min(0) + V.reshape(-1, 3).max(0)) / 2 - eye
    ahead /= np.linalg.norm(ahead)
    side = np.cross(ahead, (0, 1, 0))
    side /= np.linalg.norm(side)
    up = np.cross(side, ahead)
    rel = V.reshape(-1, 3) - eye
    u, v = rel @ side / (rel @ ahead), rel @ up / (rel @ ahead)  # the car's extent on the picture plane
    u, v = np.meshgrid(np.linspace(u.min(), u.max(), PIXELS[0]), np.linspace(v.min(), v.max(), PIXELS[1]))
    d = ahead + u.reshape(-1, 1) * side + v.reshape(-1, 1) * up
    d = (d / np.linalg.norm(d, axis=1)[:, None]).astype(np.float32)
    o = np.tile(eye, (len(d), 1))
    found = np.zeros(len(V), bool)
    for _ in range(64):
        hit = scene.run(o, d, query='INTERSECT', output=1)
        on = hit['primID'] >= 0
        o, d, g, far = o[on], d[on], hit['primID'][on], hit['tfar'][on]
        back = ~two[g] & ((N[g] * d).sum(1) > 0)
        found[g[~back]] = True
        go = back | ~solid[g]
        o, d = (o[go] + d[go] * (far[go] + STEP)[:, None]).astype(np.float32), d[go]
        if not len(d):
            break
    return np.flatnonzero(found)


def shades(ids, caster, rest, dark):
    """The triangles of `ids` that shade something on their own (`caster`: what else casts, `rest`: all that stays,
    `dark`: which of `rest` cast)."""
    from embreex import rtcore_scene
    from embreex.mesh_construction import TriangleMesh

    scene = rtcore_scene.EmbreeScene()
    TriangleMesh(scene, caster)
    below = rtcore_scene.EmbreeScene()
    TriangleMesh(below, rest)
    rng = np.random.default_rng(int(ids[0]))
    alive, out, done = ids, [], 0
    while len(alive):
        t = np.repeat(alive, BATCH)
        up, turn = rng.uniform(LOW_SUN, 1, len(t)), rng.uniform(0, 2 * np.pi, len(t))
        flat = np.sqrt(1 - up * up)
        d = np.stack([flat * np.cos(turn), up, flat * np.sin(turn)], 1).astype(np.float32)
        o = np.einsum('rk,rkc->rc', rng.dirichlet((1, 1, 1), len(t)), V[t]).astype(np.float32)
        free = scene.run(o, d, query='INTERSECT') < 0
        hit = below.run(o[free], -d[free], query='INTERSECT', output=1)
        road = o[free][:, 1] / d[free][:, 1] - hit['tfar']  # from that hit on to the road (y 0)
        free[free] = (hit['primID'] < 0) | ~dark[hit['primID']] | (road < ROAD_BIAS)
        free = free.reshape(-1, BATCH).any(1)
        out.append(alive[free])
        done += BATCH
        alive = alive[~free]
        alive = alive[need[alive] > done]
    return np.concatenate(out)


path = json.load(open(sys.argv[1], encoding='utf-8'))['output']
J, BIN = load(path)
prims = J['meshes'][0]['primitives']
tris = [accessor(J, BIN, p['indices']).reshape(-1, 3) for p in prims]
V = np.concatenate([accessor(J, BIN, p['attributes']['POSITION'])[t] for p, t in zip(prims, tris)]).astype(np.float32)
owner = np.concatenate([np.full(len(t), i) for i, t in enumerate(tris)])
names = [J['materials'][p['material']]['name'] for p in prims]
N = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0])
area = np.linalg.norm(N, axis=1)
N /= area[:, None] + 1e-20
need = RAYS + area / 2 * 1e4 * RAYS_PER_CM2
two = np.array([n.endswith(':2s') for n in names])[owner]
painted = np.array([n in ('body', 'livery') for n in names])[owner]
solid = np.array([n.removesuffix(':2s') not in SEE_THROUGH for n in names])[owner]
code = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/games/rally/cars/shared/car-model.ts'), encoding='utf-8').read()
no_shadow = set(re.findall(r"'(\w+)'", re.search(r'NO_SHADOW_PARTS = new Set\(\[(.*?)\]\)', code, re.S)[1]))
casts = np.array([n.removesuffix(':2s') not in no_shadow and not n.startswith('src:int:') for n in names])[owner]

if __name__ == '__main__':
    with Pool() as pool:
        mixed = np.random.default_rng(1).permutation(len(V))
        gone = np.concatenate(pool.map(hidden, np.array_split(mixed, 64), 1))
        keep = np.ones(len(V), bool)
        keep[gone] = False
        keep[np.concatenate(pool.map(seen, CAMERAS, 4))] = True
        gone = np.flatnonzero(~keep)
        shade = gone[casts[gone]]
        stay = (V[keep & casts], V[keep & solid], casts[keep & solid])
        keep[np.concatenate(pool.starmap(shades, [(ids, *stay) for ids in np.array_split(shade, 32) if len(ids)], 1))] = True

    out, views, accs = bytearray(), [], []

    def add(arr, old):
        a = dict(J['accessors'][old])
        while len(out) % 4:
            out.append(0)
        views.append({**J['bufferViews'][a['bufferView']], 'byteOffset': len(out), 'byteLength': arr.nbytes})
        out.extend(arr.tobytes())
        a.pop('byteOffset', None)
        a.update(bufferView=len(views) - 1, count=len(arr))
        if 'min' in a:
            a.update(min=arr.min(0).tolist(), max=arr.max(0).tolist())
        accs.append(a)
        return len(accs) - 1

    left = []
    for i, (p, t) in enumerate(zip(prims, tris)):
        k = t[keep[owner == i]]
        print(f'{names[i]}: {len(t)} -> {len(k)} triangles')
        if not len(k):
            continue
        used, idx = np.unique(k, return_inverse=True)
        attributes = {s: add(accessor(J, BIN, a)[used], a) for s, a in p['attributes'].items()}
        left.append({**p, 'attributes': attributes, 'indices': add(idx.reshape(-1, 1).astype(t.dtype), p['indices'])})
    while len(out) % 4:
        out.append(0)
    J['meshes'][0]['primitives'] = left
    J['bufferViews'], J['accessors'] = views, accs
    J['buffers'][0]['byteLength'] = len(out)
    js = json.dumps(J, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(out)) + struct.pack('<I4s', len(js), b'JSON') + js)
        f.write(struct.pack('<I4s', len(out), b'BIN\0') + out)
    print(f'{path}: {len(V)} -> {keep.sum()} triangles')
