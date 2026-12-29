"""
The rally kit of the Zastava Yugo Rally, laid on the Yugo's own body (shell.py), in its drawing frame (z = 0 at the front
axle): wide riveted arches with ducts and mesh vents, skirts, front apron with intercooler, splitter and canards, rear valance and
diffuser, wing, bonnet vents, glass lamps, roll cage, seats and dash. `build(skin)` -> {part material: [triangles, ...]}.
"""

import os
import sys
from collections import defaultdict

import numpy as np
from scipy.spatial import Delaunay
from shapely import contains_xy
from shapely.geometry import LineString, Polygon

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, '..', 'norma-m20-fc')]
from shell import WHEELBASE  # noqa: E402
from solids import both, box, ellipsoid, lathe, prism, rounded, torus, tube  # noqa: E402

HUB_Y = 0.29  # tyre radius: the wheels stand here at rest
R_ARCH = 0.328  # opening in the flares
AXLE_R = -WHEELBASE
LOW = 0.17  # lower edge of skirts and apron
FENDER_END = -0.385  # the front flare's open rear edge

V = np.array


def table(pts):
    p = V(pts, float)
    p = p[p[:, 0].argsort()]
    return lambda x: np.interp(x, p[:, 0], p[:, 1])


def spline(pts):
    from scipy.interpolate import PchipInterpolator

    p = V(pts, float)
    p = p[p[:, 0].argsort()]
    f = PchipInterpolator(p[:, 0], p[:, 1])
    return lambda x: f(np.clip(x, p[0, 0], p[-1, 0]))


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def facing(tris, ref):
    """Every triangle turned so that it looks along `ref` (a vector, or a function of the centres)."""
    tris = np.asarray(tris, float).copy()
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    tris = tris[np.linalg.norm(n, axis=1) > 1e-10]
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    r = ref(tris.mean(1)) if callable(ref) else np.broadcast_to(V(ref, float), n.shape)
    bad = (n * r).sum(1) < 0
    tris[bad] = tris[bad][:, ::-1]
    return tris


def strip(rows, ref, closed=False):
    """Skin between rows of points [m][n, 3]."""
    r = np.asarray(rows, float)
    if closed:
        r = np.concatenate([r, r[:, :1]], 1)
    a, b, c, d = r[:-1, :-1], r[1:, :-1], r[1:, 1:], r[:-1, 1:]
    return facing(np.concatenate([np.stack([a, b, c], 2), np.stack([a, c, d], 2)]).reshape(-1, 3, 3), ref)


def dense(pts, step, closed=False):
    """A polyline with points at most `step` apart; its corners stay."""
    p = V(pts, float)
    if closed:
        p = np.concatenate([p, p[:1]])
    out = []
    for a, b in zip(p[:-1], p[1:]):
        n = max(1, int(np.ceil(np.linalg.norm(b - a) / step)))
        out += [a + (b - a) * i / n for i in range(n)]
    if not closed:
        out.append(p[-1])
    return V(out)


def smooth(pts, step=0.01):
    """A smooth curve through the points (centripetal enough for our short runs), evenly stepped."""
    from scipy.interpolate import PchipInterpolator

    p = V(pts, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    n = max(2, int(np.ceil(s[-1] / step)) + 1)
    return PchipInterpolator(s, p)(np.linspace(0, s[-1], n))


def arc(c, r, a0, a1, step=0.012):
    n = max(3, int(abs(np.radians(a1 - a0)) * r / step) + 1)
    t = np.radians(np.linspace(a0, a1, n))
    return np.stack([c[0] + r * np.cos(t), c[1] + r * np.sin(t)], 1)


def sheet(outline, place, ref, step=0.014, holes=()):
    """A flat outline (u, v) meshed evenly and set in space by `place([n, 2]) -> [n, 3]`."""
    rings = [dense(outline, step * 0.8, True)] + [dense(h, step * 0.6, True) for h in holes]
    poly = Polygon(rings[0], rings[1:])
    if not poly.is_valid:
        raise ValueError('outline crosses itself')
    lo, hi = rings[0].min(0), rings[0].max(0)
    u, v = np.meshgrid(np.arange(lo[0], hi[0], step), np.arange(lo[1], hi[1], step * 0.866), indexing='ij')
    u = u + (np.arange(u.shape[1]) % 2) * step / 2
    q = np.column_stack([u.ravel(), v.ravel()])
    q = q[contains_xy(poly.buffer(-step * 0.45), q[:, 0], q[:, 1])]
    p = np.concatenate(rings + [q])
    t = Delaunay(p).simplices
    c = p[t].mean(1)
    t = t[contains_xy(poly, c[:, 0], c[:, 1])]
    return facing(place(p)[t], ref)


def inset(ring, d):
    """The outline drawn in by d."""
    p = Polygon(ring).buffer(-d, join_style=2)
    return V(p.exterior.coords)[:-1]


def round_poly(ring, r, seg=6):
    p = Polygon(ring).buffer(-r, join_style=2).buffer(r, quad_segs=seg)
    return V(p.exterior.coords)[:-1]


def round_rect(x0, x1, y0, y1, r, seg=6):
    return round_poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], r, seg)


class Kit:
    def __init__(self, skin):
        self.skin = skin
        self.out = defaultdict(list)

    def add(self, material, tris, two=False):
        self.out[material].append(both(np.asarray(tris, np.float32)) if two else np.asarray(tris, np.float32))

    def rivets(self, pts, normals, r=0.0048, two=True):
        for p, n in zip(pts, normals):
            head = lathe(p, n, [(-0.001, r), (0.0008, r), (0.0022, r * 0.75), (0.003, r * 0.35)], sides=8)
            foot = V(p) - 0.001 * V(n) / np.linalg.norm(n)
            self.add('satin', facing(head, lambda c, m=foot: c - m), two)


# --- mesh vents -----------------------------------------------------------------------------------------------


def vent(k, quad, back, frame=0.013, deep=0.014, r=0.014, pitch=0.0095, two=True, material='body'):
    """
    An opening in the flat-ish patch `quad` (4 corners, going round): a painted frame, its walls going `back` (unit vector) and a
    woven wire mesh that one sees the wheel well through.
    """
    a, b, c, d = V(quad, float)
    w, h = (np.linalg.norm(b - a) + np.linalg.norm(c - d)) / 2, (np.linalg.norm(d - a) + np.linalg.norm(c - b)) / 2

    def place(q, off=0.0):
        s, t = q[:, :1] / w, q[:, 1:] / h
        return (a * (1 - s) + b * s) * (1 - t) + (d * (1 - s) + c * s) * t + V(back) * off

    ring = [(0, 0), (w, 0), (w, h), (0, h)]
    hole = round_poly(inset(ring, frame), min(r, (min(w, h) - 2 * frame) * 0.3))
    opening(k, ring, hole, place, -V(back, float), deep, pitch, two, material)


def flat_vent(k, ring, z, frame=0.009, r=0.01, deep=0.014, pitch=0.0095):
    """The same in the plane z = const, seen from behind, with any outline (x, y)."""
    hole = max(getattr(Polygon(ring).buffer(-frame - r), 'geoms', [Polygon(ring).buffer(-frame - r)]), key=lambda p: p.area).buffer(r)
    opening(k, ring, V(hole.exterior.coords)[:-1], lambda q, off=0.0: np.column_stack([q, np.full(len(q), z + off)]), V([0, 0, -1.0]), deep, pitch, True, 'body')


def opening(k, ring, hole, place, out, deep, pitch, two, material):
    k.add(material, sheet(ring, place, out, 0.02, [hole]), two)
    h3 = dense(hole, 0.01, True)
    mid = place(h3).mean(0)
    k.add(material, strip([place(h3), place(h3, 0.002), place(h3, deep)], lambda q: mid - q, True), two)
    k.add('trim', strip([place(h3, deep), place(h3, deep + 0.03)], lambda q: mid - q, True), two)
    poly = Polygon(hole)
    lo, hi = V(hole).min(0), V(hole).max(0)
    for axis in (0, 1):
        for at in np.arange(lo[axis] + pitch / 2, hi[axis], pitch):
            line = LineString([(at, -1), (at, 9)] if axis == 0 else [(-1, at), (9, at)]).intersection(poly)
            for seg in getattr(line, 'geoms', [line]):
                if seg.is_empty or seg.length < 0.004:
                    continue
                p = place(V(seg.coords), deep - 0.002 + 0.0012 * axis)
                k.add('trim', tube(p, 0.0008, ref=out + V([0.01, 0.02, 0.03]), sides=4), two)


# --- arches ---------------------------------------------------------------------------------------------------

EDGE_F = smooth([(0.535, 0.632), (0.46, 0.664), (0.28, 0.708), (0.04, 0.738), (-0.18, 0.736), (FENDER_END, 0.72)])
OUT_F = spline([(0.56, 0.68), (0.535, 0.69), (0.48, 0.722), (0.42, 0.757), (0.33, 0.8), (0.22, 0.828), (0.1, 0.84), (-0.3, 0.84), (FENDER_END, 0.838)])
FLARE_FRONT = 0.535
JOIN_Y = 0.375  # where the front flare stands on the apron

TIP = (-1.5, 0.683)
EDGE_R = smooth([TIP, (-1.62, 0.737), (-1.73, 0.763), (-1.97, 0.783), (-2.26, 0.778), (-2.5, 0.752), (-2.6, 0.735)])
TAIL_Z = -2.6
DUCT = {'top': 0.683, 'mid': 0.5, 'low': 0.315}
LEAN = 0.435  # the duct leans back with height


def lean(z, y):
    return z + LEAN * (y - DUCT['top'])


def unlean(q, y):
    return q - LEAN * (y - DUCT['top'])


Q_A, Q_B = -1.6, -1.745  # where the duct starts on the door panel, and its open mouth
_front_r = spline([(-1.5, 0.768), (-1.6, 0.8), (-1.7, 0.826), (-1.8, 0.841), (-1.95, 0.845)])
_back_r = spline([(-2.3, 0.845), (-2.45, 0.838), (TAIL_Z, 0.812)])


def flare_x(k, z, y, rear):
    """Outer surface of a flare: up from the body at its riveted edge over a shoulder, then upright."""
    z, y = np.asarray(z, float), np.asarray(y, float)
    e = EDGE_R if rear else EDGE_F
    e = e[e[:, 0].argsort()]
    ye = np.interp(z, e[:, 0], e[:, 1])
    full = np.minimum(_front_r(lean(z, y)), _back_r(z)) if rear else OUT_F(z)
    full = full - 0.012 * np.clip((0.4 - y) / 0.2, 0, 1) ** 2
    root = k.skin.x(z, ye - 0.004) + 0.0035
    d = np.maximum(ye - y, 0)
    x = np.maximum(smin(full, root + 1.55 * d, 0.05), np.minimum(root, full))
    if rear:
        return x
    # its front end grows out of the corner beside the lamp
    t = np.clip((FLARE_FRONT - z) / 0.17, 0, 1)
    t = np.maximum(t * t * (3 - 2 * t), np.clip((0.47 - y) / 0.07, 0, 1))  # behind the bumper it stands on the apron
    return (k.skin.x(z, np.maximum(y, 0.5)) + 0.0015) * (1 - t) + x * t


def flare_outline(rear):
    hub = (AXLE_R if rear else 0.0, HUB_Y)
    if not rear:
        a_back = 180 + np.degrees(np.arcsin((HUB_Y - LOW) / R_ARCH))
        a_front = np.degrees(np.arcsin((JOIN_Y - HUB_Y) / R_ARCH))
        opening = arc(hub, R_ARCH, a_back, a_front)
        return np.concatenate([EDGE_F, [(FENDER_END, LOW)], opening, [(0.535, JOIN_Y)]]), opening
    a_front = np.degrees(np.arcsin((DUCT['low'] - HUB_Y) / R_ARCH))
    a_back = 180 - np.degrees(np.arcsin((0.345 - HUB_Y) / R_ARCH))
    opening = arc(hub, R_ARCH, a_back, a_front)
    front = [(unlean(Q_B, y), y) for y in np.linspace(DUCT['low'], DUCT['top'], 12)]
    return np.concatenate([EDGE_R, [(TAIL_Z, 0.345)], opening, front]), opening


def flare(k, rear):
    ring, opening = flare_outline(rear)

    def place(q):
        return np.column_stack([flare_x(k, q[:, 0], q[:, 1], rear), q[:, 1], q[:, 0]])

    skin = sheet(ring, place, (1, 0.2, 0), 0.0125)
    k.add('body', skin, True)
    # its dark inside, and the wall between it and the cabin: the wheel shows through the mesh
    k.add('interior', skin[:, ::-1] - (0.005, 0, 0), True)
    wall = Polygon(ring).buffer(0.02).difference(Polygon(np.column_stack(well_line(AXLE_R if rear else 0.0, -40, 220, -0.003))))
    if not rear:
        wall = wall.intersection(Polygon([(-9, 0), (0.45, 0), (0.45, 9), (-9, 9)]))  # behind the lamp
    for part in getattr(wall, 'geoms', [wall]):
        w = sheet(V(part.exterior.coords)[:-1], lambda q: np.column_stack([np.full(len(q), 0.6), q[:, 1], q[:, 0]]), (1, 0, 0), 0.05)
        k.add('interior', np.concatenate([w, w[:, ::-1] - (0.004, 0, 0)]), True)
    for z, low in ((None, LOW), (TAIL_Z - 0.006, 0.37)) if rear else ((FENDER_END - 0.006, LOW),):
        y = np.linspace(low, 0.76, 16)
        z = np.full(16, z) if z else unlean(Q_B, y) + 0.006
        a = np.column_stack([k.skin.x(z, y) - 0.004, y, z])
        w = strip([a, np.column_stack([np.full(16, 0.6), y, z])], (0, 0, 1))
        k.add('interior', np.concatenate([w, w[:, ::-1] + (0, 0, -0.004)]), True)
    # the riveted edge on the body
    e = EDGE_R if rear else EDGE_F
    top = place(e)
    foot = top - (0.006, 0, 0)
    foot[:, 1] += 0.0012
    k.add('body', strip([top, foot], (0.2, 1, 0)), True)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(e, axis=0), axis=1))])
    at = np.linspace(0.05, s[-1] - 0.03, 8 if not rear else 10)
    q = np.column_stack([np.interp(at, s, e[:, 0]), np.interp(at, s, e[:, 1]) - 0.011])
    p, eps = place(q), 0.003
    dz = (place(q + (eps, 0)) - place(q - (eps, 0))) / (2 * eps)
    dy = (place(q + (0, eps)) - place(q - (0, eps))) / (2 * eps)
    n = np.cross(dy, dz)
    n *= np.sign(n[:, :1])
    k.rivets(p, n)
    # the opening's rolled lip, then the dark well
    hub = V((AXLE_R if rear else 0.0, HUB_Y))
    lip = place(opening)
    away = (opening - hub) / R_ARCH

    def ring_at(dr, dx):
        q = lip.copy()
        q[:, 2] += away[:, 0] * dr
        q[:, 1] += away[:, 1] * dr
        q[:, 0] += dx
        return q

    def to_hub(c):
        return np.column_stack([np.zeros(len(c)) + 0.4 * (c[:, 0] > 0.78), hub[1] - c[:, 1], hub[0] - c[:, 2]])

    k.add('body', strip([ring_at(0, 0), ring_at(-0.0012, -0.0012), ring_at(-0.002, -0.004), ring_at(-0.002, -0.01)], to_hub), True)
    k.add('trim', strip([ring_at(-0.002, -0.01), ring_at(0.012, -0.012)], to_hub), True)
    well(k, hub, rear)


def well_line(z, a, b, out=0.0):
    """(z, y) of the wheel well's arch from angle a to b."""
    t = np.radians(np.linspace(a, b, max(4, int((b - a) / 5.6))))
    r = R_ARCH + 0.012 + out + 0.085 * np.clip(np.sin(t), 0, 1) ** 2
    return z + r * np.cos(t), HUB_Y + r * np.sin(t)


def well(k, hub, rear):
    """The black wheel well: room above the tyre for its travel. Beside the mesh vents only its inner half is there."""

    def ref(c):
        return np.column_stack([np.zeros(len(c)), hub[1] - c[:, 1], hub[0] - c[:, 2]])

    def rows(z, y, xs):
        shoulder = flare_x(k, z, y, rear) - 0.014
        return [np.column_stack([np.minimum(x, shoulder), y, z]) for x in xs]

    low, high = 6, 62  # the vents' height, as angles
    outer = [(-22, low), (high, 180 - high), (180 - low, 202)] if rear else [(-22, 180 - high), (180 - low, 202)]
    for a, b in outer:
        k.add('trim', strip(rows(*well_line(hub[0], a, b), (0.815, 0.7, 0.6)), ref), True)
    z, y = well_line(hub[0], -22, 202)
    k.add('trim', strip(rows(z, y, (0.6, 0.47)), ref), True)
    disc = np.column_stack([np.full(len(z), 0.47), y, z])
    mid = np.broadcast_to(V([0.47, hub[1], hub[0]]), disc[:-1].shape)
    k.add('trim', facing(np.stack([disc[:-1], disc[1:], mid], 1), (1, 0, 0)), True)


def body_line(k, z, y, out=-0.012):
    return V([float(k.skin.x(z, y)) + out, y, z])


def front_outlet(k):
    """The front flare is open behind the wheel: a mesh in its rear edge, and the closed foot of it."""
    z = FENDER_END
    ys = [0.33, 0.52, 0.665]

    def outer(y):
        return V([float(flare_x(k, z, y, False)), y, z])

    for y0, y1 in zip(ys[:-1], ys[1:]):
        vent(k, [body_line(k, z, y0), outer(y0), outer(y1), body_line(k, z, y1)], (0, 0, 1), frame=0.01, r=0.01)
    for lo, hi in ((LOW, ys[0]), (ys[-1], 0.72)):
        y = np.linspace(lo, hi, 6)
        k.add('body', strip([[body_line(k, z, v) for v in y], [outer(v) for v in y]], (0, 0, -1)), True)
    # its front edge turns in behind the lamp
    y = np.linspace(JOIN_Y, 0.632, 14)
    a = np.column_stack([flare_x(k, np.full(14, 0.535), y, False), y, np.full(14, 0.535)])
    k.add('body', strip([a, a + (-0.002, 0, 0.0012), np.column_stack([np.full(14, 0.642), y, np.interp(y, [0.5, 0.67], [0.506, 0.556])])], (0.05, 0, 1)), True)
    # bottom edge ahead of it
    zz = np.linspace(z, -np.sqrt(R_ARCH**2 - (HUB_Y - LOW) ** 2), 6)
    a = np.column_stack([flare_x(k, zz, LOW, False), np.full(6, LOW), zz])
    k.add('body', strip([a, a - (0.1, 0, 0)], (0, -1, 0)), True)


def rear_duct(k):
    """The two mouths ahead of the rear wheel: roof, blade between them, mesh at the back."""
    mouth = lambda y: V([float(flare_x(k, unlean(Q_B, y), y, True)), y, unlean(Q_B, y)])  # noqa: E731
    top, mid, low = DUCT['top'], DUCT['mid'], DUCT['low']
    # roof: from the flare's lower edge, tip to mouth, in to the body
    z = np.linspace(TIP[0], unlean(Q_B, top), 24)
    edge = np.column_stack([flare_x(k, z, np.full(24, top), True), np.full(24, top), z])
    root = np.column_stack([k.skin.x(z, top) - 0.005, np.full(24, top - 0.004), z])
    k.add('body', strip([edge, edge - (0.0015, 0.0025, 0), root - (0, 0.001, 0)], (0, -1, 0)), True)
    # blade
    qa = unlean(Q_A, mid) + 0.03
    zb = unlean(Q_B, mid)
    z = np.linspace(qa, zb - 0.012, 14)
    t = np.linspace(0, 1, 14)
    out = k.skin.x(z, mid) + 0.002 + (mouth(mid)[0] + 0.001 - k.skin.x(zb, mid)) * t**0.85
    inn = k.skin.x(z, mid) - 0.004
    plan = np.concatenate([np.column_stack([out, z]), np.column_stack([inn, z])[::-1]])
    lo, hi = prism(plan, mid - 0.0065, mid + 0.0065, 'y'), prism(inset(plan, 0.003), mid - 0.009, mid + 0.009, 'y')
    k.add('body', np.concatenate([lo, hi]), True)
    for y0, y1 in ((low - 0.004, mid - 0.004), (mid + 0.004, top)):
        q = [body_line(k, unlean(Q_B, y0), y0), mouth(y0), mouth(y1), body_line(k, unlean(Q_B, y1), y1)]
        vent(k, q, (0, -0.3, -0.954), frame=0.011, r=0.012, deep=0.02)


def tail_vents(k):
    """The rear flares stay open at the back, on both sides of a bar."""
    z = TAIL_Z

    def outer(y):
        return V([float(flare_x(k, z, y, True)), y, z])

    # each opening follows the body on one side and the flare on the other; the upper one runs up to where they meet
    for y0, y1 in ((0.345, 0.5), (0.5, 0.735)):
        y = np.linspace(y0, y1, 24)
        flat_vent(k, np.concatenate([[body_line(k, z, v)[:2] for v in y], [outer(v)[:2] for v in y[::-1]]]), z)
    zz = np.linspace(z, AXLE_R - R_ARCH - 0.02, 8)
    a = np.column_stack([flare_x(k, zz, 0.345, True), np.full(8, 0.345), zz])
    k.add('body', strip([a, a - (0.12, 0, 0)], (0, -1, 0)), True)


# --- skirts ---------------------------------------------------------------------------------------------------


def skirts(k):
    end = AXLE_R + np.sqrt(R_ARCH**2 - (HUB_Y - LOW) ** 2)
    z = np.unique(np.concatenate([np.linspace(FENDER_END, -1.3, 24), np.linspace(-1.3, end, 40)]))
    out = 0.8
    rows = []
    for v in z:
        t = np.clip((v + 1.38) / (-1.5 + 1.38), 0, 1)
        top = 0.292 + (DUCT['low'] - 0.292) * t
        body = float(k.skin.x(v, top)) - 0.006

        def full(y):
            w = np.clip((lean(v, y) + 1.535) / (-1.745 + 1.535), 0, 1)
            return out + (0.838 - out) * w * w * (3 - 2 * w)

        x = full(top)
        sec = [(body, top + 0.004), (x - 0.007, top), (x - 0.002, top - 0.002), (x, top - 0.007)]
        sec += [(full(y), y) for y in np.linspace(top - 0.02, LOW + 0.012, 5)]
        sec += [(full(LOW) - 0.001, LOW + 0.004), (full(LOW) - 0.005, LOW), (0.6, LOW)]
        rows.append([(p[0], p[1], v) for p in sec])
    rows = V(rows)

    def ref(c):
        return np.column_stack([c[:, 0] - 0.7, (c[:, 1] - 0.245) * 1.5, np.zeros(len(c))])

    k.add('body', strip(rows, ref), True)
    for i, w in ((0, -1), (-1, 1)):
        c = np.broadcast_to(V([0.7, 0.24, rows[i][0][2]]), rows[i][:-1].shape)
        k.add('body', facing(np.stack([rows[i][:-1], rows[i][1:], c], 1), (0, 0, w)), True)
    # panel joint and bolts
    zs = [-0.42, -0.5, -0.9, -1.3, -1.66, -1.79]
    p = [(0.8 if v > -1.5 else 0.838, 0.192, v) for v in zs] + [(0.838, 0.29, -1.79)]
    k.rivets(p, [(1, 0, 0)] * len(p), r=0.005)


# --- nose -----------------------------------------------------------------------------------------------------

APRON_TOP_Y = 0.336
APRON_LOW = [(0, 0.7), (0.2, 0.697), (0.4, 0.682), (0.56, 0.645), (0.68, 0.578), (0.765, 0.488), (0.812, 0.41), (0.828, 0.318)]
APRON_UP = [(0, 0.622), (0.2, 0.62), (0.4, 0.607), (0.545, 0.575), (0.645, 0.515), (0.713, 0.458), (0.768, 0.4), (0.8055, 0.318)]


def apron_place(q):
    """(u = 0..1 across from the centre, y) on the front apron's left half, and its mirror for u < 0."""
    s = np.linspace(0, 1, len(APRON_LOW))
    from scipy.interpolate import PchipInterpolator

    lo, up = PchipInterpolator(s, V(APRON_LOW)), PchipInterpolator(s, V(APRON_UP))
    u, y = np.abs(q[:, 0]), q[:, 1]
    top = apron_top(u)
    t = np.clip((top - y) / (top - LOW), 0, 1)[:, None]
    w = 0.3 * t + 0.7 * t**2.4
    p = up(u) * (1 - w) + lo(u) * w
    return np.column_stack([p[:, 0] * np.sign(q[:, 0] + 1e-12), y, p[:, 1]])


def apron_top(u):
    return APRON_TOP_Y + (JOIN_Y - APRON_TOP_Y) * np.clip((np.abs(u) - 0.52) / 0.2, 0, 1)


def u_of(x):
    """The `u` of a point of the apron at |x|."""
    u = np.linspace(0, 1, 400)
    p = apron_place(np.column_stack([u, np.full(400, 0.26)]))
    return np.sign(x) * np.interp(abs(x), p[:, 0], u)


COOLER = (0.3, 0.212, 0.308)  # half width, bottom, top
BRAKE_DUCT = (0.425, 0.512, 0.215, 0.275)


def apron(k):
    K = 1.18  # metres per u, so that the mesh is even

    def place(q):
        return apron_place(q / (K, 1))

    u = np.linspace(-1, 1, 160)
    ring = np.concatenate([np.column_stack([u * K, apron_top(u)]), np.column_stack([u[::-1] * K, np.full(160, LOW)])])
    cx, c0, c1 = COOLER
    cooler = round_rect(-u_of(cx) * K, u_of(cx) * K, c0, c1, 0.014)
    ducts = [round_rect(min(a, b) * K, max(a, b) * K, *BRAKE_DUCT[2:], 0.012) for a, b in ((u_of(BRAKE_DUCT[0]), u_of(BRAKE_DUCT[1])), (-u_of(BRAKE_DUCT[0]), -u_of(BRAKE_DUCT[1])))]

    def ref(c):
        return np.column_stack([c[:, 0], np.zeros(len(c)), np.full(len(c), 0.45)])

    k.add('body', sheet(ring, place, ref, 0.0125, [cooler, *ducts]))
    for hole, deep in ((cooler, 0.05), (ducts[0], 0.09), (ducts[1], 0.09)):
        h = place(dense(hole, 0.01, True))
        mid = h.mean(0)
        k.add('body', strip([h, h - (0, 0, 0.003), h - (0, 0, 0.016)], lambda c, m=mid: (m - c) * (1, 1, 0), True))
        k.add('trim', strip([h - (0, 0, 0.016), h - (0, 0, deep)], lambda c, m=mid: (m - c) * (1, 1, 0), True))
        if deep > 0.06:
            b = h - (0, 0, deep)
            m = np.broadcast_to(b.mean(0), b.shape)
            k.add('trim', facing(np.stack([b, np.roll(b, -1, 0), m], 1), (0, 0, 1)))
    # intercooler: rows of tubes with fins between them, a cast tank at each end
    zf = 0.612
    n = 7
    rows = np.linspace(c0 - 0.006, c1 + 0.006, n + 1)
    for y in rows:
        k.add('satin', box((-0.268, y - 0.0022, zf - 0.03), (0.268, y + 0.0022, zf)))
    k.add('steel', np.concatenate([box((x - 0.0006, c0 - 0.006, zf - 0.025), (x + 0.0006, c1 + 0.006, zf - 0.004)) for x in np.arange(-0.266, 0.267, 0.0065)]))
    k.add('trim', box((-0.31, c0 - 0.02, zf - 0.034), (0.31, c1 + 0.02, zf - 0.028)))
    k.add('satin', prism([(0.268, c0 - 0.012), (0.312, c0 - 0.012), (0.312, c1 + 0.012), (0.268, c1 + 0.012)], zf - 0.03, zf + 0.006, 'z'), True)
    # the joint between the apron's middle and its corners
    v = np.linspace(LOW + 0.002, 0.33, 24)
    for x in (0.345, -0.345):
        p = place(np.column_stack([np.full(24, u_of(x) * K), v]))
        k.add('trim', tube(p + (0, 0, -0.0006), 0.0014, 0.0012, ref=(1, 0, 0), sides=6))
    for x in (0.365, 0.62, 0.72):
        for y in (0.19, 0.318):
            p = place(np.array([[u_of(x) * K, y]]))
            k.rivets(p, [(p[0][0] * 0.9, 0.05, 0.6)])


def radiator(k):
    """Behind the grille: the radiator's black core between its tanks, and the black wall behind the lamps."""
    k.add('interior', box((-0.43, 0.3, 0.44), (0.43, 0.72, 0.452)))
    k.add('trim', box((0.42, 0.47, 0.452), (0.665, 0.68, 0.46)), True)
    k.add('satin', np.concatenate([box((-0.4, y - 0.001, 0.452), (0.4, y + 0.001, 0.456)) for y in np.arange(0.34, 0.7, 0.012)]))


def splitter(k):
    low = smooth(APRON_LOW, 0.02)
    d = np.gradient(low, axis=0)
    n = np.column_stack([d[:, 1], -d[:, 0]])
    n /= -np.linalg.norm(n, axis=1, keepdims=True)
    t = np.linspace(0, 1, len(low))
    reach = 0.072 - 0.06 * np.clip((t - 0.45) / 0.55, 0, 1)
    lip = low + n * reach[:, None]
    lip[0, 0] = 0
    half = np.concatenate([lip, [(0.838, 0.318)], [(0.5, 0.318)], [(0.5, 0.42)], [(0, 0.42)]])
    ring = np.concatenate([half, (half * (-1, 1))[::-1][1:-1]])
    y1, y0 = LOW + 0.002, LOW - 0.009
    k.add('carbonmatte', prism(ring, y0, y1, 'y'))
    # upturned rear corners: fences beside the wheels
    fence = [(0.6, y0), (0.6, y1 + 0.002), (0.5, 0.2), (0.4, 0.245), (0.322, 0.262), (0.322, y0)]

    def beside(dx):
        return lambda q: np.column_stack([np.interp(q[:, 0], lip[::-1, 1], lip[::-1, 0]) + dx, q[:, 1], q[:, 0]])

    k.add('carbonmatte', np.concatenate([sheet(fence, beside(0.001), (1, 0, 0), 0.02), sheet(fence, beside(-0.004), (-1, 0, 0), 0.02)]), True)
    rim = dense(fence, 0.02, True)
    k.add('carbonmatte', strip([beside(0.001)(rim), beside(-0.004)(rim)], (0, 1, 0), True), True)
    k.rivets([(float(np.interp(z, lip[::-1, 1], lip[::-1, 0])) + 0.001, 0.182, z) for z in (0.36, 0.45, 0.54)], [(1, 0, 0.2)] * 3)
    # stays
    a, b = V([0.315, y1, 0.742]), V([0.3, 0.325, 0.636])
    k.add('steel', tube([a, b], 0.0028, ref=(1, 0, 0), sides=8), True)
    for p, q in ((a, b), (b, a)):
        d = (q - p) / np.linalg.norm(q - p)
        k.add('satin', tube([p - d * 0.004, p + d * 0.022], 0.0052, ref=(1, 0, 0), sides=8), True)


def canards(k):
    """Two carbon dive planes a side, wrapped round the corner and climbing to the rear."""
    for y_front, y_back, z_front, wide in ((0.302, 0.385, 0.53, 0.05), (0.222, 0.305, 0.56, 0.058)):
        z = np.linspace(z_front, 0.332, 22)
        t = np.linspace(0, 1, 22)
        y = y_front + (y_back - y_front) * t**1.5
        s = np.linspace(0, 1, 500)
        base = []
        for zz, yy in zip(z, y):
            p = apron_place(np.column_stack([s, np.full(500, min(yy, JOIN_Y))]))
            base.append(p[np.abs(p[:, 2] - zz)[150:].argmin() + 150][0])
        base = V(base)
        out = wide * np.minimum(1, (t / 0.3)) ** 0.7
        d = np.gradient(np.column_stack([base, z]), axis=0)
        n = np.column_stack([-d[:, 1], d[:, 0]])
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        n *= np.sign(n[:, :1])
        rows = []
        for f, up in ((-0.15, 0), (0.0, 0), (0.5, 0.0015), (0.85, 0.005), (1.0, 0.012)):
            rows.append(np.column_stack([base + n[:, 0] * out * f - 0.004 * (f < 0), y + up * t, z + n[:, 1] * out * f]))
        rows = V(rows)
        h = V([0, 0.0042, 0])
        k.add('carbonmatte', np.concatenate([strip(rows + h, (0, 1, 0)), strip(rows, (0, -1, 0)), strip([rows[-1], rows[-1] + h], (1, 0, 0.5)), strip([rows[:, -1], rows[:, -1] + h], (0, 0, -1)), strip([rows[:, 0], rows[:, 0] + h], (0, 0, 1))]), True)


# --- lamps ----------------------------------------------------------------------------------------------------

LAMP = (0.4455, 0.6225, 0.5005, 0.6265, 0.541)  # x0, x1, y0, y1, face z
LENS_X = 0.0395  # the projector lenses beside the lamp's middle


def headlamps(k):
    x0, x1, y0, y1, zf = LAMP
    c = V([(x0 + x1) / 2, (y0 + y1) / 2])
    ring = dense(round_rect(x0, x1, y0, y1, 0.024, 8), 0.008, True)

    def at(f, z):
        """The outline drawn toward a circle as it shrinks."""
        q = ring - c
        r = np.linalg.norm(q, axis=1, keepdims=True)
        circle = q / r * 0.0605
        w = np.clip((1 - f) * 1.5, 0, 1)
        q = (q * (1 - w) + circle * w) * f
        return np.column_stack([q + c, np.full(len(q), z)])

    # rubber seal
    k.add('trim', strip([at(1.045, zf - 0.012), at(1.045, zf + 0.003), at(1.035, zf + 0.0048)], lambda q: np.column_stack([q[:, :2] - c, np.full(len(q), 0.02)]), True), True)
    k.add('trim', strip([at(1.035, zf + 0.0048), at(1.012, zf + 0.0048), at(0.995, zf + 0.002), at(0.995, zf - 0.006)], lambda q: np.column_stack([c - q[:, :2], np.full(len(q), 0.02)]), True), True)
    # LED unit: a black housing, a light guide round its edge and two projector lenses
    half = V([(x1 - x0) / 2, (y1 - y0) / 2])

    def edge(d, z):
        """The outline drawn in by d."""
        q = V(round_rect(-half[0] + d, half[0] - d, -half[1] + d, half[1] - d, max(0.024 - d, 0.008), 8)) + c
        return np.column_stack([q, np.full(len(q), z)])

    def inward(q):
        return np.column_stack([c - q[:, :2], np.full(len(q), 0.02)])

    floor = zf - 0.026
    k.add('gloss', strip([edge(0.0006, zf - 0.003), edge(0.0035, zf - 0.012), edge(0.004, zf - 0.016)], inward, True), True)
    k.add('headled', strip([edge(0.004, zf - 0.016), edge(0.005, zf - 0.0125), edge(0.0085, zf - 0.0125), edge(0.0095, zf - 0.016)], (0, 0, 1), True), True)
    k.add('gloss', strip([edge(0.0095, zf - 0.016), edge(0.0105, floor)], inward, True), True)
    eyes = [V([c[0] + d, c[1]]) for d in (LENS_X, -LENS_X)]
    k.add('gloss', sheet(edge(0.0105, 0)[:, :2], lambda q: np.column_stack([q, np.full(len(q), floor)]), (0, 0, 1), 0.012, [arc(e, 0.0345, 0, 360, 0.004)[:-1] for e in eyes]), True)
    for e in eyes:
        def turn(rows, ref, mat, e=e):
            a = np.linspace(0, 2 * np.pi, 40, endpoint=False)
            k.add(mat, strip([np.column_stack([e[0] + r * np.cos(a), e[1] + r * np.sin(a), np.full(40, z)]) for r, z in rows], ref, True), True)

        # shroud, its bright ring, the glass
        turn([(0.0345, floor), (0.0345, zf - 0.013), (0.033, zf - 0.0115)], lambda q, e=e: np.column_stack([q[:, :2] - e, np.full(len(q), 0.01)]), 'gloss')
        turn([(0.033, zf - 0.0115), (0.0318, zf - 0.0115), (0.0296, zf - 0.019)], (0, 0, 1), 'headchrome')
        away = lambda q, e=e: np.column_stack([q[:, :2] - e, np.full(len(q), 0.03)])  # noqa: E731
        turn([(0.0296, zf - 0.019), (0.0225, zf - 0.0235), (0.014, zf - 0.0245)], (0, 0, 1), 'gloss')
        t = np.linspace(0, 1, 7)[:-1] * np.pi / 2
        turn([(0.0145 * np.cos(v), zf - 0.0245 + 0.005 * np.sin(v)) for v in t] + [(0.00004, zf - 0.0195)], away, 'headbulb')
        t = np.linspace(0, 1, 9)[:-1] * np.pi / 2
        turn([(0.0296 * np.cos(v), zf - 0.019 + 0.013 * np.sin(v)) for v in t] + [(0.00004, zf - 0.006)], away, 'lensclear')
    # cooling fins between the lenses and the light guide
    for y in np.linspace(-0.044, 0.044, 9):
        w = 0.007 if abs(y) < 0.03 else 0.0135
        k.add('satin' if abs(y) > 0.04 else 'gloss', box((c[0] - w, c[1] + y - 0.0011, floor), (c[0] + w, c[1] + y + 0.0011, floor + 0.007)), True)
    # clear cover, slightly domed
    xs = np.linspace(x0 + 3e-4, x1 - 3e-4, 19)
    poly, rows = Polygon(ring), []
    for x in xs:
        a, b = sorted(v[1] for v in LineString([(x, 0), (x, 2)]).intersection(poly).coords)
        y = np.linspace(a, b, 11)
        u, v = (x - c[0]) / half[0], (y - c[1]) / half[1]
        rows.append(np.column_stack([np.full(11, x), y, zf + 0.0015 + 0.006 * (1 - np.maximum(np.abs(u) ** 4, np.abs(v) ** 4))]))
    k.add('lensclear', strip(rows, (0, 0, 1)), True)


# --- bonnet and roof ----------------------------------------------------------------------------------------------


def bonnet_vents(k):
    """A slanted louvred outlet on each side of the bonnet."""
    corners = [(0.385, 0.33), (0.385, 0.095), (0.515, 0.06), (0.515, 0.295)]
    ring = round_poly(corners, 0.016)
    hole = round_poly(inset(corners, 0.014), 0.009)

    def on(h):
        return lambda q: np.column_stack([q[:, 0], k.skin.y(q[:, 0], q[:, 1]) + h, q[:, 1]])

    top = on(0.0065)
    k.add('trim', sheet(ring, top, (0, 1, 0), 0.02, [hole]), True)
    r, h = dense(ring, 0.012, True), dense(hole, 0.012, True)
    mid = top(r).mean(0)
    k.add('trim', strip([on(0.0065)(r), on(0.004)(r * 1.0), on(-0.003)(r)], lambda c: (c - mid) * (1, 0.1, 1), True), True)
    k.add('trim', strip([top(h), on(-0.012)(h)], lambda c: mid - c, True), True)
    k.add('trim', sheet(hole, on(0.0032), (0, 1, 0), 0.02), True)
    # louvres: each blade rises to the rear and shades the slot behind it
    a, b = V(corners[1]), V(corners[2])
    x = np.linspace(0.397, 0.503, 7)
    slope = (b[1] - a[1]) / (b[0] - a[0])
    for z0 in np.linspace(0.128, 0.31, 7):
        z = z0 + slope * (x - 0.385)
        rows = []
        for dz, dy in ((0.012, 0.002), (0.004, 0.0062), (-0.008, 0.0115), (-0.0105, 0.0115)):
            rows.append(np.column_stack([x, k.skin.y(x, z) + dy, z + dz]))
        rows = V(rows)
        k.add('gloss', np.concatenate([strip(rows, (0, 1, 0.3)), strip(rows - (0, 0.0014, 0), (0, -1, 0)), strip([rows[-1], rows[-1] - (0, 0.0014, 0)], (0, 0, -1))]), True)


def heater_grille(k):
    """The slotted grille of the heater intake, off centre on the bonnet as on the road car."""
    ring = round_poly([(-0.372, -0.139), (-0.179, -0.139), (-0.179, -0.019), (-0.372, -0.019)], 0.008)
    slots = [round_rect(x - 0.0042, x + 0.0042, -0.127, -0.031, 0.004, 3) for x in np.linspace(-0.358, -0.193, 12)]

    def on(h):
        return lambda q: np.column_stack([q[:, 0], k.skin.y(q[:, 0], q[:, 1]) + h, q[:, 1]])

    k.add('trim', sheet(ring, on(0.0042), (0, 1, 0), 0.02, slots))
    r = dense(ring, 0.012, True)
    mid = on(0)(r).mean(0)
    k.add('trim', strip([on(0.0042)(r), on(-0.002)(r)], lambda c: (c - mid) * (1, 0.1, 1), True))
    k.add('gloss', sheet(inset(ring, 0.006), on(0.0008), (0, 1, 0), 0.03))
    for q in slots:
        h = dense(q, 0.01, True)
        m = on(0)(h).mean(0)
        k.add('trim', strip([on(0.0042)(h), on(0.0008)(h)], lambda c, m=m: m - c, True))


def bonnet_seam(k):
    """The source's bonnet is two mirrored halves with a badge pad between them: skin under the joint, so no dark line shows."""
    z = np.linspace(-0.4, 0.6, 110)
    rows = [np.column_stack([np.full(110, x), k.skin.y(np.full(110, x), z) - 0.0014, z]) for x in np.linspace(-0.05, 0.05, 11)]
    k.add('body', strip(rows, (0, 1, 0.3)))


def bonnet_pins(k):
    for x, z in ((0.44, 0.475),):
        y = float(k.skin.y(x, z))
        n = V([0.05, 1, 0.2])
        k.add('satin', lathe((x, y - 0.001, z), n, [(0, 0.019), (0.0015, 0.019), (0.0022, 0.0165), (0.0022, 0.007), (0.012, 0.006), (0.0145, 0.0035)], sides=20), True)
        loop = V([(x + 0.03 * np.cos(t), y + 0.0085, z + 0.0075 * np.sin(t)) for t in np.linspace(0.3, 2 * np.pi - 0.3, 20)])
        k.add('steel', tube(loop, 0.0013, ref=(0, 1, 0), sides=6), True)


def fender_louvres(k):
    """Six pressed slots in the shoulder of each front flare."""
    for z in np.linspace(0.155, -0.125, 6):
        ye = float(np.interp(z, EDGE_F[::-1, 0], EDGE_F[::-1, 1]))
        y = np.linspace(ye - 0.018, ye - 0.062, 9)
        x = flare_x(k, z - 0.01 * (ye - y) / 0.06, y, False)
        p = np.column_stack([x, y, z - 0.012 * (ye - y) / 0.06])
        t = np.gradient(p, axis=0)
        n = np.cross(t, (0, 0, 1.0))
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        n *= np.sign(n[:, :1])
        f = np.sin(np.linspace(0.12, np.pi - 0.12, 9)) ** 0.45
        rows = [p + (0, 0, 0.013) - n * 0.0005]
        for dz, h in ((0.008, 0.0045), (0.0, 0.0098), (-0.004, 0.0112)):
            rows.append(p + V([0, 0, dz]) + n * (h * f)[:, None])
        k.add('body', strip(rows, (1, 1, 0.4)), True)
        k.add('trim', strip([rows[-1], p - (0, 0, 0.0045) - n * 0.0005], (0.2, 0.2, -1)), True)


def aerial(k):
    y = float(k.skin.y(0, -0.87))
    k.add('trim', lathe((0, y - 0.002, -0.87), (0, 1, -0.55), [(0, 0.016), (0.006, 0.015), (0.022, 0.006), (0.032, 0.0035)], sides=14))
    k.add('trim', tube([(0, y + 0.018, -0.882), (0, y + 0.225, -1.13)], 0.0018, ref=(1, 0, 0), sides=6))


def sun_strip(k):
    """The banner across the top of the windscreen, from seal to seal (the livery draws it on the front chart)."""
    rows = []
    for t in np.linspace(0, 1, 6):
        x = np.linspace(-1, 1, 41) * (0.518 + 0.03 * t)
        top = np.interp(np.abs(x), [0, 0.15, 0.36, 0.44, 0.5, 0.52], [1.284, 1.283, 1.28, 1.278, 1.274, 1.269])
        y = (top + 0.004) * (1 - t) + 1.194 * t
        z = []
        for v, h, e in zip(x, y, top - 0.008):
            zz = np.linspace(-0.88, -0.5, 200)
            at = lambda q, v=v, zz=zz: np.interp(-q, -k.skin.y(np.full(200, v), zz), zz)  # noqa: E731
            # straight on from just under the glass's edge, so that it ends under the seal
            z.append(at(min(h, e)) + max(h - e, 0) * (at(e) - at(e - 0.02)) / 0.02)
        rows.append(np.column_stack([x, y, z]) + V([0, 0.002, 0.0015]))
    k.add('body', strip(rows, (0, 0.6, 0.6)))


# --- tail -----------------------------------------------------------------------------------------------------


def rear_valance(k):
    """Body-coloured lower edge under the bumper, cut away in the middle for the diffuser."""
    up = [(0, -2.665), (0.3, -2.66), (0.5, -2.645), (0.62, -2.61), (0.7, -2.545), (0.728, -2.515)]
    low = [(0, -2.655), (0.3, -2.65), (0.49, -2.635), (0.6, -2.595), (0.67, -2.535), (0.695, -2.508)]
    a, b = smooth(up, 0.02), smooth(low, 0.02)
    n = 60
    s = np.linspace(0, 1, n)
    a, b = (np.column_stack([np.interp(s, np.linspace(0, 1, len(q)), q[:, i]) for i in (0, 1)]) for q in (a, b))
    bottom = np.interp(a[:, 0], [0, 0.5, 0.56, 0.735], [0.288, 0.288, 0.25, 0.262])
    rows = []
    for t in np.linspace(0, 1, 9):
        p = a * (1 - t) + b * t
        rows.append(np.column_stack([p[:, 0], 0.35 + (bottom - 0.35) * t, p[:, 1] - 0.006 * np.sin(np.pi * t)]))
    last = rows[-1]
    rows += [last + (0, -0.0015, 0.003), last + (0, 0.0, 0.03)]

    def ref(c):
        low = c[:, 1] < 0.2895
        return np.column_stack([c[:, 0] * 0.8, np.where(low, -0.2, 0), np.full(len(c), -0.5)])

    k.add('body', strip(rows, ref), True)
    end = V([r[-1] for r in rows[:9]])
    k.add('body', strip([end, end + (-0.05, 0, 0.0)], (0, 0, 1)), True)


DIFF = 0.525


def diffuser(k):
    """Floor that climbs to the tail with six fences, and one big pipe over the middle of it."""
    z = V([-2.34, -2.42, -2.55, -2.68, -2.785])
    y = V([LOW, 0.176, 0.2, 0.236, 0.274])
    y_mid = V([LOW, 0.172, 0.18, 0.19, 0.197])

    def plate(x0, x1, h):
        rows = V([[(x, v, w) for x in (x0, x1)] for v, w in zip(h, z)])
        up = V([0, 0.006, 0])
        return np.concatenate([strip(rows + up, (0, 1, 0)), strip(rows, (0, -1, 0)), strip([rows[-1], rows[-1] + up], (0, 0, -1)), strip([rows[:, 0], rows[:, 0] + up], (-1, 0, 0)), strip([rows[:, 1], rows[:, 1] + up], (1, 0, 0))])

    k.add('carbonmatte', plate(0.15, DIFF, y), True)
    k.add('carbonmatte', plate(-0.15, 0.15, y_mid))
    side = [(-2.36, LOW - 0.004), (-2.36, LOW + 0.008), *zip(z[1:], y[1:] + 0.007), (-2.787, 0.274), (-2.787, 0.158), (-2.76, 0.15)]
    for x in (0.15, 0.335, DIFF):
        k.add('carbonmatte', prism(side, x - 0.0025, x + 0.0025, 'x'), True)
    k.add('trim', box((-0.6, LOW, -2.36), (0.6, LOW + 0.006, -1.9)))
    k.add('interior', box((-0.147, 0.18, -2.56), (0.147, 0.236, -2.5)))  # the wall the pipe comes out of
    # an open pipe one looks into, on a silencer above the floor
    a = np.linspace(0, 2 * np.pi, 40, endpoint=False)

    def ring(d, r):
        return np.column_stack([r * np.cos(a), 0.243 + 0.03 * d + r * np.sin(a), np.full(40, -2.45 - d)])

    def out(c):
        return np.column_stack([c[:, 0], c[:, 1] - 0.243 + 0.03 * (c[:, 2] + 2.45), np.zeros(len(c))])

    k.add('steel', strip([ring(0, 0.04), ring(0.315, 0.04), ring(0.322, 0.0432), ring(0.33, 0.0432)], out, True))
    k.add('steel', strip([ring(0.33, 0.0432), ring(0.332, 0.0415), ring(0.33, 0.0385)], (0, 0, -1), True))
    k.add('steel', strip([ring(0.33, 0.0385), ring(0.3, 0.037)], lambda c: -out(c), True))
    k.add('interior', strip([ring(0.3, 0.037), ring(0.08, 0.037)], lambda c: -out(c), True))
    end = ring(0.08, 0.037)
    k.add('interior', facing(np.stack([end, np.roll(end, -1, 0), np.broadcast_to(end.mean(0), end.shape)], 1), (0, 0, -1)))
    k.add('steel', lathe((0, 0.256, -2.2), (0, 0, -1), [(0, 0.03), (0.02, 0.05), (0.2, 0.05), (0.255, 0.035)], sides=28))
    # rain lamp on the car's right
    k.add('trim', box((-0.452, 0.279, -2.688), (-0.35, 0.334, -2.64)))
    k.add('tailweave', box((-0.447, 0.284, -2.693), (-0.355, 0.329, -2.687)))


WING_X = 0.72


def foil(chord, thick, camber, n=22):
    """Section (along, up), trailing edge at `chord`, cambered downwards."""
    t = (1 - np.cos(np.linspace(0, np.pi, n))) / 2
    h = 5 * thick * (0.2969 * np.sqrt(t) - 0.126 * t - 0.3516 * t**2 + 0.2843 * t**3 - 0.1015 * t**4)
    c = -camber * 4 * t * (1 - t)
    return np.concatenate([np.column_stack([t, c + h]), np.column_stack([t, c - h])[::-1][1:-1]]) * chord


def wing(k):
    def blade(at, chord, thick, camber, attack):
        s = foil(chord, thick, camber)
        a = np.radians(attack)
        z = at[0] - (s[:, 0] * np.cos(a) - s[:, 1] * np.sin(a) * 0)
        y = at[1] + s[:, 0] * np.sin(a) + s[:, 1] * np.cos(a)
        rows = [np.column_stack([np.full(len(s), x), y, z]) for x in np.linspace(-WING_X, WING_X, 7)]
        mid = V([0, y.mean(), z.mean()])
        k.add('carbonmatte', strip(rows, lambda c: (c - mid) * (0, 6, 1), True))
        return y, z

    blade((-2.475, 1.362), 0.215, 0.12, 0.055, 6)
    blade((-2.672, 1.405), 0.1, 0.1, 0.05, 24)
    plate = round_poly([(-2.455, 1.41), (-2.475, 1.43), (-2.782, 1.44), (-2.782, 1.175), (-2.6, 1.178), (-2.455, 1.265)], 0.008)
    k.add('carbonmatte', prism(plate, WING_X, WING_X + 0.005, 'x'), True)
    k.rivets([(WING_X + 0.005, y, z) for z, y in ((-2.51, 1.365), (-2.62, 1.37), (-2.7, 1.42), (-2.75, 1.44 - 0.02), (-2.56, 1.33), (-2.65, 1.345))], [(1, 0, 0)] * 6)
    # two swan-neck mounts off the top of the hatch
    ytop = float(k.skin.y(0.365, -2.19))
    foot = [(z, float(k.skin.y(0.365, z)) - 0.008) for z in np.linspace(-2.3, -2.19, 9)]
    neck = [*foot, (-2.2, ytop + 0.012), (-2.352, 1.408), (-2.372, 1.419), (-2.49, 1.44), (-2.585, 1.44), (-2.585, 1.382), (-2.44, 1.37), (-2.405, 1.356), (-2.374, 1.31), (-2.344, 1.25)]
    k.add('carbonmatte', prism(round_poly(neck, 0.004), 0.36, 0.37, 'x'), True)
    k.rivets([(0.37, y, z) for z, y in ((-2.5, 1.42), (-2.56, 1.42), (-2.5, 1.395), (-2.265, 1.3))], [(1, 0, 0)] * 4)
    # and their feet, bolted down along the hatch
    zz = np.linspace(-2.2, -2.29, 6)
    rows = [np.column_stack([np.full(6, x), k.skin.y(np.full(6, x), zz) + 0.005, zz]) for x in (0.342, 0.388)]
    k.add('trim', np.concatenate([strip(rows, (0, 1, -0.6)), strip([rows[0], rows[0] - (0, 0.012, 0)], (-1, 0, 0)), strip([rows[1], rows[1] - (0, 0.012, 0)], (1, 0, 0)), strip([V(rows)[:, -1], V(rows)[:, -1] - (0, 0.012, 0)], (0, 0, -1))]), True)


def rear_wiper(k):
    def on(x, z, h):
        return V([x, float(k.skin.y(x, z)) + h, z])

    foot = on(0.17, -2.625, 0.0)
    k.add('trim', lathe(foot, (0, 0.6, -0.8), [(0, 0.017), (0.014, 0.017), (0.022, 0.011), (0.026, 0.009)], sides=16))
    arm = [on(0.17, -2.625, 0.02), on(0.05, -2.595, 0.024), on(-0.095, -2.562, 0.013)]
    k.add('trim', tube(arm, 0.005, 0.0035, ref=(0, 1, 0), sides=8))
    k.add('trim', tube([on(x, z, 0.009) for x, z in zip(np.linspace(0.11, -0.3, 9), np.linspace(-2.6, -2.523, 9))], 0.0035, 0.008, ref=(0, 0, 1), sides=6))


# --- cabin ----------------------------------------------------------------------------------------------------

SEAT_X = 0.335
CUSHION = 0.4
WHEEL_AT = (SEAT_X, 0.775, -0.81)
WHEEL_R = 0.17
WHEEL_TILT = 24.0
FLOOR = 0.235


def tubes(k, *runs, r=0.019):
    for pts in runs:
        k.add('cage', tube(rounded(pts, 0.05, 5) if len(pts) > 2 else V(pts), r, ref=(0.31, 0.17, 0.93), sides=10))


def cage(k):
    for s in (1, -1):
        tubes(
            k,
            [(s * 0.6, FLOOR, -0.42), (s * 0.615, 0.84, -0.5), (s * 0.515, 1.262, -0.9), (s * 0.525, 1.29, -1.5)],
            [(s * 0.525, 1.29, -1.55), (s * 0.5, 0.75, -2.3)],
            [(s * 0.61, 0.62, -0.47), (s * 0.6, 0.36, -1.52)],
            [(s * 0.61, 0.36, -0.44), (s * 0.6, 0.62, -1.54)],
        )
    tubes(
        k,
        [(0.6, FLOOR, -1.55), (0.61, 0.86, -1.55), (0.525, 1.29, -1.53), (-0.525, 1.29, -1.53), (-0.61, 0.86, -1.55), (-0.6, FLOOR, -1.55)],
        [(0.515, 1.262, -0.9), (-0.515, 1.262, -0.9)],
        [(0.52, 1.27, -1.56), (-0.5, 0.75, -2.28)],
        [(-0.52, 1.27, -1.56), (0.5, 0.75, -2.28)],
        [(0.6, 0.79, -1.56), (-0.6, 0.79, -1.56)],
        [(0.6, 0.7, -0.52), (-0.6, 0.7, -0.52)],
    )


def seats(k):
    """Two bucket seats: a shell with high sides and head wings, and red harness straps."""
    for x in (SEAT_X, -SEAT_X):
        # section across the seat at stations along it: (z, y of the middle, half width, height of the sides)
        line = [(-1.0, 0.4, 0.2, 0.03), (-1.08, 0.408, 0.21, 0.085), (-1.2, 0.392, 0.215, 0.12), (-1.33, 0.38, 0.215, 0.14), (-1.4, 0.42, 0.21, 0.13), (-1.43, 0.55, 0.205, 0.12), (-1.465, 0.7, 0.205, 0.13), (-1.5, 0.85, 0.215, 0.12), (-1.525, 0.95, 0.19, 0.08), (-1.54, 1.02, 0.14, 0.085), (-1.555, 1.1, 0.13, 0.085), (-1.565, 1.145, 0.1, 0.05)]
        p = V([(a, b) for a, b, _, _ in line])
        t = np.gradient(p, axis=0)
        nrm = np.column_stack([-t[:, 1], t[:, 0]]) / np.linalg.norm(t, axis=1, keepdims=True)
        nrm *= -1 if nrm[0, 1] < 0 else 1
        us = np.linspace(-1, 1, 15)
        inner = []
        for (z, y), (_, _, w, h), n in zip(p, line, nrm):
            lift = h * np.clip((np.abs(us) - 0.62) / 0.38, 0, 1) ** 1.6
            inner.append(np.column_stack([x + us * w * (1 - 0.06 * (np.abs(us) > 0.9)), y + n[1] * lift, z + n[0] * lift]))
        inner = V(inner)
        dirs = np.concatenate([np.zeros((len(p), 1)), nrm[:, 1:], nrm[:, :1]], 1)
        outer = inner - dirs[:, None] * 0.03
        outer[:, 0, 0] -= 0.018
        outer[:, -1, 0] += 0.018

        def up(c):
            i = np.abs(np.linalg.norm(c[:, None, 1:] - p[None, :, ::-1], axis=2)).argmin(1)
            return dirs[i]

        k.add('interior', strip(inner, up))
        k.add('carbonmatte', strip(outer, lambda c: -up(c)))
        for e in (0, -1):
            k.add('interior', strip([inner[:, e], outer[:, e]], up))
            k.add('interior', strip([inner[e], outer[e]], (0, 1, 0.5) if e else (0, 0.2, 1)))
        for e in (0.075, -0.075):
            q = V([(x + e, y, z) for z, y in ((-1.36, 0.42), (-1.405, 0.55), (-1.44, 0.7), (-1.475, 0.85), (-1.51, 0.955))])
            k.add('flagred', tube(q, 0.024, 0.0025, ref=(0, 0.25, 1), sides=6))
        for s in (0.17, -0.17):
            k.add('trim', box((x + s - 0.02, FLOOR, -1.38), (x + s + 0.02, 0.36, -1.08)))


def dash(k):
    sec = [(-0.46, 0.86), (-0.56, 0.872), (-0.68, 0.862), (-0.715, 0.84), (-0.7, 0.72), (-0.66, 0.66), (-0.46, 0.64)]
    k.add('carbonmatte', prism(round_poly(sec, 0.015), -0.61, 0.61, 'x'))
    # hood over the driver's display, switch panel in the middle
    hood = [(-0.6, 0.86), (-0.715, 0.86), (-0.745, 0.925), (-0.735, 0.93), (-0.62, 0.9)]
    k.add('carbonmatte', prism(hood, SEAT_X - 0.13, SEAT_X + 0.13, 'x'))
    k.add('gloss', box((SEAT_X - 0.09, 0.868, -0.742), (SEAT_X + 0.09, 0.915, -0.735)))
    k.add('satin', box((-0.1, 0.71, -0.722), (0.1, 0.82, -0.712)))
    for x in np.linspace(-0.075, 0.075, 6):
        k.add('flagred' if x < -0.05 else 'trim', box((x - 0.007, 0.775, -0.738), (x + 0.007, 0.8, -0.72)))
        k.add('trim', box((x - 0.007, 0.73, -0.732), (x + 0.007, 0.75, -0.72)))
    at, a = V(WHEEL_AT), np.radians(WHEEL_TILT)
    ax = V([0, np.sin(a), -np.cos(a)])
    k.add('rubber', torus(at, ax, WHEEL_R, 0.0145, sides=36, section=10))
    k.add('satin', lathe(at + ax * -0.03, ax, [(0, 0.045), (0.012, 0.045), (0.02, 0.03)], sides=20))
    side = V([1.0, 0, 0])
    up = np.cross(ax, side)
    for d in (side, -side, up if up[1] < 0 else -up):
        k.add('satin', tube([at - ax * 0.02 + d * 0.03, at + d * (WHEEL_R - 0.006)], 0.013, 0.003, ref=ax, sides=6))
    k.add('trim', tube([at - ax * 0.03, at - ax * 0.31], 0.018, ref=(1, 0, 0), sides=10))
    # gear lever, handbrake
    k.add('satin', tube([(0.03, FLOOR + 0.05, -1.0), (0.05, 0.6, -0.98)], 0.008, ref=(1, 0, 0), sides=8))
    k.add('trim', ellipsoid((0.05, 0.62, -0.98), (0.02, 0.026, 0.02)))
    k.add('satin', tube([(-0.03, FLOOR + 0.05, -1.12), (-0.03, 0.56, -1.05)], 0.008, ref=(1, 0, 0), sides=8))


def floor(k):
    k.add('interior', box((-0.62, FLOOR - 0.02, -2.5), (0.62, FLOOR, -0.36)))
    k.add('interior', box((-0.62, FLOOR, -0.4), (0.62, 0.8, -0.38)))  # bulkhead
    k.add('interior', prism([(-0.36, 0.86), (-0.5, 0.865), (-0.5, 0.78), (-0.36, 0.78)], -0.6, 0.6, 'x'))
    k.add('interior', prism([(-0.1, FLOOR), (0.1, FLOOR), (0.06, FLOOR + 0.09), (-0.06, FLOOR + 0.09)], -2.4, -0.4, 'z'))
    k.add('interior', box((-0.62, FLOOR, -2.56), (0.62, 0.62, -2.54)))
    k.add('trim', box((-0.6, LOW + 0.004, -1.9), (0.6, LOW + 0.014, 0.4)))
    # rear wheel housings
    t = np.radians(np.linspace(0, 180, 24))
    r = R_ARCH + 0.03 + 0.085 * np.sin(t) ** 2
    y, z = HUB_Y + r * np.sin(t), AXLE_R + r * np.cos(t)
    rows = [np.column_stack([np.full(24, x), y, z]) for x in (0.72, 0.46)]
    k.add('interior', strip(rows, lambda c: np.column_stack([np.zeros(len(c)), c[:, 1] - HUB_Y, c[:, 2] - AXLE_R])), True)
    disc = rows[1]
    k.add('interior', facing(np.stack([disc[:-1], disc[1:], np.broadcast_to(V([0.46, HUB_Y, AXLE_R]), disc[1:].shape)], 1), (-1, 0, 0)), True)
    # trim panels: the sides below the windows, from the bulkhead to the tail and round the wheel housings, and the tail gate
    side = Polygon([(-0.39, FLOOR), (-2.58, FLOOR), (-2.58, 0.8), (-0.39, 0.8)]).difference(Polygon(np.column_stack([z, y])))
    side = max(getattr(side, 'geoms', [side]), key=lambda p: p.area)

    def inside(q):
        return np.column_stack([k.skin.x(q[:, 0], q[:, 1]) - 0.009, q[:, 1], q[:, 0]])

    k.add('interior', sheet(V(side.exterior.coords)[:-1], inside, (-1, 0, 0), 0.03), True)
    zz = np.linspace(-0.39, -2.58, 40)
    sill = inside(np.column_stack([zz, np.full(40, FLOOR)]))
    k.add('interior', strip([sill, np.column_stack([np.full(40, 0.6), sill[:, 1:]])], (0, 1, 0)), True)
    x = np.linspace(-0.67, 0.67, 30)
    top = np.interp(np.abs(x), [0, 0.3, 0.5, 0.58, 0.67], [-2.655, -2.65, -2.634, -2.62, -2.57])
    k.add('interior', strip([np.column_stack([x, np.full(30, 0.6), np.full(30, -2.545)]), np.column_stack([x, np.full(30, 0.833), top])], (0, 0.3, 1)))


def window_parts(k):
    """The bar that parts off the door's quarter window, and the sliding pane screwed into its plastic window."""
    x = lambda z, y: float(k.skin.x(z, y))  # noqa: E731
    bar = [(-0.79, 0.872), (-0.815, 1.06), (-0.845, 1.243)]
    k.add('trim', tube([(x(z, y) + 0.0015, y, z) for z, y in bar], 0.0075, 0.004, ref=(1, 0, 0), sides=8), True)
    ring = [(-0.93, 0.955), (-1.28, 0.955), (-1.28, 1.155), (-0.93, 1.155)]

    def on(q, h=0.0035):
        return np.column_stack([k.skin.x(q[:, 0], q[:, 1]) + h, q[:, 1], q[:, 0]])

    for a, b in [*zip(ring, ring[1:] + ring[:1]), ((-1.1, 0.955), (-1.1, 1.155))]:
        k.add('cage', tube(on(dense([a, b], 0.06)), 0.0035, 0.0012, ref=(1, 0, 0), sides=6), True)
    k.rivets(on(V([*ring, (-1.1, 0.955), (-1.1, 1.155)]), 0.0042), [(1, 0.2, 0)] * 6, r=0.004)


def lining(body, glass_low=0.25):
    """The inside of the painted panels round the cabin: a dark copy, turned inwards."""
    c = body.mean(1)
    n = np.cross(body[:, 1] - body[:, 0], body[:, 2] - body[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    keep = (c[:, 2] < -0.36) & (c[:, 2] > -2.68) & (c[:, 1] > glass_low) & ~((c[:, 1] < 0.535) & (c[:, 2] < -2.5))
    out = (n * (c - V([0, 0.85, -1.5])) * (1, 1, 0.6)).sum(1) > 0
    t = body[keep & out]
    return (t - n[keep & out][:, None] * 0.006)[:, ::-1]


def bumper_shelf(body):
    """The dark gap between the rear bumper and the tail: closed just under the bumper's edge."""
    c = body.mean(1)
    p = body[(c[:, 2] < -2.52) & (c[:, 1] > 0.4) & (c[:, 1] < 0.46)].reshape(-1, 3)
    from shapely.geometry import MultiPoint, box as rectangle

    ring = MultiPoint(p[:, [0, 2]]).convex_hull.buffer(-0.02).intersection(rectangle(-0.77, -9, 0.77, -2.5))
    return sheet(V(ring.exterior.coords)[:-1], lambda q: np.column_stack([q[:, 0], np.full(len(q), 0.452), q[:, 1]]), (0, 1, 0), 0.06)


def build(skin):
    k = Kit(skin)
    for rear in (False, True):
        flare(k, rear)
    for f in (front_outlet, rear_duct, tail_vents, skirts, apron, radiator, splitter, canards, headlamps, bonnet_vents, heater_grille, bonnet_seam, bonnet_pins, fender_louvres, aerial, sun_strip, rear_valance, diffuser, wing, rear_wiper, cage, seats, dash, floor, window_parts):
        f(k)
    return k.out
