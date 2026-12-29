"""The M3's own fixes to the labelled STL: flared arches and dark exhaust tips.

    python scripts/car-model/bimmer-m3/body.py <car>/model.source.json <parts.stl>

Run between glb-to-parts-stl.py and stl-to-glb.mjs: rewrites the STL in place. Nothing is added or rebuilt.

Flare: the source is a road E46 M3 (body about 1.79 m wide) and the game's wheels sit on a 1.66 m track, so the tyres
would stand proud of the arches. Every vertex near a hub (side view) is pushed outward, fading out with the distance
from the hub and towards the centre line: the model's own surfaces bend. The cabin stays: its large floor faces would come
out through the sills.

Tips: the exhaust tips are single-walled tubes of one material, so their insides shine like the outside. Faces of each
tube that look towards its own axis get the dark material.

Config, car space in metres:
`flare`: `axles` [{z, by}] (the hub's z and the push there), `y` (hub height), `r` [full push inside, none outside] and
`x` [no push inside |x|, full push outside].
`tips`: `of` the pipes' material, `into` the dark one, `behind` (only pipes further back than this z).
"""
import json
import sys

import numpy as np


def smooth(lo, hi, v):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def flare_arches(car, cfg, keep):
    x, y, z = car[..., 0], car[..., 1], car[..., 2]
    push = np.zeros_like(x)
    for axle in cfg['axles']:
        d = np.hypot(z - axle['z'], y - cfg['y'])
        push = np.maximum(push, axle['by'] * (1 - smooth(*cfg['r'], d)))
    push *= smooth(*cfg['x'], np.abs(x))
    push[keep] = 0
    car[..., 0] = x + np.sign(x) * push
    print(f'flare: {int((push > 0.001).any(axis=1).sum())} triangles moved, at most {push.max() * 1000:.0f} mm')


def pieces(tris):
    """Connected-piece label of each triangle (shared corners, 0.5 mm)."""
    _, ids = np.unique(np.round(tris.reshape(-1, 3) / 5e-4).astype(np.int64), axis=0, return_inverse=True)
    faces = ids.reshape(-1, 3)
    parent = np.arange(faces.max() + 1)

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b, c in faces:
        r = root(a)
        parent[root(b)] = r
        parent[root(c)] = r
    return np.array([root(a) for a in faces[:, 0]])


def inner_faces(tris):
    """Faces that look towards the axis (along z) of the tube they belong to."""
    normal = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    normal /= np.linalg.norm(normal, axis=1)[:, None] + 1e-20
    mid = tris.mean(1)
    inner = np.zeros(len(tris), bool)
    label = pieces(tris)
    for piece in np.unique(label):
        of = label == piece
        corners = tris[of].reshape(-1, 3)
        out = mid[of, :2] - (corners.min(0) + corners.max(0))[:2] / 2
        out /= np.linalg.norm(out, axis=1)[:, None] + 1e-20
        inner[of] = (normal[of, :2] * out).sum(1) < -0.5
    return inner


def main(config, stl):
    cfg = json.load(open(config))
    scale, offset, tips = cfg['scale'], cfg['offset'], cfg['tips']
    materials = cfg['parts']['materials']
    record = np.dtype([('normal', '<f4', 3), ('v', '<f4', (3, 3)), ('attr', '<u2')])
    with open(stl, 'rb') as f:
        head = f.read(80)
        count = np.frombuffer(f.read(4), '<u4')[0]
        tris = np.frombuffer(f.read(), record, count).copy()
    # Source axes are the car's own (x left, y up, z nose): only scaled and moved.
    car = tris['v'].astype(np.float64) * scale + offset
    pipes = np.flatnonzero((tris['attr'] == materials.index(tips['of'])) & (car[..., 2].mean(1) < tips['behind']))
    inside = pipes[inner_faces(car[pipes])]
    tris['attr'][inside] = materials.index(tips['into'])
    print(f'tips: {len(inside)} of {len(pipes)} pipe triangles dark')
    cabin = [i for i, name in enumerate(materials) if name.startswith('interior')]
    flare_arches(car, cfg['flare'], np.isin(tris['attr'], cabin))
    tris['v'] = (car - offset) / scale
    with open(stl, 'wb') as f:
        f.write(head)
        f.write(np.uint32(count).tobytes())
        f.write(tris.tobytes())


if __name__ == '__main__':
    main(*sys.argv[1:3])
