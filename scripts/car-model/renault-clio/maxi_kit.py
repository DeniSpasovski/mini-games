"""
The Maxi kit, laid on the road car's shell (clio.py) in its drawing frame (z = 0 at the front axle): wide arches with
their wells, sills with their jacking points, the deep front bumper with its intakes, grille and splitter, the full-width rear bumper, roof scoop, bonnet
louvre, roof wing, side repeater and tailgate lock. `build(skin, parts)` -> {part material: [triangles, ...]}.
The sheet / strip / mesh-vent helpers are the Yugo kit's.
"""

import os
import sys
from collections import defaultdict

import numpy as np
from scipy.ndimage import gaussian_filter1d
from shapely import contains, distance, points
from shapely.geometry import LineString, Point, Polygon

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, '..', 'yugo-rally'), os.path.join(HERE, '..', 'norma-m20-fc')]
import shell as cut  # noqa: E402  (the Yugo's cutting and height-field helpers)
from kit import Kit, arc, dense, facing, foil, inset, round_poly, round_rect, sheet, smin, smooth, spline, strip  # noqa: E402
from solids import box, lathe, prism, tube  # noqa: E402

V = np.array

HUB_Y = 0.3  # tyre radius: the wheels stand here at rest
AXLE_R = -2.4705
R_ARCH = 0.333  # opening in the flares
LOW = 0.17  # lower edge of skirts and bumper

FLARE_FRONT = 0.436  # beside the lamp
JOIN_Y = 0.515  # the seam over the front bumper
GAP = 0.0035  # half a panel gap of the kit's own parts
SILL_Z = -0.472  # the gap between the front wing and the sill
# the door's front edge, (z, y): the front flare runs up to it
DOOR_EDGE = V([(-0.446, 0.262), (-0.421, 0.265), (-0.41, 0.275), (-0.401, 0.295), (-0.394, 0.322), (-0.387, 0.356), (-0.381, 0.39), (-0.374, 0.446), (-0.37, 0.53), (-0.371, 0.638), (-0.376, 0.676), (-0.379, 0.703)])
EDGE_F = smooth([(0.436, 0.5185), (0.433, 0.548), (0.428, 0.58), (0.421, 0.608), (0.408, 0.63), (0.385, 0.646), (0.34, 0.666), (0.24, 0.696), (0.1, 0.718), (-0.06, 0.723), (-0.2, 0.719), (-0.37, 0.7)])
OUT_F = spline([(0.50, 0.755), (0.46, 0.777), (0.4, 0.815), (0.33, 0.845), (0.26, 0.86), (0.1, 0.866), (-0.1, 0.864), (-0.5, 0.86)])

# the lamp's lower edge in plan, (x, z), from the grille round to the wing
LAMP = V([(0.399, 0.592), (0.431, 0.587), (0.463, 0.581), (0.492, 0.576), (0.523, 0.569), (0.551, 0.562), (0.582, 0.553), (0.611, 0.541), (0.644, 0.524), (0.672, 0.503), (0.696, 0.476), (0.712, 0.458), (0.7225, 0.443)])

DOOR_Z = -1.86  # the rear flare's front, behind the door
TAIL_Z = -2.868  # its back: a face beside the tail lamp
EDGE_R = smooth([(DOOR_Z, 0.6), (-1.96, 0.69), (-2.12, 0.75), (-2.38, 0.78), (-2.62, 0.778), (-2.78, 0.762), (TAIL_Z, 0.75)])
OUT_R = spline([(DOOR_Z, 0.85), (-2.0, 0.866), (-2.2, 0.87), (-2.62, 0.867), (-2.76, 0.861), (-2.83, 0.855), (-2.855, 0.849), (TAIL_Z, 0.836)])

# the front bumper's widest line in plan, (|x|, z), from the nose round to the wheel arch
APRON = [(0, 0.66), (0.2, 0.657), (0.4, 0.645), (0.55, 0.614), (0.65, 0.578), (0.725, 0.533), (0.78, 0.475), (0.822, 0.405), (0.848, 0.335), (0.86, 0.262), (0.861, 0.2)]
# how far each height stands out from it: a rolled top edge, the face tucked in towards the road, the silver lip over the splitter
APRON_OFF = ([0.165, 0.172, 0.19, 0.2, 0.21, 0.222, 0.25, 0.3, 0.345, 0.4, 0.45, 0.485, 0.503, 0.515], [-0.018, -0.012, -0.012, -0.018, -0.036, -0.046, -0.046, -0.036, -0.025, -0.01, 0.0, -0.001, -0.007, -0.018])


class Skin:
    """Half width of the body side at (z, y) and the height of its top at (x, z)."""

    def __init__(self, body, glass, lens):
        c = body.mean(1)
        side = (c[:, 0] > 0.4) & ~((np.abs(c[:, 0]) > 0.82) & (c[:, 1] > 0.75))  # without the mirror
        pane = glass[glass.mean(1)[:, 0] > 0.3]
        # the lamp glass fills its hole, or the flare's root would follow whatever lies behind it
        self.side = cut.Heights(np.concatenate([body[side], pane, lens[lens.mean(1)[:, 0] > 0.4]]), 2, 1, 0, (-3.1, 0.12), (0.72, 1.4))
        self.top = cut.Heights(np.concatenate([body[c[:, 1] > 0.6], glass]), 0, 2, 1, (-0.9, -3.1), (0.9, 0.72))

    def x(self, z, y):
        return self.side(z, y)

    def y(self, x, z):
        return self.top(x, z)


# --- arches ---------------------------------------------------------------------------------------------------


def root_x(k, z, ye, d, rear):
    """The body under the flare's edge; away from the edge an even line, or its facets run down the whole flare."""
    if rear not in k.roots:
        e = EDGE_R if rear else EDGE_F
        e = e[e[:, 0].argsort()]
        zs = np.linspace(e[0, 0], e[-1, 0], 400)
        raw = k.skin.x(zs, np.interp(zs, e[:, 0], e[:, 1]) - 0.004)
        k.roots[rear] = zs, gaussian_filter1d(raw, 0.05 / (zs[1] - zs[0]), mode='nearest')
    raw = k.skin.x(z, ye - 0.004)
    return raw + (np.interp(z, *k.roots[rear]) - raw) * np.clip(d / 0.03, 0, 1) + 0.0012


def seam_x(k, z):
    """The wing over the bumper: on the body beside the lamp, then flush with the bumper."""
    top = apron_place(np.column_stack([np.linspace(0.5, 1, 400), np.full(400, JOIN_Y - GAP)]))
    flush = np.interp(z, top[::-1, 2], top[::-1, 0])
    t = np.clip((FLARE_FRONT - z) / 0.13, 0, 1)
    t = t * t * (3 - 2 * t)
    return (LAMP[-1, 0] + 0.004) * (1 - t) + flush * t


def wing_front(k):
    """The front flare ahead of the axle as one even surface between the lamp, the bonnet's edge, the bumper and the arch."""
    from scipy.interpolate import RBFInterpolator

    at, x = [], []

    def hold(z, y, v):
        at.append(np.column_stack([z, y]))
        x.append(v)

    e = EDGE_F[EDGE_F[:, 0] > -0.24]
    even = lambda q: gaussian_filter1d(k.skin.x(q[:, 0], q[:, 1]), 4, mode='nearest') + 0.0012  # noqa: E731  (without its facets)
    hold(e[:, 0], e[:, 1], even(e))
    up = e[(e[:, 0] < 0.33) & (e[:, 0] > 0.05)] + (0, 0.008)
    hold(up[:, 0], up[:, 1], even(up))  # and leaves the body without a crease
    z = np.linspace(FLARE_FRONT - 0.006, 0.255, 24)
    hold(z, np.full(24, JOIN_Y + GAP), seam_x(k, z))
    a = np.radians(np.linspace(41, 105, 30))
    for r in (R_ARCH, R_ARCH + 0.015):
        z = r * np.cos(a)
        y = HUB_Y + r * np.sin(a)
        crown = np.clip((np.degrees(a) - 55) / 15, 0, 1)
        hold(z, y, OUT_F(z) * (1 - crown) + flare_x(k, z, y, False, whole=False) * crown)
    z, y = (g.ravel() for g in np.meshgrid(np.linspace(-0.24, -0.07, 9), np.linspace(0.63, 0.69, 7)))
    hold(z, y, flare_x(k, z, y, False, whole=False))
    return RBFInterpolator(np.concatenate(at), np.concatenate(x), kernel='thin_plate_spline', smoothing=3e-5)


def flare_x(k, z, y, rear, whole=True):
    """Outer surface of a flare: up from the body at its root over a shoulder, then upright."""
    z, y = np.asarray(z, float), np.asarray(y, float)
    e = EDGE_R if rear else EDGE_F
    e = e[e[:, 0].argsort()]
    ye = np.interp(z, e[:, 0], e[:, 1])
    full = (OUT_R if rear else OUT_F)(z)
    full = full - 0.014 * np.clip((0.4 - y) / 0.2, 0, 1) ** 2
    d = np.maximum(ye - y, 0)
    root = root_x(k, z, ye, d, rear)
    t = np.clip(d / 0.11, 0, 1)
    swell = 0.5 * t * t * (3 - 2 * t) + 0.5 * (1 - (1 - t) ** 2)
    x = np.where(full > root, root + (full - root) * swell, full)  # swells out of the body, no shelf
    if rear:
        # its front grows out of the body behind the door, and stands on the skirt below
        t = np.clip((DOOR_Z - z) / 0.28, 0, 1)
        t = t * t * (3 - 2 * t)
        # below the sill's top it grows out of the sill, not the body
        low = np.clip((0.265 - y) / 0.04, 0, 1)
        base = k.skin.x(z, np.maximum(y, 0.265)) + 0.0015 + 0.0145 * low
        x = base * (1 - t) + x * t
        return x
    if whole and (z > -0.2).any():
        if k.front is None:
            k.front = wing_front(k)
            along = np.linspace(0, LineString(EDGE_F).length, 300)
            q = V([LineString(EDGE_F).interpolate(a).coords[0] for a in along])
            k.seat = along, gaussian_filter1d(k.skin.x(q[:, 0], q[:, 1]) + 0.0015 - k.front(q), 0.02 / along[1], mode='nearest')
        ahead = np.clip((z + 0.2) / 0.16, 0, 1)
        even = k.front(np.column_stack([z.ravel(), np.maximum(y, JOIN_Y + GAP).ravel()])).reshape(z.shape)
        # down on the body at its very edge
        edge = LineString(EDGE_F)
        q = points(z, y)
        near = np.clip(1 - distance(q, edge) / 0.03, 0, 1) ** 2
        even = even + np.interp(edge.project(q), *k.seat) * near
        even = even + (full - even) * np.clip((JOIN_Y - y) / 0.06, 0, 1)  # below the bumper line it stands on its own
        x = x + (even - x) * ahead * ahead * (3 - 2 * ahead)
    # behind the wheel it closes to the door, just proud of it
    door = np.interp(y, [0.17, 0.25, 0.3, 0.36, 0.446, 0.53, 0.638, 0.703], [-0.468, -0.446, -0.415, -0.392, -0.375, -0.37, -0.371, -0.379])
    s = np.clip((-0.14 - z) / (-0.14 - door), 0, 1) ** 2.5
    shut = k.skin.x(np.full_like(z, -0.5), np.maximum(y, 0.285)) + 0.006 + 0.012 * np.clip((0.4 - y) / 0.12, 0, 1)
    return x * (1 - s) + np.minimum(x, shut) * s


def flare_outline(rear):
    if not rear:
        a_back = 180 + np.degrees(np.arcsin((HUB_Y - LOW) / R_ARCH))
        a_front = np.degrees(np.arcsin((JOIN_Y + GAP - HUB_Y) / R_ARCH))
        opening = arc((0.0, HUB_Y), R_ARCH, a_back, a_front)
        door = DOOR_EDGE[::-1] + (GAP + 0.001, 0)
        return np.concatenate([EDGE_F[:-1], door, [(SILL_Z + GAP, 0.258), (SILL_Z + GAP, LOW)], opening, [(FLARE_FRONT, JOIN_Y + GAP)]]), opening
    a_front = -np.degrees(np.arcsin((HUB_Y - LOW) / R_ARCH))
    a_back = 180 - np.degrees(np.arcsin((REAR_Y[1] + GAP - HUB_Y) / R_ARCH))
    opening = arc((AXLE_R, HUB_Y), R_ARCH, a_back, a_front)
    front = [(DOOR_Z, y) for y in np.linspace(LOW, 0.585, 10)]
    return np.concatenate([EDGE_R, [(TAIL_Z, REAR_Y[1] + GAP)], opening, front]), opening


def opened(tris):
    """The road car's panels without what lies under the flares (their mouths stay) and in the wheels' way."""
    for rear in (False, True):
        ring, _ = flare_outline(rear)
        hub = AXLE_R if rear else 0.0
        poly = Polygon(ring).buffer(-0.005)
        near = lambda t, h=hub: (np.abs(t[..., 0]).max(1) > 0.45) & (np.hypot(t[..., 2] - h, t[..., 1] - HUB_Y).min(1) < 0.44)  # noqa: E731
        tris = cut.refine(tris, 0.03, near)

        def round_hub(p, h=hub):
            return np.minimum(R_ARCH + 0.004 - np.hypot(p[:, 2] - h, p[:, 1] - HUB_Y), np.abs(p[:, 0]) - 0.46)

        a = near(tris)
        _, kept = cut.split(tris[a], round_hub)
        tris = np.concatenate([tris[~a], kept])
        c = tris.mean(1)
        (z0, y0), (z1, y1) = ring.min(0), ring.max(0)
        around = (np.abs(c[:, 0]) > 0.6) & (np.abs(c[:, 0]) < 0.84) & (tris[..., 2].max(1) > z0) & (tris[..., 2].min(1) < z1) & (tris[..., 1].max(1) > y0) & (tris[..., 1].min(1) < y1)

        def beneath(p, poly=poly):
            q = points(p[:, 2], p[:, 1])
            return distance(q, poly.exterior) * np.where(contains(poly, q), 1, -1)

        _, kept = cut.split(tris[around], beneath)
        tris = np.concatenate([tris[~around], kept])
    return tris


def without_bumper(tris):
    """Without the road car's front bumper."""
    front = tris[..., 2].max(1) > 0.2
    _, kept = cut.split(tris[front], lambda p: np.minimum(JOIN_Y + 0.005 - p[:, 1], p[:, 2] - 0.2))
    return np.concatenate([tris[~front], kept])


def without_rear_bumper(tris):
    """The road car's rear bumper, which the kit's replaces."""
    rear = tris[..., 2].min(1) < -2.74
    _, kept = cut.split(tris[rear], lambda p: np.minimum(REAR_Y[1] - 0.006 - p[:, 1], -2.74 - p[:, 2]))
    return np.concatenate([tris[~rear], kept])


def well_line(z, a, b, out=0.0):
    """(z, y) of the wheel well's arch from angle a to b."""
    duct = np.degrees(np.arcsin((V(DUCT_Y) - HUB_Y) / (R_ARCH + 0.012)))
    t = np.radians(np.unique(np.concatenate([np.linspace(a, b, max(4, int((b - a) / 5.6))), duct])))
    r = R_ARCH + 0.012 + out + 0.075 * np.clip(np.sin(t), 0, 1) ** 2
    return z + r * np.cos(t), HUB_Y + r * np.sin(t)


def well(k, hub, rear):
    """The black wheel well: room above the tyre for its travel."""

    def ref(c):
        return np.column_stack([np.zeros(len(c)), HUB_Y - c[:, 1], hub - c[:, 2]])

    z, y = well_line(hub, -22, 190 if rear else 202)
    shoulder = flare_x(k, z, y, rear) - 0.012 - 0.05 * np.clip((0.52 - y) / 0.2, 0, 1)  # inside the bumpers too
    rows = [np.column_stack([np.minimum(x, shoulder), y, z]) for x in (0.86, DUCT_OUT, 0.65, DUCTS[1][0], 0.47)]
    lining = strip(rows, ref)
    if not rear:  # the brake duct's mouth
        c = lining.mean(1)
        lining = lining[~((c[:, 0] > DUCTS[1][0]) & (c[:, 0] < DUCT_OUT) & (c[:, 2] > hub) & (c[:, 1] > DUCT_Y[0]) & (c[:, 1] < DUCT_Y[1]))]
    k.add('trim', lining, True)
    disc = np.column_stack([np.full(len(z), 0.47), y, z])
    mid = np.broadcast_to(V([0.47, HUB_Y, hub]), disc[:-1].shape)
    k.add('trim', facing(np.stack([disc[:-1], disc[1:], mid], 1), (1, 0, 0)), True)


def flare(k, rear):
    ring, opening = flare_outline(rear)

    def place(q):
        z = q[:, 0]
        return np.column_stack([flare_x(k, z, q[:, 1], rear), q[:, 1], z])

    skin = sheet(ring, place, (1, 0.2, 0), 0.0125)
    k.add('body', skin, True)
    k.add('trim', skin[:, ::-1] - (0.008, 0, 0), True)
    if rear:  # a face beside the tail lamp, down to the bumper
        end = place(np.column_stack([np.full(30, TAIL_Z), np.linspace(REAR_Y[1] + GAP, EDGE_R[-1, 1], 30)]))
        k.add('body', strip([end, end - (0.012, 0, 0.004), end - (0.12, 0, 0.004)], (0, 0, -1)), True)
        rim = dense([(TAIL_Z, REAR_Y[1] + GAP), opening[0]], 0.012)
        # its foot is closed: painted underneath, dark towards the wheel
        low = opening[(opening[:, 1] < 0.45) & (opening[:, 0] > AXLE_R)]
        wall = place(low)
        k.add('trim', strip([wall - (0.012, 0, 0), wall * (0, 1, 1) + (0.62, 0, 0)], (0, 0, -1)), True)
        foot = place(np.column_stack([np.linspace(low[:, 0].max(), -1.86, 30), np.full(30, LOW)]))
        k.add('body', strip([foot, foot * (0, 1, 1) + (0.62, 0, 0)], (0, -1, 0)), True)
    else:
        rear_edge = dense(np.concatenate([DOOR_EDGE[::-1] + (GAP + 0.001, 0), [(SILL_Z + GAP, 0.258), (SILL_Z + GAP, LOW)]]), 0.012)
        end = place(rear_edge)
        k.add('trim', strip([end, end - (0.03, 0, 0)], (0, 0, -1)), True)
        foot = place(dense([(SILL_Z + GAP, LOW), opening[0]], 0.012))
        k.add('body', strip([foot, foot - (0.1, 0, 0)], (0, -1, 0)), True)
        rim = dense([opening[-1], (FLARE_FRONT, JOIN_Y + GAP)], 0.012)
    seam = place(rim)  # its lower edge turns in over the bumper
    k.add('trim', strip([seam, seam - (0.03, 0, 0)], (0, -1, 0)), True)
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
        return np.column_stack([0.4 * (c[:, 0] > 0.8), hub[1] - c[:, 1], hub[0] - c[:, 2]])

    k.add('body', strip([ring_at(0, 0), ring_at(-0.0015, -0.0015), ring_at(-0.0025, -0.006), ring_at(-0.0025, -0.014)], to_hub), True)
    k.add('trim', strip([ring_at(-0.0025, -0.014), ring_at(0.012, -0.018)], to_hub), True)
    well(k, hub[0], rear)


# --- skirts ---------------------------------------------------------------------------------------------------


def skirt_x(k, z, y):
    """The sill's outer face."""
    out = k.skin.x(z, np.full_like(np.asarray(z, float), 0.285)) + 0.016
    return out - 0.004 * np.clip((0.2 - np.asarray(y, float)) / 0.03, 0, 1)


def skirts(k):
    end = AXLE_R + np.sqrt(R_ARCH**2 - (HUB_Y - LOW) ** 2)
    z = np.unique(np.concatenate([np.linspace(SILL_Z - GAP, DOOR_Z, 40), np.linspace(DOOR_Z, end, 12)]))
    top = 0.258
    rows = []
    for v in z:
        out = float(skirt_x(k, v, top))
        sec = [(out - 0.03, top + 0.001), (out - 0.007, top), (out - 0.002, top - 0.002), (out, top - 0.007)]
        sec += [(float(skirt_x(k, v, y)), y) for y in np.linspace(0.24, LOW + 0.012, 6)]
        sec += [(out - 0.007, LOW + 0.004), (out - 0.014, LOW), (0.6, LOW)]
        rows.append([(p[0], p[1], v) for p in sec])
    rows = V(rows)

    def ref(c):
        return np.column_stack([c[:, 0] - 0.7, (c[:, 1] - 0.225) * 1.5, np.zeros(len(c))])

    k.add('body', strip(rows, ref), True)
    c = np.broadcast_to(V([0.7, 0.22, rows[-1][0][2]]), rows[-1][:-1].shape)
    k.add('body', facing(np.stack([rows[-1][:-1], rows[-1][1:], c], 1), (0, 0, -1)), True)
    # dark behind the gaps: under the door, and between the wing and the sill
    zs = np.linspace(-0.3, end, 40)
    x = k.skin.x(zs, np.full(40, 0.285)) - 0.012
    k.add('trim', strip([np.column_stack([x, np.full(40, y), zs]) for y in (0.2, 0.33)], (1, 0, 0)), True)
    x0 = float(skirt_x(k, SILL_Z, 0.22)) - 0.012
    k.add('trim', strip([V([(x0, y, SILL_Z + d) for y in (LOW, 0.256)]) for d in (-0.02, 0.02)], (1, 0, 0)), True)
    # the jacking points: a dark socket with its pin
    for zj, y in ((-0.588, 0.223), (-1.95, 0.228)):
        rear = zj < DOOR_Z
        for r, up, m in ((0.0145, 0.0012, 'gloss'), (0.0065, 0.0022, 'satin')):
            place = lambda q, up=up, rear=rear: np.column_stack([np.maximum(skirt_x(k, q[:, 0], q[:, 1]), flare_x(k, q[:, 0], q[:, 1], True) if rear else 0) + up, q[:, 1], q[:, 0]])  # noqa: E731
            k.add(m, sheet(arc((zj, y), r, 0, 340, 0.003), place, (1, 0, 0), 0.006), True)


# --- front bumper ---------------------------------------------------------------------------------------------


APRON_ROLL = spline(np.column_stack(APRON_OFF))  # no kinks: each would show as a dent in the paint


def apron_plan():
    from scipy.interpolate import PchipInterpolator

    q = V(APRON)
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
    return PchipInterpolator(along, q), along[-1]


PLAN_F, PLAN_LEN = apron_plan()


def apron_place(q, out=0.0):
    """(u = 0..1 from the centre round to the wheel arch, y) on the bumper's left half, and its mirror for u < 0."""
    u, y = np.abs(q[:, 0]), q[:, 1]
    fine = np.linspace(0, PLAN_LEN, 3000)
    zs = PLAN_F(fine)[:, 1]
    arch = np.sqrt(np.maximum(R_ARCH**2 - (y - HUB_Y) ** 2, 0)) + 0.001
    s = u * np.interp(-arch, -zs, fine)  # every height ends on the arch
    p, d = PLAN_F(s), PLAN_F(s, 1)
    n = np.column_stack([-d[:, 1], d[:, 0]])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    # two rubbing ribs each side of the plain middle, where a plate would sit
    side = np.clip((p[:, 0] - 0.276) / 0.004, 0, 1) * np.clip((0.955 - u) / 0.012, 0, 1)
    rib = np.interp(y, [0.401, 0.405, 0.421, 0.425, 0.43, 0.434, 0.446, 0.45], [0, 0.006, 0.006, 0.001, 0.001, 0.006, 0.006, 0])
    roll = APRON_ROLL(y)
    # the top edge stays flush with the flare
    roll = np.where(y > 0.45, roll * np.clip((0.9 - u) / 0.12, 0, 1), roll)
    p = p + n * (roll + rib * side + out)[:, None]
    return np.column_stack([p[:, 0] * np.sign(q[:, 0] + 1e-12), y, p[:, 1]])


def u_of(x, y=0.3):
    u = np.linspace(0, 1, 400)
    p = apron_place(np.column_stack([u, np.full(400, y)]))
    return np.sign(x) * np.interp(abs(x), p[:, 0], u)


COOLER = (0.325, 0.21, 0.342)  # half width, bottom, top
DUCTS = ((0.398, 0.475), (0.507, 0.688))  # a narrow upright slot and a wide opening each side
DUCT_Y = (0.212, 0.342)
DUCT_OUT = 0.79  # the wide one opens out to here at the wheel
K = 1.2  # metres per u, so that the mesh is even
GRILLE_X, GRILLE_Y = 0.4, 0.468  # the grille's opening: half width, floor
BAND = 0.352  # the openings' part ends here, the ribbed part starts


def apron_top(x):
    """The bumper's upper edge: level, dropping round the grille."""
    t = np.clip((np.abs(x) - GRILLE_X + 0.012) / 0.034, 0, 1)
    return GRILLE_Y + (JOIN_Y - GAP - GRILLE_Y) * t * t * (3 - 2 * t)


def apron(k):
    def place(q):
        return apron_place(q / (K, 1))

    def ref(c):
        return np.column_stack([c[:, 0], np.zeros(len(c)), np.full(len(c), 0.45)])

    cx, c0, c1 = COOLER
    cooler = round_rect(-u_of(cx) * K, u_of(cx) * K, c0, c1, 0.02)
    ducts = [round_rect(min(s * u_of(x0), s * u_of(x1)) * K, max(s * u_of(x0), s * u_of(x1)) * K, *DUCT_Y, 0.012) for s in (1, -1) for x0, x1 in DUCTS]
    k.add('body', sheet(V([(-K, LOW), (K, LOW), (K, BAND), (-K, BAND)]), place, ref, 0.0065, [cooler, *ducts]))
    # the ribbed part in even rows, so that its edges are straight
    ur = u_of(0.278, 0.42)
    half = np.unique(np.concatenate([np.linspace(0, 1, 90), np.linspace(u_of(GRILLE_X - 0.02, 0.49), u_of(GRILLE_X + 0.03, 0.49), 14), np.linspace(ur - 0.004, ur + 0.004, 5), np.linspace(0.94, 0.957, 5)]))
    u = np.concatenate([-half[:0:-1], half])
    top = apron_top(apron_place(np.column_stack([u, np.full(len(u), 0.49)]))[:, 0])
    ys = [BAND, 0.366, 0.38, 0.392, 0.401, 0.405, 0.413, 0.421, 0.425, 0.43, 0.434, 0.44, 0.446, 0.45]
    rows = [apron_place(np.column_stack([u, np.full(len(u), y)])) for y in ys]
    rows += [apron_place(np.column_stack([u, 0.45 + (top - 0.45) * t])) for t in np.linspace(0, 1, 9)[1:]]
    k.add('body', strip(rows, ref))
    # the two parts' join, closed from behind
    k.add('body', strip([apron_place(np.column_stack([u, np.full(len(u), y)]), -0.0006) for y in (BAND - 0.004, BAND + 0.004)], ref))
    # its upper edge turns in, painted up to the lamp and the wing, dark inside the line that is left
    edge = rows[-1]
    into = -np.column_stack([edge[:, 0], np.zeros(len(edge)), edge[:, 2] + 0.2])
    into /= np.linalg.norm(into, axis=1, keepdims=True)
    z = np.linspace(FLARE_FRONT, 0.2, 60)
    line = LineString(np.concatenate([LAMP, np.column_stack([seam_x(k, z), z])]))
    near = V([line.interpolate(line.project(Point(abs(x), z))).coords[0] for x, _, z in edge])
    gap = np.column_stack([near[:, 0] * np.sign(edge[:, 0] + 1e-12) - edge[:, 0], np.zeros(len(edge)), near[:, 1] - edge[:, 2]])
    beside = np.clip((np.abs(edge[:, 0]) - GRILLE_X - 0.01) / 0.03, 0, 1)
    deep = 0.004 + np.maximum(np.linalg.norm(gap, axis=1) - 0.0075, 0) * beside
    way = into * 0.01 + gap * beside[:, None]
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    lip = lambda t: edge + way * (deep * t)[:, None] + V([0, 1, 0]) * (0.0022 * np.sin(t * np.pi / 2) * np.clip(deep / 0.02, 0, 1))[:, None]  # noqa: E731
    k.add('body', strip([lip(t) for t in (0, 0.15, 0.35, 0.65, 1)], (0, 1, 0)))
    inner = lip(1)
    wall = edge + into * 0.05 * (1 - beside)[:, None] + (inner - edge + way * 0.024) * beside[:, None]
    k.add('trim', strip([inner, inner + way * 0.004 - (0, 0.004, 0), wall - (0, 0.004, 0)], (0, 1, 0)))
    rise = np.where(np.abs(edge[:, 0]) < 0.6, 0.035, 0.008)[:, None]
    k.add('trim', strip([wall - (0, 0.004, 0), wall + rise * (0, 1, 0)], lambda c: c + (0, 0, 0.2)))
    for side in (1, -1):
        y = np.linspace(LOW, JOIN_Y - GAP, 40)
        end = apron_place(np.column_stack([np.full(40, float(side)), y]))
        k.add('body', strip([end, end - (0.07 * side, 0, 0)], (0, 0, -1)))
    k.add('trim', strip([[(-0.5, 0.2, z), (0.5, 0.2, z)] for z in (0.46, 0.6)], (0, 1, 0)))  # the floor under the radiator
    for hole, deep in ((cooler, 0.07), *((d, 0.08) for d in ducts)):
        h = place(dense(hole, 0.008, True))
        mid = h.mean(0)
        k.add('body', strip([h, h - (0, 0, 0.004), h - (0, 0, 0.02)], lambda c, m=mid: (m - c) * (1, 1, 0), True))
        back = h - (0, 0, deep)
        if hole is not cooler:
            back[:, 2] = h[:, 2].min() - deep
        through = hole is not cooler and abs(mid[0]) > 0.5  # the outer ones feed the brakes: open to the wheel
        if through:
            back[:, 2] = np.sqrt((R_ARCH + 0.012) ** 2 - (h[:, 1] - HUB_Y) ** 2)
            back[:, 0] = np.sign(mid[0]) * np.interp(np.abs(h[:, 0]), DUCTS[1], (DUCTS[1][0], DUCT_OUT))
        k.add('trim' if hole is cooler else 'rubber', strip([h - (0, 0, 0.02), back], lambda c, m=mid: (m - c) * (1, 1, 0), True))
        if hole is not cooler and not through:
            b = np.column_stack([h[:, :2], np.full(len(h), h[:, 2].min() - deep)])
            m = np.broadcast_to(b.mean(0), b.shape)
            k.add('rubber', facing(np.stack([b, np.roll(b, -1, 0), m], 1), (0, 0, 1)))
    for s in (1, -1):  # the fasteners over the openings
        for x, y in ((0.66, 0.375), (0.44, 0.37)):
            c = arc((s * u_of(x, y) * K, y), 0.0045, 0, 330, 0.002)
            k.add('gloss', sheet(c, lambda q: apron_place(q / (K, 1), 0.001), ref, 0.004))


def radiator(k):
    """Behind the intakes: the radiator's black core and the wall behind the lamps."""
    k.add('interior', box((-0.46, 0.2, 0.47), (0.46, 0.52, 0.482)))
    k.add('satin', np.concatenate([box((-0.4, y - 0.001, 0.482), (0.4, y + 0.001, 0.486)) for y in np.arange(0.23, 0.5, 0.012)]))
    k.add('trim', box((0.38, 0.5, 0.385), (0.68, 0.64, 0.395)), True)  # inside the lamp's outline


def lamp_strip(k):
    """The painted strip under each lamp, over the dark lower rim of its glass."""
    p = smooth(LAMP, 0.008)
    n = np.gradient(p, axis=0)
    n = np.column_stack([-n[:, 1], n[:, 0]])
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    row = lambda y, out: np.column_stack([p[:, 0] + n[:, 0] * out, np.full(len(p), y), p[:, 1] + n[:, 1] * out])  # noqa: E731
    rows = [row(JOIN_Y + GAP, -0.012), row(JOIN_Y + GAP, 0.001), row(0.5203, 0.003), row(0.5225, 0.0038), row(0.538, 0.0032), row(0.5402, 0.0024), row(0.541, -0.002)]
    k.add('body', strip(rows, lambda c: np.column_stack([c[:, 0], np.zeros(len(c)), c[:, 2]])), True)


def splitter(k):
    """The black lip under the bumper's silver one."""
    u = np.linspace(0, 1, 90)
    lip = apron_place(np.column_stack([u, np.full(90, LOW + 0.001)]), 0.008)[:, [0, 2]]
    lip[0, 0] = 0
    half = np.concatenate([lip, [(lip[-1, 0] - 0.05, lip[-1, 1])], [(0.5, 0.3)], [(0.5, 0.45)], [(0, 0.45)]])
    ring = np.concatenate([half, (half * (-1, 1))[::-1][1:-1]])
    k.add('trim', prism(ring, LOW - 0.048, LOW + 0.002, 'y'))


# --- side repeater and the tailgate's lock ----------------------------------------------------------------------


def grille(k):
    """The slot under the bonnet's edge, between the lamps: a painted frame with one bright bar, a dark line all round it."""
    half = GRILLE_X + 0.012
    lip_x, lip_z = [0, 0.1, 0.2, 0.3, 0.36, 0.39, 0.42], [0.617, 0.616, 0.613, 0.606, 0.6, 0.597, 0.594]

    def on(back):
        return lambda q: np.column_stack([q[:, 0], q[:, 1], np.interp(np.abs(q[:, 0]), lip_x, lip_z) - back])

    k.add('gloss', sheet(V([(-half, GRILLE_Y - 0.004), (half, GRILLE_Y - 0.004), (half, 0.536), (-half, 0.536)]), on(0.024), (0, 0, 1), 0.03))
    # the dark floor of the line under the frame
    x = np.linspace(-half, half, 61)
    edge = apron_place(np.column_stack([np.interp(x, *(lambda u: (apron_place(np.column_stack([u, np.full(400, GRILLE_Y)]))[:, 0], u))(np.linspace(-0.6, 0.6, 400))), apron_top(x)]))
    floor = on(0.024)(edge)
    k.add('trim', strip([edge - (0, 0.0006, 0.004), floor], (0, 1, 0)))
    # the frame follows the bumper's edge at an even distance
    xs = np.linspace(-GRILLE_X + 0.004, GRILLE_X - 0.004, 80)
    low = np.column_stack([xs, np.minimum(apron_top(xs) + 0.0075, 0.527)])
    ring = np.concatenate([low, [(GRILLE_X - 0.002, 0.531), (-GRILLE_X + 0.002, 0.531)]])
    hole = round_rect(-0.352, 0.352, 0.4865, 0.5235, 0.009)
    face = on(-0.006)
    k.add('body', sheet(ring, face, (0, 0, 1), 0.01, [hole]))
    for r, sign in ((dense(ring, 0.01, True), 1), (dense(hole, 0.01, True), -1)):
        a = face(r)
        m = a.mean(0)
        k.add('body', strip([a, a - (0, 0, 0.014)], lambda c, m=m, sign=sign: sign * (c - m) * (0.1, 1, 0), True))
    bar = on(-0.004)(np.column_stack([np.linspace(-0.352, 0.352, 60), np.full(60, 0.505)]))
    k.add('satin', tube(bar, 0.0042, ref=(0, 1, 0), sides=8))


# --- rear bumper ------------------------------------------------------------------------------------------------

# (x, z) of the car's left half from the centre of the back round to the wheel arch: as wide as the flares
REAR_PLAN = [(0, -3.05), (0.3, -3.047), (0.55, -3.03), (0.68, -3.002), (0.755, -2.966), (0.808, -2.92), (0.843, -2.864), (0.858, -2.8), (0.863, -2.74), (0.864, -2.68)]
REAR_Y = (0.228, 0.536)  # its bottom and top
# how far each height stands out: a rolled top edge, two ribs, the face tucked in towards the road with a soft ridge low down
REAR_OFF = ([0.228, 0.236, 0.262, 0.285, 0.305, 0.32, 0.345, 0.4, 0.448, 0.455, 0.468, 0.474, 0.48, 0.486, 0.518, 0.53, 0.536], [-0.052, -0.044, -0.038, -0.03, -0.022, -0.022, -0.03, -0.018, -0.008, -0.002, -0.002, -0.008, -0.008, 0.0, 0.0, -0.006, -0.016])
PIPE = (0.393, 0.222, 0.054)  # the tailpipe's tip: x, y, radius
PLATE = (0.272, 0.33, 0.446)  # the plate's recess: half width, bottom, top


def rear_bumper(k):
    """One clean bumper from arch to arch, with its two rubbing ribs and the plate's recess."""
    from scipy.interpolate import PchipInterpolator

    q = V(REAR_PLAN)
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
    cx, cz = PchipInterpolator(along, q[:, 0]), PchipInterpolator(along, q[:, 1])
    fine = np.linspace(0, along[-1], 2000)
    px, pc = PLATE[0], PLATE[1:]
    ys = np.unique(np.concatenate([np.linspace(*REAR_Y, 34), REAR_OFF[0], [pc[0], pc[0] + 0.004, pc[1] - 0.004, pc[1]]]))
    s_plate = np.interp(px, cx(fine[:700]), fine[:700])

    rows = []
    for y in ys:
        # each height runs forward to the arch's edge there
        end_z = AXLE_R - np.sqrt(max(R_ARCH**2 - (y - HUB_Y) ** 2, 0))
        end = fine[np.argmax(cz(fine) >= end_z)] if cz(fine).max() >= end_z else along[-1]
        t = np.concatenate([np.linspace(0, s_plate - 0.008, 14), [s_plate], np.linspace(s_plate + 0.012, end, 70)])
        t = np.concatenate([-t[:0:-1], t])
        a = np.abs(t)
        x, z = cx(a) * np.sign(t), cz(a)
        dx, dz = cx(a, 1), cz(a, 1) * np.sign(t)
        n = np.column_stack([dz, -dx])  # outwards
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        roll = np.interp(y, *REAR_OFF)
        if y > 0.5:  # flush with the flare at the sides
            roll = roll * np.clip((-2.8 - z) / 0.1, 0, 1)
        d = roll - 0.008 * ((a < s_plate - 0.001) & (y > pc[0] + 0.001) & (y < pc[1] - 0.001))
        px_, py_, pr = PIPE
        notch = py_ + np.sqrt(np.maximum((pr + 0.016) ** 2 - (x - px_) ** 2, 0)) * (np.abs(x - px_) < pr + 0.016)
        rows.append(np.column_stack([x + n[:, 0] * d, np.maximum(y, np.where(notch > py_, notch, 0)), z + n[:, 1] * d]))
    rows = V(rows)
    out = lambda c: np.column_stack([c[:, 0], np.zeros(len(c)), c[:, 2] + 2.6])  # noqa: E731
    k.add('body', strip(rows, out))
    # its top and bottom turn in to the body, and the ends into the arches
    for edge, dy, ref in ((rows[-1], 0.016, (0, 1, 0)), (rows[0], 0.012, (0, -1, 0))):
        flat = edge[:, [0, 2]]
        step = np.gradient(flat, axis=0)
        inward = np.column_stack([step[:, 1], -step[:, 0]])
        inward /= np.maximum(np.linalg.norm(inward, axis=1, keepdims=True), 1e-9)
        inward *= np.sign((inward * ((0, -2.7) - flat)).sum(1, keepdims=True))  # towards the car
        inner = edge.copy()
        inner[:, [0, 2]] += 0.075 * inward
        inner[:, 1] += dy
        k.add('body', strip([edge, inner], ref))
    for col, side in ((rows[:, -1], 1), (rows[:, 0], -1)):
        k.add('body', strip([col, col - (0.07 * side, 0, 0)], (0, 0, 1)))


def tailpipe(k):
    """A wide rally tip: the pipe, a cone and a straight steel mouth with a rolled edge, black inside."""
    x, y, r = PIPE
    ring = np.linspace(0, 2 * np.pi, 36, endpoint=False)
    at = lambda rad, z: np.column_stack([x + rad * np.cos(ring), y + rad * np.sin(ring), np.full(36, z)])  # noqa: E731
    out = lambda c: (c - (x, y, 0)) * (1, 1, 0)  # noqa: E731
    end = -3.05
    k.add('gloss', strip([at(0.034, -2.84), at(0.034, -2.9)], out, True))
    k.add('satin', strip([at(0.034, -2.9), at(r - 0.003, -2.935), at(r - 0.003, end + 0.012), at(r, end + 0.009), at(r + 0.001, end + 0.004), at(r - 0.0015, end)], out, True))
    k.add('satin', strip([at(r - 0.0015, end), at(r - 0.006, end + 0.003), at(r - 0.007, end + 0.012)], lambda c: -out(c) - (0, 0, 0.05), True))
    k.add('trim', strip([at(r - 0.007, end + 0.012), at(r - 0.007, -2.94), at(0.03, -2.9)], lambda c: -out(c), True))
    c = np.broadcast_to(V([x, y, -2.9]), (36, 3))
    b = at(0.03, -2.9)
    k.add('trim', facing(np.stack([b, np.roll(b, -1, 0), c], 1), (0, 0, -1)))


def bonnet_pins(k):
    """A quick-release pin by each rear corner of the bonnet."""
    x, z = 0.62, -0.235
    y = float(k.skin.y(np.array([x]), np.array([z]))[0])
    k.add('satin', lathe((x, y - 0.002, z), (0, 1, 0), [(0, 0.017), (0.004, 0.016), (0.0045, 0.006), (0.016, 0.005), (0.018, 0.003)], 16), True)
    k.add('satin', tube([(x - 0.012, y + 0.012, z - 0.02), (x + 0.004, y + 0.012, z), (x + 0.018, y + 0.007, z + 0.018)], 0.0018, ref=(0, 1, 0), sides=6), True)


def repeater(k):
    """The amber side light on the front flare."""
    at = lambda q, up: np.column_stack([flare_x(k, q[:, 0], q[:, 1], False) + up, q[:, 1], q[:, 0]])  # noqa: E731
    outline = lambda d: round_poly([(-0.352 - d, 0.625 - d), (-0.284 + d, 0.625 - d), (-0.284 + d, 0.655 + d), (-0.352 - d, 0.655 + d)], 0.012 + d)  # noqa: E731
    # a black seal, then the lens standing proud of it with rounded edges
    k.add('rubber', sheet(outline(0.0025), lambda q: at(q, 0.0022), (1, 0, 0), 0.01), True)
    centre = np.array([-0.318, 0.64])
    lens = Polygon(outline(0))
    height = lambda q: 0.0022 + 0.0062 * np.sqrt(np.clip(distance(points(q[:, 0], q[:, 1]), lens.exterior) / 0.007, 0, 1))  # noqa: E731
    k.add('amberdeep', sheet(centre + (outline(0) - centre) * 0.999, lambda q: at(q, height(q)), (1, 0, 0), 0.0035), True)


def lock(k):
    k.add('gloss', box((-0.019, 0.648, -3.016), (0.019, 0.686, -2.998)))
    k.add('satin', box((-0.006, 0.661, -3.019), (0.006, 0.673, -3.015)))


# --- bonnet and roof ------------------------------------------------------------------------------------------


def roof_scoop(k):
    """The cabin's air scoop on the front of the roof: rising to its open mouth."""
    x0, x1, z0, z1, h = -0.115, 0.115, -1.36, -1.07, 0.06
    xs = np.linspace(x0, x1, 17)
    zs = np.linspace(z0, z1, 15)
    across = np.clip(1 - np.abs(np.linspace(-1, 1, 17)) ** 6, 0, 1) ** 0.5
    rows = []
    for z in zs:
        t = (z - z0) / (z1 - z0)
        rows.append(np.column_stack([xs, k.skin.y(xs, np.full(17, z)) + 0.001 + h * np.sin(0.5 * np.pi * t) ** 1.5 * across, np.full(17, z)]))
    rows = V(rows)
    k.add('body', strip(rows, (0, 1, 0)))
    mouth = rows[-1]
    foot = np.column_stack([xs, k.skin.y(xs, np.full(17, z1)) + 0.002, np.full(17, z1)])
    inner = mouth.copy()
    inner[:, 1] = np.maximum(inner[:, 1] - 0.008, foot[:, 1])
    k.add('body', strip([mouth, inner], (0, 0, 1)))
    k.add('gloss', strip([inner - (0, 0, 0.07), foot - (0, 0, 0.07)], (0, 0, 1)))
    k.add('trim', strip([inner, inner - (0, 0, 0.07)], (0, -1, 0)))
    k.add('trim', strip([foot, foot - (0, 0, 0.07)], (0, 1, 0)))


def louvres(k, x0, x1, z0, z1, n):
    """A vent let into the bonnet: dark frame, blades rising to the rear."""
    ring = round_poly([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], 0.014)
    hole = round_poly(inset([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], 0.012), 0.008)

    def on(h):
        return lambda q: np.column_stack([q[:, 0], k.skin.y(q[:, 0], q[:, 1]) + h, q[:, 1]])

    k.add('trim', sheet(ring, on(0.008), (0, 1, 0), 0.016, [hole]))
    r, h = dense(ring, 0.01, True), dense(hole, 0.01, True)
    mid = on(0)(r).mean(0)
    k.add('trim', strip([on(0.008)(r), on(-0.001)(r)], lambda c: (c - mid) * (1, 0.1, 1), True))
    k.add('trim', strip([on(0.008)(h), on(0.001)(h)], lambda c: mid - c, True))
    k.add('gloss', sheet(hole, on(0.003), (0, 1, 0), 0.016))
    x = np.linspace(x0 + 0.012, x1 - 0.012, 7)
    for z in np.linspace(z0 + 0.03, z1 - 0.022, n):
        rows = V([np.column_stack([x, k.skin.y(x, np.full(7, z + dz)) + dy, np.full(7, z + dz)]) for dz, dy in ((0.009, 0.004), (0.003, 0.0095), (-0.004, 0.015))])
        k.add('trim', np.concatenate([strip(rows, (0, 1, 0.3)), strip(rows - (0, 0.0014, 0), (0, -1, 0))]))


def wing(k):
    """The hatch spoiler: a thick blade on two stays over the roof's rear edge, with rounded ends in body colour."""
    half = 0.545

    def section(x, grow=0.0):
        droop = 0.012 * (x / half) ** 2
        # (z, y) round the blade: its nose, over the top to the trailing edge, back underneath
        top = [(-2.5, 1.325), (-2.525, 1.344), (-2.58, 1.358), (-2.65, 1.37), (-2.71, 1.381), (-2.752, 1.39)]
        low = [(-2.758, 1.377), (-2.7, 1.347), (-2.63, 1.32), (-2.57, 1.307), (-2.52, 1.306)]
        return (np.array([[x, y - droop, z] for z, y in top]), np.array([[x, y - droop, z] for z, y in [top[-1], *low, top[0]]]))

    xs = np.linspace(-half, half, 21)
    tops = V([section(x)[0] for x in xs])
    lows = V([section(x)[1] for x in xs])
    k.add('body', strip(tops, (0, 1, 0.3), True))
    k.add('trim', strip(lows, (0, -1, -0.3), True))
    plate = round_poly([(-2.482, 1.318), (-2.545, 1.368), (-2.65, 1.402), (-2.755, 1.418), (-2.775, 1.37), (-2.738, 1.29), (-2.66, 1.266), (-2.55, 1.28)], 0.024)
    k.add('body', prism(plate, half, half + 0.02, 'x'), True)
    for x in (0.25,):
        ys = float(k.skin.y(x, -2.47))
        stay = [(-2.45, ys - 0.008), (-2.53, float(k.skin.y(x, -2.53)) - 0.008), (-2.64, 1.322), (-2.55, 1.316)]
        k.add('trim', prism(round_poly(stay, 0.008), x - 0.007, x + 0.007, 'x'), True)


def lining(body):
    """The inside of the painted panels round the cabin: a dark copy, turned inwards."""
    c = body.mean(1)
    n = np.cross(body[:, 1] - body[:, 0], body[:, 2] - body[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    keep = (c[:, 2] < -0.34) & (c[:, 2] > -2.9) & (c[:, 1] > 0.3)
    out = (n * (c - V([0, 0.85, -1.5])) * (1, 1, 0.6)).sum(1) > 0
    t = body[keep & out]
    return (t - n[keep & out][:, None] * 0.007)[:, ::-1]


def build(skin, parts):
    k = Kit(skin)
    k.roots, k.front = {}, None
    for rear in (False, True):
        flare(k, rear)
    for f in (skirts, apron, lamp_strip, radiator, splitter, roof_scoop, wing, grille, rear_bumper, tailpipe, bonnet_pins, repeater, lock):
        f(k)
    louvres(k, 0.45, 0.56, 0.15, 0.39, 8)
    return k.out
