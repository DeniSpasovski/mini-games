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
sys.path[:0] = [HERE, os.path.join(HERE, '..', 'yugo-rally'), os.path.join(HERE, '..', 'norma-m20-fc')]
import shell as cut  # noqa: E402  (the Yugo's cutting and height-field helpers)
from kit import Kit, arc, dense, facing, foil, inset, round_poly, round_rect, sheet, smin, smooth, spline, strip  # noqa: E402
from solids import box, lathe, prism, tube  # noqa: E402

V = np.array

HUB_Y = 0.3  # tyre radius: the wheels stand here at rest
AXLE_R = -2.4705
R_ARCH = 0.333  # opening in the flares
LOW = 0.17  # lower edge of skirts and bumper

JOIN_Y = 0.515  # the seam over the front bumper
GAP = 0.0035  # half a panel gap of the kit's own parts
SILL_Z = -0.472  # the gap between the front wing and the sill
# The front flare is the whole wing. Its edges are the road wing's own, (z, y, x): along the bonnet, down beside the lamp,
# and down the door's front edge.
BONNET_EDGE = V([(0.4108, 0.6632, 0.6805), (0.3647, 0.6719, 0.6933), (0.3112, 0.6811, 0.7055), (0.2425, 0.6916, 0.7168), (0.1742, 0.7014, 0.7257), (0.1218, 0.7086, 0.7311), (0.0791, 0.7143, 0.734), (0.0401, 0.7194, 0.7356), (0.0008, 0.7244, 0.7369), (-0.0427, 0.7295, 0.7386), (-0.0914, 0.7346, 0.7405), (-0.1463, 0.7397, 0.7426), (-0.2126, 0.7454, 0.745), (-0.2957, 0.7526, 0.7479), (-0.3871, 0.7604, 0.7511)])
# the bonnet's outermost line (z, y, x), which overhangs that edge, and the wing's top a gap below it
BONNET_LIP = V([(0.41, 0.6685, 0.684), (0.349, 0.6776, 0.7008), (0.288, 0.6865, 0.7118), (0.228, 0.6952, 0.7206), (0.167, 0.7036, 0.7283), (0.106, 0.7116, 0.7346), (0.045, 0.7192, 0.7398), (-0.015, 0.7262, 0.7445), (-0.076, 0.7328, 0.7487), (-0.137, 0.7389, 0.7527), (-0.198, 0.7447, 0.7564), (-0.258, 0.7501, 0.7592), (-0.319, 0.7551, 0.7615), (-0.387, 0.7606, 0.764)])
WING_TOP = BONNET_LIP - (0, 0.0075, 0.002)
WING_TOP[0, 1] = 0.6632
LAMP_EDGE = V([(0.4459, 0.5121, 0.7198), (0.4401, 0.5452, 0.7161), (0.4353, 0.5729, 0.713), (0.4315, 0.5908, 0.7097), (0.4286, 0.6032, 0.7062), (0.4236, 0.6214, 0.7012), (0.4195, 0.6353, 0.6959), (0.4152, 0.6492, 0.6882), (0.4108, 0.6632, 0.6805)])
DOOR_EDGE = V([(-0.446, 0.262, 0.7439), (-0.421, 0.265, 0.7459), (-0.41, 0.275, 0.752), (-0.401, 0.295, 0.762), (-0.394, 0.322, 0.7736), (-0.387, 0.356, 0.786), (-0.381, 0.39, 0.7958), (-0.374, 0.446, 0.8049), (-0.37, 0.53, 0.8103), (-0.3705, 0.6, 0.8111), (-0.371, 0.638, 0.8109), (-0.3745, 0.66, 0.8058), (-0.3805, 0.7085, 0.791), (-0.3855, 0.739, 0.7796), (-0.3875, 0.7531, 0.774)])  # (x = the door's own face: the wing ends flush with it)
SHOULDER = 0.078  # the wing reaches its full width this far below the bonnet's edge

# the lamp's lower edge in plan, (x, z), from the grille round to the wing
LAMP = V([(0.399, 0.592), (0.431, 0.587), (0.463, 0.581), (0.492, 0.576), (0.523, 0.569), (0.551, 0.562), (0.582, 0.553), (0.611, 0.541), (0.644, 0.524), (0.672, 0.503), (0.696, 0.476), (0.712, 0.458), (0.7225, 0.443)])

# The rear flare is the quarter panel from the door to the tail lamp: its upper edge runs out on the panel, the others are
# the road car's own gaps: (z, y) down the door's rear edge, and (z, y, x) down the hatch and the tail lamp.
QUARTER_FRONT = V([(-1.6685, 0.79), (-1.665, 0.7459), (-1.6636, 0.7118), (-1.6589, 0.6359), (-1.6553, 0.5798), (-1.6523, 0.5375), (-1.6498, 0.502), (-1.6471, 0.4578), (-1.6443, 0.4225), (-1.6414, 0.3867), (-1.6384, 0.3497), (-1.6356, 0.3198), (-1.6334, 0.305), (-1.6305, 0.298), (-1.6245, 0.2895), (-1.6185, 0.2825), (-1.61, 0.2775)])
QUARTER_TOP = smooth([(-1.6685, 0.79), (-1.8, 0.8), (-2.0, 0.822), (-2.2, 0.842), (-2.42, 0.858), (-2.6, 0.862), (-2.7605, 0.846)])
TAIL_EDGE = V([(-2.7605, 0.846, 0.692), (-2.7778, 0.8164, 0.7021), (-2.7916, 0.7863, 0.7179), (-2.8053, 0.7563, 0.7337), (-2.806, 0.7505, 0.735), (-2.806, 0.7439, 0.7362), (-2.7995, 0.6846, 0.7433), (-2.7924, 0.63, 0.7493), (-2.7846, 0.5847, 0.7532), (-2.7764, 0.5395, 0.7565)])
OUT_R = 0.868  # half width of the rear flares
SWELL_R = (-1.8, -2.1)  # the quarter grows from the body's width to the flare's between these
CREASE = 0.002  # the dark line along the doors' rear half and on to the arch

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


def ease(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def swelling(t, p=2.3):
    """Out from an edge at once, then rounding off."""
    return 1 - (1 - np.clip(t, 0, 1)) ** p


def sill_top(z):
    """Height of the sill's top: just under the door, which rises to the rear."""
    return np.interp(-np.asarray(z, float), [0.45, 1.5, 1.62, 2.15], [0.2565, 0.2695, 0.2715, 0.273])


def front_full(z, y):
    """Width of the front wing below its shoulder: from the lamp's edge round in one curve, then flush with the bumper."""
    y = np.minimum(y, LAMP_EDGE[-1, 1])
    zl, xl = np.interp(y, LAMP_EDGE[:, 1], LAMP_EDGE[:, 0]), np.interp(y, LAMP_EDGE[:, 1], LAMP_EDGE[:, 2]) + 0.0015
    top = apron_place(np.column_stack([np.linspace(0.5, 1, 400), np.full(400, JOIN_Y - GAP)]))
    flush = lambda q: np.interp(q, top[::-1, 2], top[::-1, 0])  # noqa: E731
    z1 = 0.285
    t = np.clip((zl - z) / (zl - z1), 0, 1)
    a, b = flush(z1), (flush(z1 - 0.01) - flush(z1 + 0.01)) / 0.02 * (zl - z1)
    m = np.minimum(1.6 * (a - xl), 3 * (a - xl) - b)
    curve = xl * (1 + 2 * t) * (1 - t) ** 2 + m * t * (1 - t) ** 2 + a * t * t * (3 - 2 * t) - b * t * t * (1 - t)
    x = np.where(z > z1, curve, flush(np.minimum(z, z1)))
    return x + (0.866 - x) * ease((0.26 - z) / 0.12)


def seam_x(k, z):
    """The wing over the bumper."""
    return front_full(np.asarray(z, float), np.full(np.shape(z), JOIN_Y))


def front_x(k, z, y):
    b = WING_TOP[::-1]
    top, root = np.interp(z, b[:, 0], b[:, 1]), np.interp(z, b[:, 0], b[:, 2])
    full = front_full(z, y) - 0.014 * np.clip((0.4 - y) / 0.2, 0, 1) ** 2
    x = root + (full - root) * swelling((top - y) / SHOULDER)
    # behind the wheel it closes to the door
    door = np.interp(y, DOOR_EDGE[:, 1], DOOR_EDGE[:, 0])
    shut = np.interp(y, DOOR_EDGE[:, 1], DOOR_EDGE[:, 2])
    shut += (skirt_x(k, np.full_like(y, SILL_Z - GAP), y) - shut) * ease((0.3 - y) / 0.04)  # and to the sill's end
    low = np.clip((-0.14 - z) / (-0.14 - door), 0, 1) ** 2.5
    s = low + (ease((-0.1 - z) / (-0.1 - door)) - low) * ease((y - 0.42) / 0.16)
    return x * (1 - s) + shut * s


def quarter(k):
    """The road car's quarter panel as one even surface (its facets would show in the paint), as an interpolator in (z, y)."""
    from scipy.interpolate import RegularGridInterpolator
    from scipy.ndimage import gaussian_filter

    z, y = np.linspace(-2.803, -1.672, 380), np.linspace(0.282, 0.87, 200)
    g = k.skin.x(*(a.ravel() for a in np.meshgrid(z, y, indexing='ij'))).reshape(len(z), len(y))
    g = gaussian_filter(g, (0.06 / (z[1] - z[0]), 0.028 / (y[1] - y[0])), mode='nearest')
    f = RegularGridInterpolator((z, y), g)
    return lambda q, v: f(np.column_stack([np.clip(q, z[0], z[-1]), np.clip(v, y[0], y[-1])]))


def rear_x(k, z, y):
    if k.quarter is None:
        k.quarter = quarter(k)
        # what the smoothing took off along the edges, to sit down on the body there
        line = LineString(np.concatenate([QUARTER_FRONT[::-1], QUARTER_TOP[1:], TAIL_EDGE[1:, :2]]))
        along = np.linspace(0, line.length, 500)
        q = V([line.interpolate(a).coords[0] for a in along])
        q[:, 1] = np.maximum(q[:, 1], 0.285)
        raw = k.skin.x(np.clip(q[:, 0], -2.8, -1.672), q[:, 1])
        last = along > line.project(Point(TAIL_EDGE[0, :2]))
        raw[last] = np.interp(-q[last, 1], -TAIL_EDGE[:, 1], TAIL_EDGE[:, 2])
        k.seat = line, along, gaussian_filter1d(raw - k.quarter(q[:, 0], q[:, 1]), 0.012 / along[1], mode='nearest')
    line, along, off = k.seat
    q = points(z, y)
    top = np.interp(-z, -QUARTER_TOP[:, 0], QUARTER_TOP[:, 1])
    back = np.interp(-y, -TAIL_EDGE[:, 1], TAIL_EDGE[:, 0])
    body = k.quarter(z, y)
    # its section: from the slope of the panel under the window over one round shoulder to upright, whatever creases the road car has there
    shoulder = 0.7
    t = np.clip((top - y) / (top - shoulder), 0, 1)
    x0, x1 = k.quarter(z, top), k.quarter(z, np.full_like(z, 0.66))
    slope = np.minimum((k.quarter(z, top - 0.012) - x0) / 0.012 * (top - shoulder), 2 * (x1 - x0))
    swept = x0 * (1 + 2 * t) * (1 - t) ** 2 + slope * t * (1 - t) ** 2 + x1 * t * t * (3 - 2 * t)
    grown = ease((SWELL_R[0] - z) / (SWELL_R[0] - SWELL_R[1]))
    body = body + (swept - body) * ease((-1.7 - z) / 0.25) * (y > shoulder)
    body = body + np.interp(line.project(q), along, off) * np.clip(1 - distance(q, line) / 0.04, 0, 1) ** 2
    grown = grown * ease((top - y) / (top - shoulder)) * swelling((z - back) / 0.17, 2.4)
    full = OUT_R - 0.014 * np.clip((0.4 - y) / 0.2, 0, 1) ** 2
    return body + 0.0012 + np.maximum(full - body, 0) * grown


def flare_x(k, z, y, rear):
    """Outer surface of a wing."""
    z, y = np.broadcast_arrays(np.asarray(z, float), np.asarray(y, float))
    x = (rear_x if rear else front_x)(k, z.ravel(), y.ravel()).reshape(z.shape)
    return np.where(y < sill_top(z), skirt_x(k, z, y), x) if rear and (y < 0.28).any() else x


def flare_outline(rear):
    if not rear:
        a_back = 180 + np.degrees(np.arcsin((HUB_Y - LOW) / R_ARCH))
        a_front = np.degrees(np.arcsin((JOIN_Y + GAP - HUB_Y) / R_ARCH))
        opening = arc((0.0, HUB_Y), R_ARCH, a_back, a_front)
        lamp = LAMP_EDGE[LAMP_EDGE[:, 1] > JOIN_Y + 2 * GAP, :2] - (GAP * 0.6, 0)
        foot = (np.interp(JOIN_Y + GAP, LAMP_EDGE[:, 1], LAMP_EDGE[:, 0]) - GAP * 0.6, JOIN_Y + GAP)
        door = DOOR_EDGE[::-1, :2] + (0.0018, 0)
        bonnet = WING_TOP[1:-1, :2]
        return np.concatenate([[foot], lamp, bonnet, door, [(SILL_Z + GAP, 0.258), (SILL_Z + GAP, LOW)], opening]), opening
    end = AXLE_R + np.sqrt(R_ARCH**2 - (0.2745 - HUB_Y) ** 2)
    a_front = -np.degrees(np.arcsin((HUB_Y - 0.2745) / R_ARCH))
    a_back = 180 - np.degrees(np.arcsin((REAR_Y[1] + GAP - HUB_Y) / R_ARCH))
    opening = arc((AXLE_R, HUB_Y), R_ARCH, a_back, a_front)
    z = np.linspace(end, QUARTER_FRONT[-1, 0], 40)[1:-1]
    return np.concatenate([QUARTER_TOP, TAIL_EDGE[1:, :2], opening, np.column_stack([z, sill_top(z) + 0.0012]), QUARTER_FRONT[:0:-1]]), opening


def opened(tris, inset=0.005):
    """The road car's panels without what lies under the flares (their mouths stay) and in the wheels' way."""
    for rear in (False, True):
        ring, _ = flare_outline(rear)
        hub = AXLE_R if rear else 0.0
        poly = Polygon(ring).buffer(-inset)
        near = lambda t, h=hub: (np.abs(t[..., 0]).max(1) > 0.45) & (np.hypot(t[..., 2] - h, t[..., 1] - HUB_Y).min(1) < 0.44)  # noqa: E731
        tris = cut.refine(tris, 0.03, near)

        def round_hub(p, h=hub):
            far = np.hypot(p[:, 2] - h, p[:, 1] - HUB_Y)
            up = np.clip((p[:, 1] - HUB_Y) / np.maximum(far, 1e-6), 0, 1)
            return np.minimum(R_ARCH + 0.022 + 0.066 * up**2 - far, np.abs(p[:, 0]) - 0.46)  # all the room inside `well`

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

    # the road car's wing below the bonnet's edge: it is so flat there that the rim left above would lie on the new one
    z, y, x = BONNET_EDGE[::-1].T

    def rim(p):
        up = p[:, 1] - np.interp(p[:, 2], z, y)
        return np.min([0.001 - up, up + 0.03, np.abs(p[:, 0]) - np.interp(p[:, 2], z, x) - 0.002, p[:, 2] - z[0], z[-1] - p[:, 2]], axis=0)

    a = (np.abs(tris[..., 0]).max(1) > 0.6) & (tris[..., 2].max(1) > z[0]) & (tris[..., 2].min(1) < z[-1]) & (tris[..., 1].max(1) > 0.62)
    _, kept = cut.split(tris[a], rim)
    tris = np.concatenate([tris[~a], kept])

    # and its folded edge along the door
    def fold(p):
        ahead = p[:, 2] - np.interp(p[:, 1], DOOR_EDGE[:, 1], DOOR_EDGE[:, 0])
        return np.min([ahead + 0.0005, 0.02 - ahead, np.abs(p[:, 0]) - 0.6, p[:, 1] - DOOR_EDGE[0, 1], DOOR_EDGE[-1, 1] - 0.004 - p[:, 1]], axis=0)

    a = (np.abs(tris[..., 0]).max(1) > 0.6) & (tris[..., 2].max(1) > -0.47) & (tris[..., 2].min(1) < -0.34) & (tris[..., 1].min(1) < 0.76)
    _, kept = cut.split(tris[a], fold)
    return np.concatenate([tris[~a], kept])


def sunk(dark):
    """The dark behind the shell's gaps, deeper beside the wings, whose own edges are dark already."""
    edges = [LineString(QUARTER_FRONT), LineString(TAIL_EDGE[:, :2]), LineString(DOOR_EDGE[:, :2])]
    v = dark.reshape(-1, 3).copy()
    near = np.min([distance(points(v[:, 2], v[:, 1]), e) for e in edges], axis=0) < 0.013
    near &= np.abs(v[:, 0]) > 0.6
    v[near, 0] -= np.sign(v[near, 0]) * 0.0025
    # under the bonnet's edge it stays up in the gap and drops only below the wing's panel
    edge = BONNET_EDGE[::-1]
    beyond = np.abs(v[:, 0]) - np.interp(v[:, 2], edge[:, 0], edge[:, 2])
    by = np.abs(v[:, 1] - np.interp(v[:, 2], edge[:, 0], edge[:, 1])) < 0.03
    by &= (v[:, 2] > edge[0, 0]) & (v[:, 2] < edge[-1, 0])
    v[:, 1] -= np.where(by, 0.018 * np.clip((beyond + 0.001) / 0.003, 0, 1), 0)
    return v.reshape(-1, 3, 3)


def without_bumper(tris):
    """Without the road car's front bumper."""
    front = tris[..., 2].max(1) > 0.2
    # (the bonnet without its turned-in lower edge: the grille goes on from there)
    over = lambda p: np.where((np.abs(p[:, 0]) < 0.3975) & (p[:, 2] > 0.57), BONNET_FOOT + 0.0006, JOIN_Y + 0.005)  # noqa: E731
    _, kept = cut.split(tris[front], lambda p: np.minimum(over(p) - p[:, 1], p[:, 2] - 0.2))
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
    inner = strip([r + (0, 0.0015, 0) for r in rows], ref)[:, ::-1]  # seen from the cabin
    k.add('interior', inner[inner.mean(1)[:, 0] < DUCT_OUT], True)
    disc = np.column_stack([np.full(len(z), 0.47), y, z])
    mid = np.broadcast_to(V([0.47, HUB_Y, hub]), disc[:-1].shape)
    k.add('trim', facing(np.stack([disc[:-1], disc[1:], mid], 1), (1, 0, 0)), True)
    k.add('interior', facing(np.stack([disc[:-1], disc[1:], mid], 1) - (0.006, 0, 0), (-1, 0, 0)), True)


def flare(k, rear):
    ring, opening = flare_outline(rear)

    def place(q):
        z = q[:, 0]
        return np.column_stack([flare_x(k, z, q[:, 1], rear), q[:, 1], z])

    skin = sheet(ring, place, (1, 0.2, 0), 0.01)
    k.add('body', skin, True)
    k.add('trim', sheet(ring, place, (1, 0.2, 0), 0.03)[:, ::-1] - (0.01, 0, 0), True)
    if rear:  # its gaps to the door, the hatch and the lamp are dark inside
        for edge, way in ((QUARTER_FRONT, (0, 0, 1)), (TAIL_EDGE[:, :2], (0, 0, -1))):
            end = place(dense(edge, 0.012))
            k.add('trim', strip([end, end - (0.03, 0, 0)], way), True)
        # one clean dark strip behind the gap to the lamp, over the shell's own ragged one
        gap = place(dense(TAIL_EDGE[:, :2], 0.012))
        k.add('trim', strip([gap + (-0.0055, 0, 0.004), gap + (-0.0055, 0, -0.0065)], (1, 0, 0)), True)
        rim = dense([tuple(TAIL_EDGE[-1, :2]), opening[0]], 0.012)
        full = arc((AXLE_R, HUB_Y), R_ARCH, 180 - np.degrees(np.arcsin((REAR_Y[1] + GAP - HUB_Y) / R_ARCH)), -np.degrees(np.arcsin((HUB_Y - LOW) / R_ARCH)))
        opening = full  # the arch's lip goes on down the sill's end
        # its foot is closed, dark towards the wheel
        wall = place(opening[(opening[:, 1] < 0.45) & (opening[:, 0] > AXLE_R)])
        k.add('trim', strip([wall - (0.012, 0, 0), wall * (0, 1, 1) + (0.62, 0, 0)], (0, 0, -1)), True)
        # the line along the door goes on to the arch
        z = np.linspace(-1.04, -1.637, 30)
        door = lambda up: np.column_stack([k.skin.x(z, crease_y(z) + up) + 0.0008, crease_y(z) + up, z])  # noqa: E731
        k.add('rubber', strip([door(0), door(CREASE)], (1, 0, 0)), True)
        zq = np.linspace(-1.654, -2.15, 60)
        line = lambda up: place(np.column_stack([zq, crease_y(zq) + up])) + (0.0006, 0, 0)  # noqa: E731
        k.add('rubber', strip([line(0), line(CREASE)], (1, 0, 0)), True)
    else:
        rear_edge = dense(np.concatenate([DOOR_EDGE[::-1, :2] + (0.0018, 0), [(SILL_Z + GAP, 0.258), (SILL_Z + GAP, LOW)]]), 0.012)
        end = place(rear_edge)
        k.add('trim', strip([end, end - (0.03, 0, 0)], (0, 0, -1)), True)
        k.add('trim', strip([end - (0.016, 0, -0.004), end - (0.016, 0, 0.016)], (1, 0, 0)), True)
        foot = place(dense([(SILL_Z + GAP, LOW), opening[0]], 0.012))
        k.add('body', strip([foot, foot - (0.1, 0, 0)], (0, -1, 0)), True)
        # the dark of the gap under the bonnet's edge
        top = WING_TOP[:, [2, 1, 0]]
        k.add('trim', strip([top - (0.001, 0.003, 0), top + (-0.001, 0.0045, 0)], (1, 0.3, 0)), True)
        side = place(dense(ring[: len(LAMP_EDGE)], 0.012))
        k.add('trim', strip([side, side - (0.03, 0, 0)], (0, 0, 1)), True)
        rim = dense([opening[-1], tuple(ring[0])], 0.012)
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


def crease_y(z):
    """Height of the dark line along the doors."""
    return 0.4875 - 0.0295 * (np.asarray(z, float) + 1.2)


def skirt_x(k, z, y):
    """The sill's outer face: a step out from the body, growing into the rear flare."""
    z, y = np.broadcast_arrays(np.asarray(z, float), np.asarray(y, float))
    out = k.skin.x(z.ravel(), np.full(z.size, 0.285)).reshape(z.shape) + 0.016
    t = ease((-1.68 - z) / 0.42)
    if (z < -1.68).any():
        rear = rear_x(k, np.minimum(z, -1.68).ravel(), y.ravel()).reshape(z.shape)
        out = np.where(z < -1.68, rear + 0.015 * (1 - t), out)
    return out - 0.004 * np.clip((0.2 - y) / 0.03, 0, 1) * (1 - t)


def skirts(k):
    part = np.unique(np.concatenate([np.linspace(0, 0.75, 44), np.linspace(0.75, 1, 24)]))
    start = SILL_Z - GAP
    end = lambda y: AXLE_R + np.sqrt(R_ARCH**2 - (HUB_Y - y) ** 2)  # noqa: E731  (each height ends on the arch)

    def row(y, back=0.0):
        z = start + (end(y) - start) * part
        return np.column_stack([skirt_x(k, z, np.full(len(z), y)) - back, np.full(len(z), y), z])

    top = row(0.262)
    top[:, 1] = sill_top(top[:, 2])
    rows = [top - (0.034, -0.001, 0), top - (0.007, 0, 0), top - (0.002, 0.002, 0), top - (0, 0.007, 0)]
    rows += [row(y) for y in np.linspace(0.24, LOW + 0.012, 6)] + [row(LOW + 0.006, 0.0025), row(LOW, 0.007)]
    rows.append(rows[-1] * (0, 1, 1) + (0.6, 0, 0))
    rows = V(rows)

    def ref(c):
        return np.column_stack([c[:, 0] - 0.7, (c[:, 1] - 0.225) * 1.5, np.zeros(len(c))])

    k.add('body', strip(rows, ref), True)
    wall = rows[3:-1, -1]
    k.add('trim', strip([wall - (0.012, 0, 0), wall * (0, 1, 1) + (0.62, 0, 0)], (0, 0, -1)), True)
    # dark behind the gaps: under the door, and between the wing and the sill
    zs = np.linspace(-0.3, -1.645, 40)
    x = k.skin.x(zs, np.full(40, 0.285)) - 0.012
    k.add('trim', strip([np.column_stack([x, np.full(40, y), zs]) for y in (0.2, 0.33)], (1, 0, 0)), True)
    x0 = float(skirt_x(k, SILL_Z, 0.22)) - 0.025
    k.add('trim', strip([V([(x0, y, SILL_Z + d) for y in (LOW, 0.256)]) for d in (-0.02, 0.02)], (1, 0, 0)), True)
    # the jacking points: a dark socket with its pin
    for zj, y in ((-0.588, 0.223), (-1.95, 0.228)):
        for r, up, m in ((0.0145, 0.0012, 'gloss'), (0.0065, 0.0022, 'satin')):
            place = lambda q, up=up: np.column_stack([skirt_x(k, q[:, 0], q[:, 1]) + up, q[:, 1], q[:, 0]])  # noqa: E731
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
BAND = 0.352  # the openings' part ends here, the ribbed part starts

# One line runs round the grille, equally wide from the lamp to the bumper's middle: the grille's outline is the bumper's and the
# lamp strip's own, LINE away, and all three end at the same depth, so that it looks as wide from every side.
LINE = 0.0063
GRILLE_Y = 0.468  # the bumper's edge under the grille
STRIP_END = 0.3995  # the strip under the lamp starts here


CORNER = 0.012  # radius of the bumper's corner beside the grille, in outline and in depth


def rounded(poly, out, into):
    """An outline with its corners rounded: `out` = radius of those that stick out, `into` = of the others."""
    return poly.buffer(-out, 24).buffer(out + into, 24).buffer(-into, 24)


BELOW = rounded(Polygon([(-1, 0), (1, 0), (1, JOIN_Y - GAP), (0.3985, JOIN_Y - GAP), (0.391, GRILLE_Y), (-0.391, GRILLE_Y), (-0.3985, JOIN_Y - GAP), (-1, JOIN_Y - GAP)]), CORNER, 0.014)
APRON_EDGE = V([p for p in BELOW.exterior.coords if 0 <= p[0] < 0.9 and p[1] > 0.4])
APRON_EDGE = np.concatenate([[(0, GRILLE_Y)], APRON_EDGE[np.argsort(APRON_EDGE[:, 0])], [(1, JOIN_Y - GAP)]])


def apron_top(x):
    """The bumper's upper edge: level, dropping round the grille."""
    return np.interp(np.abs(x), *APRON_EDGE.T)


def apron_shoulder(k, p):
    """The bumper's face `p` rounded off over its upper edge, back to the grille, the strip under the lamp and the wing."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    wing = np.linspace(0.438, 0.2, 60)
    lamp = LAMP + (0, 0.0038)
    line = LineString(np.concatenate([lamp, np.column_stack([seam_x(k, wing), wing])]))
    near = V([line.interpolate(line.project(Point(a, b))).coords[0] for a, b in zip(x, z)])
    front = grille_at(0)(np.column_stack([np.minimum(x, STRIP_END), y]))[:, 2]
    front += (np.interp(x, *lamp.T) - front) * ease((x - STRIP_END + 0.01) / 0.02)
    side = ease((x - 0.42) / 0.08)
    move = np.column_stack([(near[:, 0] - x) * side, (front - z) * (1 - side) + (near[:, 1] - z) * side])
    far = np.linalg.norm(move, axis=1)
    move *= (np.maximum(far - 0.0045, 0) / np.maximum(far, 1e-9) * (move[:, 1] < 0))[:, None]
    reach = CORNER + 0.002 + 0.004 * ease((0.375 - x) / 0.03) + 0.01 * ease((x - 0.42) / 0.05)
    t = np.clip(1 - distance(points(x, y), LineString(APRON_EDGE)) / reach, 0, 1)
    move *= (1 - np.sqrt(1 - t**2.5))[:, None]
    return np.column_stack([(x + move[:, 0]) * np.sign(p[:, 0] + 1e-12), y, z + move[:, 1]])


def apron(k):
    def place(q):
        return apron_place(q / (K, 1))

    def ref(c):
        return np.column_stack([c[:, 0], np.zeros(len(c)), np.full(len(c), 0.45)])

    cx, c0, c1 = COOLER
    cooler = round_rect(-u_of(cx) * K, u_of(cx) * K, c0, c1, 0.02)
    ducts = [round_rect(min(s * u_of(x0), s * u_of(x1)) * K, max(s * u_of(x0), s * u_of(x1)) * K, *DUCT_Y, 0.012) for s in (1, -1) for x0, x1 in DUCTS]
    k.add('body', sheet(V([(-K, LOW), (K, LOW), (K, BAND), (-K, BAND)]), place, ref, 0.0105, [cooler, *ducts]))
    # the ribbed part in even rows, so that its edges are straight
    ur = u_of(0.278, 0.42)
    half = np.unique(np.concatenate([np.linspace(0, 1, 54), np.linspace(ur - 0.004, ur + 0.004, 5), np.linspace(0.94, 0.957, 5)]))
    # beside the grille the columns fan out along the edge, which climbs there almost upright
    a, b = 0.33, 0.48
    line = LineString([(a, GRILLE_Y), *APRON_EDGE[(APRON_EDGE[:, 0] > a) & (APRON_EDGE[:, 0] < b)], (b, JOIN_Y - GAP)])
    along = np.linspace(0, 1, 60)
    fan = V([line.interpolate(t, True).coords[0] for t in along])
    at = V([(u_of(x, y), u_of(a + (b - a) * t, 0.45)) for (x, y), t in zip(fan, along)])
    low, high = half[half < at[0].min() - 0.004], half[half > at[-1].max() + 0.004]
    foot, u, top = np.concatenate([low, at[:, 1], high]), np.concatenate([low, at[:, 0], high]), np.concatenate([low * 0 + GRILLE_Y, fan[:, 1], high * 0 + JOIN_Y - GAP])
    foot, u, top = (np.concatenate([way * v[:0:-1], v]) for v, way in ((foot, -1), (u, -1), (top, 1)))
    ys = [BAND, 0.366, 0.38, 0.392, 0.401, 0.405, 0.421, 0.425, 0.43, 0.434, 0.446, 0.45]
    rows = [apron_place(np.column_stack([foot, np.full(len(u), y)])) for y in ys]
    rows += [apron_shoulder(k, apron_place(np.column_stack([foot + (u - foot) * t, 0.45 + (top - 0.45) * t]))) for t in 1 - (1 - np.linspace(0, 1, 15)[1:]) ** 1.5]
    # (wound as the grid runs: round the grille its faces look every way)
    r = np.array(rows)
    a, b, c, d = r[:-1, :-1], r[1:, :-1], r[1:, 1:], r[:-1, 1:]
    k.add('body', np.concatenate([np.stack([a, c, b], 2), np.stack([a, d, c], 2)]).reshape(-1, 3, 3))
    # the two parts' join, closed from behind
    k.add('body', strip([apron_place(np.column_stack([u, np.full(len(u), y)]), -0.0006) for y in (BAND - 0.004, BAND + 0.004)], ref))
    # its upper edge turns in, painted up to the lamp and the wing, dark inside the line that is left
    edge = rows[-1]
    into = -np.column_stack([edge[:, 0], np.zeros(len(edge)), edge[:, 2] + 0.2])
    into /= np.linalg.norm(into, axis=1, keepdims=True)
    into += (V([0, 0, -1]) - into) * (1 - ease((np.abs(edge[:, 0]) - 0.42) / 0.08))[:, None]  # straight back round the grille
    z = np.linspace(0.438, 0.2, 60)
    line = LineString(np.concatenate([LAMP, np.column_stack([seam_x(k, z), z])]))
    near = V([line.interpolate(line.project(Point(abs(x), z))).coords[0] for x, _, z in edge])
    gap = np.column_stack([near[:, 0] * np.sign(edge[:, 0] + 1e-12) - edge[:, 0], np.zeros(len(edge)), near[:, 1] - edge[:, 2]])
    beside = ease((np.abs(edge[:, 0]) - 0.42) / 0.08)
    deep = 0.004 + np.maximum(np.linalg.norm(gap, axis=1) - 0.0075, 0) * beside
    way = into * 0.01 + gap * beside[:, None]
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    lip = lambda t: edge + way * (deep * t)[:, None] + V([0, 1, 0]) * (0.0022 * np.sin(t * np.pi / 2) * np.clip(deep / 0.02, 0, 1))[:, None]  # noqa: E731
    k.add('body', strip([lip(t) for t in (0, 0.15, 0.35, 0.65, 1)], (0, 1, 0)))
    inner = lip(1)
    wall = edge + into * 0.05 * (1 - beside)[:, None] + (inner - edge + way * 0.024) * beside[:, None]
    rise = np.where(np.abs(edge[:, 0]) < 0.6, 0.035, 0.008)[:, None]
    a, b, c = inner, inner + way * 0.004 - (0, 0.004, 0), wall - (0, 0.004, 0)
    k.add('trim', strip([a, b, c], (0, 1, 0)))
    k.add('trim', strip([c, c + (0, 0.004, 0) + rise * (0, 1, 0)], lambda c: c + (0, 0, 0.2)))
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
    p, r = smooth(LAMP, 0.008), 0.004
    x = np.concatenate([STRIP_END + r * (1 - np.cos(np.linspace(0, np.pi / 2, 7))), p[p[:, 0] > STRIP_END + 0.007, 0]])
    p = np.column_stack([x, np.interp(x, *p.T)])
    n = np.gradient(p, axis=0)
    n = np.column_stack([-n[:, 1], n[:, 0]])
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    n[:, 0] *= ease((x - STRIP_END) / 0.05)  # its end runs straight back
    n = np.column_stack([n[:, 0], np.zeros(len(n)), n[:, 1]])
    turn = r - np.sqrt(np.maximum(r**2 - np.maximum(STRIP_END + r - x, 0) ** 2, 0))  # its corners are round, as the bumper's below it
    low, high = JOIN_Y - GAP + LINE + turn, 0.541 - turn
    row = lambda t, out: np.column_stack([p[:, 0], low + (high - low) * t, p[:, 1]]) + n * out  # noqa: E731
    rows = [row(t, out) for t, out in ((0, 0.001), (0.05, 0.0026), (0.14, 0.0036), (0.22, 0.0038), (0.85, 0.0034), (0.94, 0.0026), (1, 0.001))]
    k.add('body', strip(rows, lambda c: np.column_stack([np.maximum(c[:, 0] - 0.42, 0) * 2, np.zeros(len(c)), c[:, 2]])), True)
    ring = np.concatenate([rows[-1][::-1], V([q[0] for q in rows[-2:0:-1]]), rows[0]])
    back = lambda deep: ring - np.concatenate([n[::-1], np.repeat(n[:1], len(rows) - 2, 0), n]) * deep  # noqa: E731
    m = V([0.55, 0.53, 0.55])
    k.add('body', strip([ring, back(0.004)], lambda c: (c - m) * (0.3, 1, 0)), True)
    k.add('trim', strip([back(0.004), back(0.014)], lambda c: (c - m) * (0.3, 1, 0)), True)


def splitter(k):
    """The black lip under the bumper's silver one."""
    u = np.linspace(0, 1, 90)
    lip = apron_place(np.column_stack([u, np.full(90, LOW + 0.001)]), 0.008)[:, [0, 2]]
    lip[0, 0] = 0
    half = np.concatenate([lip, [(lip[-1, 0] - 0.05, lip[-1, 1])], [(0.5, 0.3)], [(0.5, 0.45)], [(0, 0.45)]])
    ring = np.concatenate([half, (half * (-1, 1))[::-1][1:-1]])
    k.add('trim', prism(ring, LOW - 0.048, LOW + 0.002, 'y'))


# --- side repeater and the tailgate's lock ----------------------------------------------------------------------


BONNET_FRONT = V([(0, 0.6169), (0.027, 0.6165), (0.073, 0.616), (0.132, 0.6148), (0.195, 0.6128), (0.261, 0.6092), (0.327, 0.6033), (0.394, 0.5963)])  # x, z of its lower front edge
BONNET_FOOT = 0.5336  # and its height


def grille_at(back):
    """Puts points `back` behind the bonnet's front, which runs on down through the grille."""
    return lambda q: np.column_stack([q[:, 0], q[:, 1], np.interp(np.abs(q[:, 0]), *BONNET_FRONT.T) + (BONNET_FOOT - q[:, 1]) * 0.26 - back])


def grille(k):
    """The grille, the lower end of the bonnet: painted in one with it, two slots round a bright bar. One gap runs from the lamp
    down along the strip under it and the bumper's corner, and on under the grille."""
    on = grille_at
    behind = V([(-0.408, GRILLE_Y - 0.004), (0.408, GRILLE_Y - 0.004), (0.408, 0.545), (-0.408, 0.545)])
    k.add('gloss', sheet(behind, on(0.024), (0, 0, 1), 0.03))
    strips = [rounded(Polygon([(s * STRIP_END, JOIN_Y - GAP + LINE), (s, JOIN_Y - GAP + LINE), (s, 0.7), (s * STRIP_END, 0.7)]), 0.004, 0) for s in (1, -1)]
    around = BELOW.union(strips[0]).union(strips[1]).buffer(LINE, 24)
    ring = Polygon([(-0.41, 0.4), (0.41, 0.4), (0.41, BONNET_FOOT + 0.001), (-0.41, BONNET_FOOT + 0.001)]).difference(around)
    # its ends run on straight from the bonnet's, past the opening between the corners of the other two
    side = STRIP_END - LINE
    ring = ring.intersection(Polygon([(-side, 1), (-side, 0.5178), (-side + 0.0204, 0.4), (side - 0.0204, 0.4), (side, 0.5178), (side, 1)]))
    ring = V(ring.buffer(-0.007, 24).buffer(0.007, 24).union(ring.intersection(Polygon([(-1, 0.525), (1, 0.525), (1, 1), (-1, 1)]))).simplify(0.0001).exterior.coords)[:-1]
    hole = round_rect(-0.345, 0.345, 0.4865, 0.5235, 0.009)
    face = on(0.0002)
    k.add('body', sheet(ring, face, (0, 0, 1), 0.01, [hole]))
    for r, sign in ((dense(ring, 0.01, True), 1), (dense(hole, 0.01, True), -1)):
        a = face(r)
        m = a.mean(0)
        out = lambda c, m=m, sign=sign: sign * (c - m) * (0.1, 1, 0)  # noqa: E731
        k.add('body', strip([a, a - (0, 0, 0.004 if sign > 0 else 0.014)], out, True))
        if sign > 0:
            k.add('trim', strip([a - (0, 0, 0.004), a - (0, 0, 0.016)], out, True))
    bar = on(0.002)(np.column_stack([np.linspace(-0.345, 0.345, 60), np.full(60, 0.505)]))
    k.add('satin', tube(bar, 0.0042, ref=(0, 1, 0), sides=8))


def tail_side(lens):
    """The tail lamp's run along the car's side, forward of its rooms: its outline from height y0 to y1 and the surface there."""
    from lamps import SIDE, Lens

    side = cut.Heights(lens, 2, 1, 0, (-2.93, 0.54), (-2.77, 0.715))
    glass = Lens(lens, -1)
    # (a smooth line: the lens's own edge has a dent there)
    ys = np.linspace(0.65, 0.7095, 30)
    ys = np.concatenate([np.linspace(0.546, 0.61, 30), ys])
    corner = np.polyfit(ys, glass.z(np.interp(ys, [SIDE[0][1], SIDE[1][1]], [SIDE[0][0], SIDE[1][0]]), ys), 3)

    def outline(y0, y1, back=0.001, front=0.0035):
        y = np.linspace(y0, y1, 40)
        a = np.column_stack([np.polyval(corner, y) - back, y])
        b = np.column_stack([np.interp(-y, -TAIL_EDGE[:, 1], TAIL_EDGE[:, 0]) - front, y])
        return np.concatenate([a, b[::-1]])

    def at(up):
        # towards the wing it runs straight to the gap: the lens's own folded edge there is ragged
        def on(q):
            zf, xf = (np.interp(-q[:, 1], -TAIL_EDGE[:, 1], TAIL_EDGE[:, i]) for i in (0, 2))
            behind = np.clip((zf - q[:, 0]) / 0.03, 0, 1)
            far = side(np.minimum(q[:, 0], zf - 0.03), q[:, 1])
            near = side(q[:, 0], q[:, 1])
            x = np.where(behind < 1, xf - 0.0025 + (far - xf + 0.0025) * behind, near)
            return np.column_stack([x + up, q[:, 1], q[:, 0]])

        return on

    return outline, at


def side_panel(lens, y0, y1):
    """One of the glasses there: (`up` -> its points that far out of the surface, faces)."""
    outline, at = tail_side(lens)
    ring = round_poly(outline(y0, y1, -0.0005, 0.0075), 0.003)
    corners = sheet(ring, lambda q: np.column_stack([np.zeros(len(q)), q[:, 1], q[:, 0]]), (1, 0, 0), 0.008)
    q = corners.reshape(-1, 3)[:, [2, 1]]
    return (lambda up: at(up)(q)), np.arange(len(q)).reshape(-1, 3)


def lamp_side(k, lens):
    """The tail lamp's black housing along the car's side (its glass: lamps.py)."""
    outline, at = tail_side(lens)
    k.add('gloss', sheet(outline(0.546, 0.7095), at(-0.0004), (1, 0, 0), 0.006), True)


# --- rear bumper ------------------------------------------------------------------------------------------------

# (x, z) of the car's left half from the centre of the back round to the wheel arch: as wide as the flares
REAR_PLAN = [(0, -3.05), (0.3, -3.047), (0.55, -3.03), (0.68, -3.002), (0.755, -2.966), (0.806, -2.915), (0.836, -2.855), (0.851, -2.79), (0.858, -2.73), (0.861, -2.67)]
REAR_Y = (0.228, 0.536)  # its bottom and top
# how far each height stands out: a rolled top edge, two ribs, the face tucked in towards the road with a soft ridge low down
REAR_OFF = ([0.228, 0.236, 0.262, 0.285, 0.305, 0.32, 0.345, 0.4, 0.448, 0.455, 0.468, 0.474, 0.48, 0.486, 0.512, 0.52, 0.527, 0.5325, 0.536], [-0.052, -0.044, -0.038, -0.03, -0.022, -0.022, -0.03, -0.018, -0.008, -0.002, -0.002, -0.008, -0.008, 0.0, 0.0, -0.0012, -0.004, -0.0085, -0.014])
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
    knots = np.unique(np.concatenate([REAR_OFF[0], [pc[0], pc[0] + 0.004, pc[1] - 0.004, pc[1]]]))
    even = np.linspace(*REAR_Y, 34)
    ys = np.unique(np.concatenate([knots, even[np.abs(even[:, None] - knots).min(1) > 0.004]]))  # no sliver rows: their normals dent the paint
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
            roll = roll * ease((-2.76 - z) / 0.2)
        d = roll - 0.008 * ((a < s_plate - 0.001) & (y > pc[0] + 0.001) & (y < pc[1] - 0.001))
        px_, py_, pr = PIPE
        notch = py_ + np.sqrt(np.maximum((pr + 0.016) ** 2 - (x - px_) ** 2, 0)) * (np.abs(x - px_) < pr + 0.016)
        rows.append(np.column_stack([x + n[:, 0] * d, np.maximum(y, np.where(notch > py_, notch, 0)), z + n[:, 1] * d]))
    rows = V(rows)
    out = lambda c: np.column_stack([c[:, 0], np.zeros(len(c)), c[:, 2] + 2.6])  # noqa: E731
    k.add('body', strip(rows, out))
    # its top and bottom turn in to the body, and the ends into the arches
    for edge, dy, ref in ((rows[-1], 0.016, (0, 1, 0)), (rows[0], 0.012, (0, -1, 0))):
        # drawn in towards the middle of the car: a set distance would fold over itself round the corners
        far = 0.13 if dy == 0.016 else 0.075
        at = lambda t, edge=edge, far=far, dy=dy: np.column_stack([edge[:, 0] * (1 - t * far / 0.861), edge[:, 1] + dy * np.sqrt(t), edge[:, 2] + t * far * (-2.67 - edge[:, 2]) / 0.38])  # noqa: E731
        turned = [at(t) for t in (0, 0.03, 0.1, 0.3, 0.6, 1)]
        for a, clear in zip(turned[1:], (0.004, 0.007, 0.018, 0.035, 0.05)):  # out of the wheel's room
            a[:, 2] = np.minimum(a[:, 2], AXLE_R - np.sqrt(np.maximum((R_ARCH + clear) ** 2 - (a[:, 1] - HUB_Y) ** 2, 0)))
        k.add('body', strip(turned, ref))
    for col, side in ((rows[:, -1], 1), (rows[:, 0], -1)):
        k.add('body', strip([col, col - (0.014 * side, 0, 0)], (0, 0, 1)))
        k.add('trim', strip([col - (0.014 * side, 0, 0), col - (0.07 * side, 0, 0)], (0, 0, 1)))  # dark where it meets the well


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

    k.add('trim', sheet(ring, on(0.004), (0, 1, 0), 0.016, [hole]))
    r, h = dense(ring, 0.01, True), dense(hole, 0.01, True)
    mid = on(0)(r).mean(0)
    k.add('trim', strip([on(0.004)(r), on(-0.001)(r)], lambda c: (c - mid) * (1, 0.1, 1), True))
    under = round_poly(inset([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], 0.004), 0.012)  # reaches under the frame
    k.add('trim', sheet(under, on(0.0024), (0, 1, 0), 0.009))
    x = np.linspace(x0 + 0.012, x1 - 0.012, 7)
    for z in np.linspace(z0 + 0.032, z1 - 0.026, n):
        blade = [(0.013, 0.003), (0.008, 0.007), (0.0, 0.0098), (-0.009, 0.011)]
        rows = V([np.column_stack([x, k.skin.y(x, np.full(7, z + dz)) + dy, np.full(7, z + dz)]) for dz, dy in blade])
        k.add('gloss', np.concatenate([strip(rows, (0, 1, 0.3)), strip(rows - (0, 0.0014, 0), (0, -1, 0))]))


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


def bulkhead(k):
    """A plain wall and floor behind the seats, over the lamps' backs: the cabin is another car's and ends short of this tail."""
    for x0, x1, z0, z1 in ((-0.62, 0.62, -2.64, -2.63),):
        k.add('interior', box((x0, 0.3, z0), (x1, 0.79, z1)))
    k.add('interior', box((-0.62, 0.785, -2.8), (0.62, 0.795, -2.63)))
    k.add('interior', box((-0.62, 0.3, -2.64), (0.62, 0.31, -1.8)))


def backing(k):
    """Paint just under the front fold of the bonnet's bulge, where the model's panels don't quite meet."""
    at = lambda q: np.column_stack([q[:, 0], k.skin.y(q[:, 0], q[:, 1]) - 0.0015, q[:, 1]])  # noqa: E731
    k.add('body', sheet(V([(-0.34, 0.47), (0.03, 0.47), (0.03, 0.55), (-0.34, 0.55)]), at, (0, 1, 0), 0.02))


def build(skin, parts):
    k = Kit(skin)
    k.quarter = None
    for rear in (False, True):
        flare(k, rear)
    for f in (skirts, apron, lamp_strip, radiator, splitter, roof_scoop, wing, grille, rear_bumper, tailpipe, bonnet_pins, repeater, lock, bulkhead, backing):
        f(k)
    lens = np.asarray(parts['tail_lens'], float)
    lamp_side(k, lens[lens[..., 0].mean(1) > 0])
    louvres(k, 0.45, 0.56, 0.15, 0.39, 7)
    return k.out
