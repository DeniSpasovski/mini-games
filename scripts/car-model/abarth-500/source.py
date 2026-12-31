"""
The road car out of the source model ("Fiat 500 Abarth" by attix84work, CC BY 4.0), in the game's axes: metres, +x the
car's left, +y up from the road, +z the nose, z = 0 at the centre of mass. `parts()` gives its panels, glass, lamps, trim
and cabin by part material; the wheels, brakes, badges and the rear bench stay behind. `Skin` is the body's outside as
heights, for the rally kit laid on it (rally.py).
"""

import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, '..'), os.path.join(HERE, '..', 'yugo-rally'), os.path.join(HERE, '..', 'norma-m20-fc')]
from gltfio import accessor, load_glb, node_matrix  # noqa: E402
from shell import Heights  # noqa: E402  (yugo-rally/shell.py)

SOURCE = 'sources/cars/abarth-500/model/abarth-500-attix84work.glb'
UNIT = 0.01  # the model is in centimetres
WHEELBASE = 2.309  # between the model's wheel centres (real car: 2.300 m)
AXLE_F = 0.9  # 61 % of the weight on the front wheels
AXLE_R = AXLE_F - WHEELBASE
SRC_AXLE_F = 1.056  # the front hub in the model
SHIFT_Z = AXLE_F - SRC_AXLE_F
LIFT = 0.045  # gravel ride height: how much higher than the road car the body sits

# Source materials the game builds itself (wheels, brakes) or that are makers' badges.
GONE_MATERIALS = {'Tyre', 'Rims_Main', 'Rims_Secondary', 'LockNut', 'Cerchi_Main_CapNut', 'Brakedisc', 'Abarth_Logo'}


def primitives():
    """(mesh name, material, triangles (n, 3, 3) in the game's frame), every triangle wound to its vertex normals."""
    g, binary = load_glb(SOURCE)
    out = []

    def walk(i, M):
        n = g['nodes'][i]
        M = M @ node_matrix(n)
        if 'mesh' in n:
            normal = np.linalg.inv(M[:3, :3]).T
            for p in g['meshes'][n['mesh']]['primitives']:
                mat = g['materials'][p['material']].get('name', '')
                if mat in GONE_MATERIALS:
                    continue
                P = accessor(g, binary, p['attributes']['POSITION'])
                N = accessor(g, binary, p['attributes']['NORMAL']) @ normal.T
                P = P @ M[:3, :3].T + M[:3, 3]
                idx = accessor(g, binary, p['indices']).astype(np.int64).ravel()
                t = P[idx].reshape(-1, 3, 3) * UNIT
                t[..., 1] += LIFT
                t[..., 2] += SHIFT_Z
                face = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
                back = (face * N[idx].reshape(-1, 3, 3).sum(1)).sum(1) < 0
                t[back] = t[back][:, ::-1]
                out.append((g['meshes'][n['mesh']].get('name', ''), mat, t))
        for c in n.get('children', []):
            walk(c, M)

    for s in g['scenes'][g.get('scene', 0)]['nodes']:
        walk(s, np.eye(4))
    return out


def components(tris):
    """A label per triangle: which welded piece it belongs to."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    ids = np.unique(np.round(tris.reshape(-1, 3) * 1e4).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1, 3)
    n = ids.max() + 1
    edges = coo_matrix((np.ones(2 * len(ids)), (ids[:, [0, 1]].ravel(), ids[:, [1, 2]].ravel())), shape=(n, n))
    return connected_components(edges, directed=False)[1][ids[:, 0]]


def pieces(tris):
    lab = components(tris)
    for i in np.unique(lab):
        t = tris[lab == i]
        p = t.reshape(-1, 3)
        yield t, p.min(0), p.max(0)


def cut(tris, axis, at):
    """The triangles split along the plane `axis` = `at`, so none crosses it."""
    d = tris[..., axis] - at
    crosses = (d.min(1) < -1e-6) & (d.max(1) > 1e-6)
    out = [tris[~crosses]]
    for t, h in zip(tris[crosses], d[crosses]):
        sides = ([], [])
        for i in range(3):
            a, b, ha, hb = t[i], t[(i + 1) % 3], h[i], h[(i + 1) % 3]
            if ha <= 0:
                sides[0].append(a)
            if ha >= 0:
                sides[1].append(a)
            if ha * hb < 0:
                m = a + (b - a) * (ha / (ha - hb))
                sides[0].append(m)
                sides[1].append(m)
        out += [np.array([[q[0], q[i], q[i + 1]] for i in range(1, len(q) - 1)]) for q in sides if len(q) > 2]
    return np.concatenate(out)


# the plate holder that hangs into the front intake: half width, bottom, top
TONGUE = (0.3, 0.43, 0.497)


def open_mouth(t):
    """The paint without the plate holder: one open mouth, with a clean upper lip."""
    front = t[..., 2].min(1) > 1.55
    f = t[front]
    for axis, at in ((0, -TONGUE[0]), (0, TONGUE[0]), (1, TONGUE[1]), (1, TONGUE[2])):
        f = cut(f, axis, at)
    c = f.mean(1)
    gone = (np.abs(c[:, 0]) < TONGUE[0]) & (c[:, 1] > TONGUE[1]) & (c[:, 1] < TONGUE[2])
    return np.concatenate([t[~front], f[~gone]])


def ramp(v, a, b):
    """0 at `a`, 1 at `b`, eased at both ends."""
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


HUB_Y = 0.351
WIDE = 0.085  # how far the fenders stand out over the wheels


def swell(z, y):
    """How much wider the rally car's side is than the road car's, at each point of it: a soft swelling over each wheel
    that runs on into the bumper beside it."""
    z, y = np.broadcast_arrays(np.asarray(z, float), np.asarray(y, float))
    dy = y - HUB_Y
    out = np.zeros(z.shape)
    for hub, end in ((AXLE_F, 1), (AXLE_R, -1)):
        dz = (z - hub) * end  # towards the bumper
        a = np.degrees(np.arctan2(dy, dz))
        reach = np.interp(a, [-90, 0, 25, 60, 90, 120, 180], [0.56, 0.58, 0.52, 0.51, 0.52, 0.54, 0.58])
        over = WIDE * (1 - ramp(np.hypot(dz, dy), 0.385, reach))
        if end > 0:
            deep = np.interp(z, [1.15, 1.3, 1.4, 1.5, 1.58, 1.66], [WIDE, 0.09, 0.11, 0.105, 0.075, 0.0])
            low = deep * (1 - ramp(y, 0.42, 0.58)) * ramp(z, 0.98, 1.2)
        else:
            deep = np.interp(z, [-1.99, -1.93, -1.85, -1.7], [0.0, 0.035, 0.065, WIDE])
            low = deep * (1 - ramp(y, 0.46, 0.68)) * ramp(-z, 1.5, 1.72)
        # the larger of the two, blended where they meet
        h = np.clip(0.5 + (over - low) / 0.06, 0, 1)
        out = np.maximum(out, low + (over - low) * h + 0.015 * h * (1 - h) * (np.minimum(over, low) > 1e-4))
    return out


def fine(tris, longest):
    """The triangles split until no edge is longer than `longest`; neighbours split a shared edge alike."""
    done = [tris[:0]]
    while len(tris):
        e = np.linalg.norm(tris[:, [1, 2, 0]] - tris, axis=2)
        long = e > longest
        done.append(tris[~long.any(1)])
        t, long, e = tris[long.any(1)], long[long.any(1)], e[long.any(1)]
        # turned so that the longest edge is a-b, and cut across it
        first = e.argmax(1)
        i = np.arange(len(t))
        a, b, c = t[i, first], t[i, (first + 1) % 3], t[i, (first + 2) % 3]
        m = (a + b) / 2
        tris = np.concatenate([np.stack([a, m, c], 1), np.stack([m, b, c], 1)])
    return np.concatenate(done)


def is_door(lo, hi):
    return min(abs(lo[0]), abs(hi[0])) > 0.6 and lo[2] > -0.8 and hi[2] < 0.5 and lo[1] < 0.4 and hi[1] > 1.0


def widen(tris):
    """The panels drawn out over the wheels; the doors keep their shape, so the front fender ends in a step at the door."""
    out = []
    for t, lo, hi in pieces(tris):
        if not is_door(lo, hi) and max(abs(lo[0]), abs(hi[0])) > 0.42:
            t = t.copy()
            near = (swell(t[..., 2], t[..., 1]) > 0).any(1) & (np.abs(t[..., 0]).max(1) > 0.4)
            t = np.concatenate([t[~near], fine(t[near], 0.03)])
            x = t[..., 0]
            t[..., 0] = x + np.sign(x) * swell(t[..., 2], t[..., 1]) * ramp(np.abs(x), 0.4, 0.66)
        out.append(t)
    return np.concatenate(out)


def rim(tris):
    """The longest open edge of a surface, as a closed ring of points."""
    pts, ids = np.unique(np.round(tris.reshape(-1, 3), 4), axis=0, return_inverse=True)
    follow = {(a, b) for f in ids.reshape(-1, 3) for a, b in zip(f, np.roll(f, -1))}
    after = {a: b for a, b in follow if (b, a) not in follow}
    best = []
    while after:
        a, ring = next(iter(after)), []
        while a in after:
            ring.append(a)
            a = after.pop(a)
        best = max(best, ring, key=len)
    return pts[best]


def red_glass(bowl):
    """A tail lamp's red glass: it closes the mouth of its red bowl, 3 mm in front of whatever of the bowl stands proud, so
    it ends at the lamp's own opening."""
    ring = rim(bowl)
    mid = ring.mean(0)
    n = np.cross(ring - mid, np.roll(ring, -1, 0) - mid).sum(0)
    n *= -np.sign(n[2]) / np.linalg.norm(n)
    u = np.cross((0, 1, 0), n)
    u /= np.linalg.norm(u)
    axes = np.array([u, np.cross(n, u), n])
    flat = (ring - mid) @ axes.T
    front = Heights((bowl - mid) @ axes.T, 0, 1, 2, flat[:, :2].min(0) - 0.01, flat[:, :2].max(0) + 0.01, 0.002)
    rows = []
    for r in np.linspace(1, 0, 14):
        p = flat * r
        lift = np.maximum(p[:, 2], front(p[:, 0], p[:, 1])) + 0.003 * min(1, (1 - r) * 12) + 0.0006
        rows.append(mid + np.column_stack([p[:, :2], lift]) @ axes)
    out = []
    for a, b in zip(rows, rows[1:]):
        a1, b1 = np.roll(a, -1, 0), np.roll(b, -1, 0)
        out += [np.stack([a, a1, b], 1), np.stack([a1, b1, b], 1)]
    out = np.concatenate(out[:-1])
    flip = (np.cross(out[:, 1] - out[:, 0], out[:, 2] - out[:, 0]) @ n) < 0
    out[flip] = out[flip][:, ::-1]
    return out


def lamp_seal(cover):
    """A dark seal behind the edge of a tail lamp, or the red cage shows through the gap round it."""
    ring = rim(cover)
    mid = ring.mean(0)
    n = np.cross(ring - mid, np.roll(ring, -1, 0) - mid).sum(0)
    n *= -np.sign(n[2]) / np.linalg.norm(n)
    a, b = mid + (ring - mid) * 0.97 - n * 0.006, mid + (ring - mid) * 1.09 - n * 0.016
    a1, b1 = np.roll(a, -1, 0), np.roll(b, -1, 0)
    out = np.concatenate([np.stack([a, a1, b], 1), np.stack([a1, b1, b], 1)])
    flip = (np.cross(out[:, 1] - out[:, 0], out[:, 2] - out[:, 0]) @ n) < 0
    out[flip] = out[flip][:, ::-1]
    return out


def tail_pipe(t):
    """Which triangles of a tail pipe (one tube, its axis nearly along z) face its bore."""
    p = t.reshape(-1, 3)
    z0, z1 = p[:, 2].min(), p[:, 2].max()
    a, b = p[p[:, 2] < z0 + 0.03].mean(0), p[p[:, 2] > z1 - 0.03].mean(0)
    c = t.mean(1)
    r = c - (a + (b - a) * ((c[:, 2:] - a[2]) / (b[2] - a[2])))
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    r /= np.linalg.norm(r, axis=1, keepdims=True) + 1e-12
    return (n * r).sum(1) < -0.3


def bumper_slot(t):
    """The body with the deep end of the vent moulded into each rear bumper corner cut free, and which triangles are it:
    the vent's outer wall and the strip of floor beside it (black)."""
    c = np.abs(t.mean(1) - (0, 0.525, -1.81))
    near = (np.abs(c[:, 0] - 0.7) < 0.06) & (c[:, 1] < 0.12) & (c[:, 2] < 0.06)
    q = t[near]
    for axis, at in ((0, 0.683), (0, -0.683), (1, 0.455), (1, 0.598)):
        q = cut(q, axis, at)
    t = np.concatenate([t[~near], q])
    c = t.mean(1)
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    out = n[:, 0] * np.sign(c[:, 0])
    x = np.abs(c[:, 0])
    box = (x > 0.683) & (x < 0.722) & (c[:, 1] > 0.455) & (c[:, 1] < 0.598) & (np.abs(c[:, 2] + 1.81) < 0.03)
    return t, box & ((x < 0.699) | (out < 0))


def parts():
    """{part material: triangles}"""
    out = {}

    def add(part, t):
        out.setdefault(part, []).append(t)

    for name, mat, t in primitives():
        if name.startswith('Fari_Anteriori_Fendinebbia'):
            continue  # the fog lamps: rally.py puts intakes there
        if mat == 'Car_Paint':
            t, slot = bumper_slot(open_mouth(t))
            add('body', t[~slot])
            add('trim', t[slot])
        elif mat == 'Glass_Windscreen':
            add('glass', t)
        elif name.startswith('Fari_Anteriori_Secondari') and mat in ('Glass', 'Chrome'):
            # the small lamp under each head lamp: the bead of glass in its bowl is the bulb
            add('headbulb' if mat == 'Glass' else 'headchrome', t)
        elif mat == 'Glass':  # the lamp covers: they only add their reflections; the tail lamps' red glass is `red_glass`
            add('tailgloss', t)
            for q, _, hi in pieces(t):
                if hi[2] < 0:
                    add('trim', lamp_seal(q))
        elif mat == 'Glass_Red':  # the round lenses: the lamp itself
            add('tailled', t)
        elif mat == 'Red_Chrome':  # the red bowl round them, lit with the brake; bright metal there reads as a lit lamp
            add('redhousing', t)
            for q, _, _ in pieces(t):
                add('tailred', red_glass(q))
        elif mat == 'Logo500_Back':  # a plate in the middle of the hatch handle: kept, plain black, no lettering
            add('gloss', t)
        elif mat == 'Satin_Metal':
            add('satin', t)
        elif mat == 'Chrome':
            if name.startswith('Specchietti'):
                add('mirror', t)
            elif name.startswith('Cromature.001'):
                # the hatch handle stays, black on the rally car; the ring that framed the badge above it goes with the badge
                for q, lo, hi in pieces(t):
                    if not (hi[0] - lo[0] < 0.15 and lo[1] - LIFT > 0.95):
                        add('gloss', q)
            elif name.startswith('Scarichi'):  # dull steel outside, sooted black inside
                for q, _, _ in pieces(t):
                    bore = tail_pipe(q)
                    add('exhaust', q[~bore])
                    add('rubber', q[bore])
            elif name.startswith('Fari_Posteriori'):  # the lamp's outer frame is black, the bowls inside stay bright
                for q, lo, hi in pieces(t):
                    add('gloss' if hi[0] - lo[0] > 0.15 else 'chrome', q)
            elif name.startswith('Fari_Anteriori_Principali'):
                # the small disc in the middle of each head lamp is its bulb
                for p, lo, hi in pieces(t):
                    add('headbulb' if hi[0] - lo[0] < 0.1 else 'headchrome', p)
            else:
                for q, lo, hi in pieces(t):  # the door handles are black on the rally car
                    door = min(abs(lo[0]), abs(hi[0])) > 0.74 and 0.84 < lo[1] < 0.95
                    add('gloss' if door else 'chrome', q)
        elif mat == 'Seat':
            for p, lo, hi in pieces(t):
                if (lo[2] + hi[2]) / 2 - SHIFT_Z > -0.55:  # the front seats; the rear bench is stripped out
                    add('interior', p)
        elif mat == 'Black_Diffuse':
            add('interior', t)
        elif name.startswith('Seats'):
            for p, lo, hi in pieces(t):
                if hi[1] - lo[1] < 0.01 and hi[2] - lo[2] > 0.2:  # the parcel shelf
                    continue
                steering = lo[0] > 0.15 and hi[0] < 0.52 and hi[2] - SHIFT_Z < 0.47
                add('rubber' if steering else 'interior', p)
        else:
            add('trim', t)
    out = {k: np.concatenate(v) for k, v in out.items()}
    return {k: widen(t) if k in ('body', 'trim') else t for k, t in out.items()}


class Skin:
    """The body's outside: `x(z, y)` half width, `y(x, z)` height of the top, `front(x, y)` / `back(x, y)` the ends."""

    def __init__(self, body, glass):
        self.glass = np.asarray(glass)
        t = np.concatenate([body, glass])
        self.side = Heights(t, 2, 1, 0, (-2.05, 0.15), (1.75, 1.6))
        self.top = Heights(t, 0, 2, 1, (-1.0, -2.05), (1.0, 1.75))
        self.nose = Heights(t[t[..., 2].max(1) > 0.6], 0, 1, 2, (-0.85, 0.2), (0.85, 1.05))
        self.tail = Heights(t[t[..., 2].min(1) < -1.2] * (1, 1, -1), 0, 1, 2, (-0.85, 0.2), (0.85, 1.55))

    def x(self, z, y):
        return self.side(z, y)

    def y(self, x, z):
        return self.top(x, z)

    def front(self, x, y):
        return self.nose(x, y)

    def back(self, x, y):
        return -self.tail(x, y)

    def glass_top(self, x):
        """z of the windscreen's top edge (its rearmost point) where the plane at `x` cuts it."""
        t = self.glass[(self.glass[..., 2].min(1) > -0.2) & (self.glass[..., 1].max(1) > 1.2)]
        a, b = t[:, [0, 1, 2]].reshape(-1, 3), t[:, [1, 2, 0]].reshape(-1, 3)
        cut = (a[:, 0] - x) * (b[:, 0] - x) <= 0
        a, b = a[cut], b[cut]
        d = b[:, 0] - a[:, 0]
        u = np.divide(x - a[:, 0], d, out=np.zeros_like(d), where=d != 0)
        return float((a[:, 2] + u * (b[:, 2] - a[:, 2])).min()) if len(a) else None
