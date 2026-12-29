"""The M3's own fixes to the labelled STL: arch flares, the bonnet's power dome, wing vent bars and dark exhaust tips.

    python scripts/car-model/bimmer-m3/body.py <car>/model.source.json <parts.stl>

Run between glb-to-parts-stl.py and stl-to-glb.mjs: rewrites the STL in place. Nothing is added or rebuilt: the source's own
surfaces move.

Flare: the source's arches are flatter than the real M3's. A band round each wheel opening is pushed outward: full height
near the lip, then a short drop back to the panel, so the flare has an edge. Towards the bumpers it runs out over a longer
way instead. The model's own surfaces bend (faces there are split first, finely enough to carry the edge). The cabin stays:
its large floor faces would come out through the sills.

Dome: the real M3's bonnet rises in the middle, from the air slot forward; the source's is flat. Same method: its own
surface is raised, with a short slope at the sides and a long one at the front.

Vents: the bright bars in the wing vents stick out past their opening; their ends are drawn in to its edge.

Markers: the wing's side marker lamps lie less than a millimetre proud and flickered from a distance; they stand out a bit
more.

Tips: the exhaust tips are single-walled tubes of one material, so their insides shine like the outside. Faces of each
tube that look towards its own axis get the dark material.

Config, car space in metres:
`flare`: `axles` [{z, by, bumper}] (the hub's z, the push there, and the angles between which the band turns into the long
run-out: 0 = nose, 90 = up, 180 = tail), `y` (hub height), `band` [distances from the lip, share of the push], `runout`
(its length), `edge` (longest edge left in the flare) and `x` [no push inside |x|, full push outside].
`dome`: `by` (height), `rear` and `front` [z where it is 0 / full, full / 0], `half` [[z, ...], [half width, ...]], `side`
(half the width of the side slope), `y` (nothing below it moves), `edge`.
`vents`: `bars` and `opening` (materials), `box` [|x|, y, z ranges], `inset` (gap left at the ends).
`markers`: `of` (material), `x` (only further out than this), `by`.
`tips`: `of` the pipes' material, `into` the dark one, `behind` (only pipes further back than this z).
"""
import json
import sys

import numpy as np


def smooth(lo, hi, v):
    """0 at lo, 1 at hi (hi may be the lower one)."""
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def split_long(tris, tag, near, longest):
    """Halves every edge longer than `longest` whose middle is `near` an arch; both faces of an edge agree, so no cracks."""
    for _ in range(8):  # slivers would go on for ever
        nxt = np.roll(tris, -1, axis=1)
        mid = (tris + nxt) / 2
        cut = (np.linalg.norm(nxt - tris, axis=2) > longest) & near(mid)
        out, tags = [tris[~cut.any(1)]], [tag[~cut.any(1)]]
        for k in range(3):  # one cut edge (k), or two (k and k + 1)
            a, b, c = tris[:, k], tris[:, (k + 1) % 3], tris[:, (k + 2) % 3]
            m, n = mid[:, k], mid[:, (k + 1) % 3]
            one = cut[:, k] & ~cut[:, (k + 1) % 3] & ~cut[:, (k + 2) % 3]
            two = cut[:, k] & cut[:, (k + 1) % 3] & ~cut[:, (k + 2) % 3]
            for of, faces in ((one, [(a, m, c), (m, b, c)]), (two, [(m, b, n), (a, m, n), (a, n, c)])):
                for f in faces:
                    out.append(np.stack(f, 1)[of])
                    tags.append(tag[of])
        full = cut.all(1)
        (a, b, c), (m, n, o) = (tris[full].transpose(1, 0, 2), mid[full].transpose(1, 0, 2))
        for f in ((a, m, o), (m, b, n), (o, n, c), (m, n, o)):
            out.append(np.stack(f, 1))
            tags.append(tag[full])
        tris, tag = np.concatenate(out), np.concatenate(tags)
    return tris, tag


def lip_radius(skin, axle, hub_y):
    """The arch opening's radius around the hub, per angle (0 = nose, 90 = up), read off the outer skin."""
    n = np.cross(skin[:, 1] - skin[:, 0], skin[:, 2] - skin[:, 0])
    side = (np.abs(skin[..., 0]).mean(1) > 0.6) & (np.abs(n[:, 0]) > 0.3 * (np.linalg.norm(n, axis=1) + 1e-20))
    p = skin[side].reshape(-1, 3)
    dz, dy = p[:, 2] - axle['z'], p[:, 1] - hub_y
    r, angle = np.hypot(dz, dy), np.degrees(np.arctan2(dy, dz)) % 360
    at = np.arange(-15, 200, 5.0)
    lip = np.array([r[np.abs((angle - a + 180) % 360 - 180) < 3].min() for a in at])
    lip = np.convolve(np.pad(lip, 2, 'edge'), [0.1, 0.2, 0.4, 0.2, 0.1], 'valid')
    return lambda a: np.interp((a + 90) % 360 - 90, at, lip)


def flare_arches(car, tag, cfg, skin, cabin):
    lips = [lip_radius(car[tag == skin], a, cfg['y']) for a in cfg['axles']]

    def push_at(p):
        x, y, z = p[..., 0], p[..., 1], p[..., 2]
        push = np.zeros_like(x)
        for axle, lip in zip(cfg['axles'], lips):
            dz, dy = z - axle['z'], y - cfg['y']
            angle = np.degrees(np.arctan2(dy, dz))
            out = np.hypot(dz, dy) - lip(angle)
            # 0 over the arch, 1 where it runs out into the bumper
            angle = (angle + 90) % 360 - 90
            soft = smooth(*axle['bumper'], angle)
            band = np.interp(out, cfg['band'][0], np.array(cfg['band'][1]))
            wide = 1 - smooth(0, cfg['runout'], out)
            push = np.maximum(push, axle['by'] * (band * (1 - soft) + wide * soft))
        return push * smooth(*cfg['x'], np.abs(x))

    car, tag = split_long(car, tag, lambda p: push_at(p) > 0.001, cfg['edge'])
    push = push_at(car)
    push[np.isin(tag, cabin)] = 0
    car[..., 0] += np.sign(car[..., 0]) * push
    print(f'flare: {int((push > 0.001).any(axis=1).sum())} triangles moved, at most {push.max() * 1000:.0f} mm')
    return car, tag


def raise_dome(car, tag, cfg, cabin):
    def lift_at(p):
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
        half = np.interp(z, *cfg['half'])
        side = 1 - smooth(-cfg['side'], cfg['side'], x - half)
        return cfg['by'] * side * smooth(*cfg['rear'], z) * (1 - smooth(*cfg['front'], z)) * (y > cfg['y'])

    car, tag = split_long(car, tag, lambda p: lift_at(p) > 0.0003, cfg['edge'])
    lift = lift_at(car)
    lift[np.isin(tag, cabin)] = 0
    car[..., 1] += lift
    print(f'dome: {int((lift > 0.001).any(axis=1).sum())} triangles moved, at most {lift.max() * 1000:.0f} mm')
    return car, tag


def trim_bars(car, tag, cfg, materials):
    def inside(p):
        q = np.stack([np.abs(p[..., 0]), p[..., 1], p[..., 2]], -1)
        return np.all([(q[..., k] > lo) & (q[..., k] < hi) for k, (lo, hi) in enumerate(cfg['box'])], axis=0)

    bars = (tag == materials.index(cfg['bars'])) & inside(car.mean(1))
    hole = car[(tag == materials.index(cfg['opening'])) & inside(car.mean(1))].reshape(-1, 3)
    at = np.arange(hole[:, 1].min() + 0.01, hole[:, 1].max() - 0.01, 0.004)
    ends = np.array([[f(hole[np.abs(hole[:, 1] - y) < 0.006, 2]) for f in (np.min, np.max)] for y in at])
    p = car[bars]
    lo, hi = (np.interp(p[..., 1], at, ends[:, k]) for k in (0, 1))
    z = np.clip(p[..., 2], lo + cfg['inset'], hi - cfg['inset'])
    print(f'vents: {int((z != p[..., 2]).sum())} bar corners drawn in, at most {np.abs(z - p[..., 2]).max() * 1000:.0f} mm')
    p[..., 2] = z
    car[bars] = p
    return car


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
    car, tag = flare_arches(car, tris['attr'], cfg['flare'], materials.index('body'), cabin)
    car, tag = raise_dome(car, tag, cfg['dome'], cabin)
    car = trim_bars(car, tag, cfg['vents'], materials)
    lens = (tag == materials.index(cfg['markers']['of'])) & (np.abs(car[..., 0]).mean(1) > cfg['markers']['x'])
    car[lens, :, 0] += np.sign(car[lens, :, 0]) * cfg['markers']['by']
    tris = np.zeros(len(car), record)
    tris['v'], tris['attr'] = (car - offset) / scale, tag
    with open(stl, 'wb') as f:
        f.write(head)
        f.write(np.uint32(len(tris)).tobytes())
        f.write(tris.tobytes())


if __name__ == '__main__':
    main(*sys.argv[1:3])
