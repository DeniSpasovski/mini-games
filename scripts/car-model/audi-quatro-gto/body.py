"""
Audi Quattro GTO bodywork as signed-distance volumes (../norma-m20-fc/sdfkit.py), shaped to published dimensions and to
photos of the real car (looked at and measured, never shipped).

Drawing frame: x = left, y = up from the ground, z = forward with z = 0 at the FRONT AXLE (build.py shifts the result so
the game's z = 0 is the centre of mass). Overall: nose z 0.87 .. tail -3.61 = 4.48 m, 2.0 m wide, 1.22 m high,
wheelbase 2.537 m.

`shell_ops` = the closed outer skin with its paint and the panes marked GLASS; `body_ops` = the same with every opening
cut (cabin, window openings, wheel wells, intakes). build.py takes the panes from the first and the rest from the second.
Paint colours (RED, GREY, CHAR) are cut exactly in the mesh like every other part border.
"""

import numpy as np

from sdfkit import inter, lin, prof, slab, smax, smin

# Labels of the faces (index into SHELL in build.py).
BODY, DARK, CABIN, RED, GREY, CHAR, BLACK, GLASS, LAMP, LAMP_BOX, TAIL, TAIL_BOX, VENT, FRAME = range(14)
# The body carries the borders of two liveries at once: a label from TWO on is a colour of the first one (PAINTS) under a
# colour of the second (BARS; its white is the plain label).
PAINTS = (BODY, RED, GREY, CHAR)
BARS = ('yellow', 'black', 'grey', 'red')
TWO = 14


def second(bar):
    """What a paint op with colour `bar` of the second livery (0 = white, then BARS) makes of every label (sdfkit: an array instead of a label)."""
    out = np.arange(TWO + len(PAINTS) * len(BARS), dtype=np.uint8)
    for i, paint in enumerate(PAINTS):
        of = [paint, *range(TWO + i, len(out), len(PAINTS))]
        out[of] = of[bar]
    return out

SMOOTH = ('body', 'blackpanel')  # parts that take their shading from the exact skin (shell_normals.py)
RELAX = True  # and whose triangles are evened out along it



def bend_from(part, p):
    """
    Degrees between a vertex's own normal and the faces beside it from which the faces decide its shading (points in the
    drawing frame): early on the panels, which end in creases, late on the round edges of the bumpers and the wing.
    """
    round_ = ((p[:, 2] > 0.3) & (p[:, 1] < BUMPER_TOP + 0.01)) | (p[:, 2] < -2.9)
    return np.where(round_ & (part != 'blackpanel'), np.where(p[:, 2] > 0.3, 25.0, 12.0), 3.0)


WHEELBASE = 2.537
WHEEL_R = 0.31
FRONT_HUB = (0.0, WHEEL_R)
REAR_HUB = (-WHEELBASE, WHEEL_R)
NOSE = 0.87
TAIL_Z = -3.61


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


# --- lower body --------------------------------------------------------------------------------------------------
# Half width at mid height: wide box flares over the wheels, the doors sunk between them.
half_w = prof(
    (0.8, 0.86), (0.66, 0.885), (0.5, 0.93), (0.33, 0.965), (0.12, 0.982), (-0.3, 0.984), (-0.46, 0.974), (-0.62, 0.93),
    (-0.8, 0.897), (-1.2, 0.888), (-1.6, 0.89), (-1.85, 0.915), (-2.1, 0.965), (-2.3, 0.984), (-2.75, 0.986),
    (-3.1, 0.976), (-3.4, 0.95), (-3.6, 0.92),
)  # fmt: skip
# Height on the centre line: bonnet, belt line under the cabin, boot lid.
mid_top = prof(
    (0.82, 0.616), (0.72, 0.632), (0.5, 0.665), (0.25, 0.7), (0.0, 0.73), (-0.25, 0.757), (-0.45, 0.772), (-0.7, 0.765),
    (-1.5, 0.76), (-2.5, 0.77), (-2.9, 0.795), (-3.2, 0.808), (-3.4, 0.808), (-3.56, 0.8),
)  # fmt: skip
# Height of the outer edge (top of the wings), and the half width where the slope down to it starts.
edge_top = prof(
    (0.82, 0.616), (0.66, 0.6215), (0.45, 0.637), (0.25, 0.66), (0.0, 0.688), (-0.3, 0.694), (-0.7, 0.69), (-1.2, 0.69),
    (-1.7, 0.7), (-2.2, 0.722), (-2.6, 0.735), (-3.0, 0.738), (-3.4, 0.728), (-3.56, 0.715),
)  # fmt: skip
edge_from = prof((0.8, 0.5), (0.3, 0.55), (-0.3, 0.6), (-0.6, 0.72), (-2.4, 0.74), (-2.9, 0.7), (-3.5, 0.68))


def side_w(y, z):
    """Half width at a height: tumblehome above the wheels, a shallow tuck below the waist of the doors."""
    w = half_w(z)
    up = np.clip((y - 0.44) / 0.27, 0, 1.4)
    return w - 0.032 * up**2


def top_y(ax, z):
    """Bonnet, then the shoulder of the wings: a nearly straight fall, hollowed a little next to the bonnet."""
    a, e, m = edge_from(z), edge_top(z), mid_top(z)
    crown = 0.022 * np.clip(ax / np.maximum(a, 0.1), 0, 1) ** 2 * smooth((z + 0.6) / 0.4) * (1 - 0.8 * smooth(z / 0.75))
    t = np.clip((ax - a) / np.maximum(half_w(z) - a, 0.05), 0, 1)
    hollow = 0.012 * np.sin(np.pi * np.clip(t * 1.25, 0, 1)) ** 2 * (1 - smooth(z / 0.75))
    return (m - crown) + (e - m + crown) * (0.6 * t + 0.4 * smooth(t)) - hollow


def nose_z(ax, y):
    """The lamp and grille band: leans back a little and sweeps round to the wings."""
    return 0.812 - 0.17 * (y - 0.45) - 0.1 * (ax / 0.86) ** 3


def tail_z(ax, y):
    lean = lin((0.45, -3.55), (0.7, -3.535), (0.75, -3.545), (0.81, -3.565))(y)
    return lean + 0.07 * (ax / 0.93) ** 4


def front_face(g):
    """Sides and nose, with the soft corner between them."""
    ax = np.abs(g.X)
    return smax(ax - side_w(g.Y, g.Z), g.Z - nose_z(ax, g.Y) - 0.006, 0.05)


def lower(g):
    ax = np.abs(g.X)
    bottom = lin((0.8, 0.1), (-2.8, 0.1), (-3.5, 0.22))(g.Z)
    # The bonnet's front edge stands a little proud of the lamps and the black panel; the corners of the wings are softer.
    d = smax(front_face(g), (g.Y - top_y(ax, g.Z)) * 0.95, 0.032 - 0.018 * smooth((g.Z - 0.6) / 0.08))
    return inter(0.03, d, tail_z(ax, g.Y) - g.Z, bottom - g.Y)


# --- bumpers and sills -------------------------------------------------------------------------------------------
BUMPER_TOP = 0.447


def bumper_plan(ax, depth, n, half):
    u = np.clip(ax / half, 0, 1)
    return depth * (1 - (1 - u**n) ** (1 / n))


def bumper_front(ax, y):
    lean = lin((0.05, 0.0), (0.12, 0.004), (0.3, 0.0), (0.46, -0.014))(y)
    return NOSE + lean - bumper_plan(ax, 0.5, 3.4, 1.0)


def bumper(g):
    ax = np.abs(g.X)
    w = np.where(g.Z > 0.36, 0.996, 0.99)
    return inter(0.02, g.Z - bumper_front(ax, g.Y), ax - w, g.Y - BUMPER_TOP, 0.055 - g.Y, 0.3 - g.Z)


def bumper_recess(g):
    """The middle of the bumper is set back between the corner blocks: soft at the top, a shelf below, posts between the
    openings."""
    ax = np.abs(g.X)
    depth = 0.012 + 0.063 * smooth((0.33 - g.Y) / 0.035)
    return np.maximum(rounded_box(ax, g.Y, -0.5, 0.818, 0.094, 0.33, 0.03), bumper_front(ax, g.Y) - depth - g.Z)


sill_w = lin((0.05, 0.988), (0.088, 0.988), (0.098, 0.974), (0.135, 0.93), (0.175, 0.9), (0.2, 0.89))


def sill(g):
    ax = np.abs(g.X)
    return inter(0.006, ax - sill_w(g.Y), 0.05 - g.Y, g.Y - 0.185, slab(g.Z, -2.21, -0.31 - 0.35 * (g.Y - 0.05)))


def rear_bumper(g):
    ax = np.abs(g.X)
    back = TAIL_Z + bumper_plan(ax, 0.3, 3.2, 0.985)
    low = lin((-2.86, 0.09), (-3.2, 0.15), (-3.6, 0.215))(g.Z)
    d = inter(0.034, back - g.Z, ax - half_w(g.Z) - 0.001, low - g.Y, g.Z + 2.8)
    return smax(d, g.Y - 0.448, 0.004 + 0.026 * smooth((-3.3 - g.Z) / 0.2))  # flush with the wing at the side, a shelf behind


PAD = (0.235, 0.5, -0.27, 0.12)  # |x| from .. to, z from .. to
LOUVRES = np.linspace(-0.24, 0.09, 10)


def bonnet_pads(g):
    """The raised plates beside the number that carry the louvres."""
    return 0.008 * smooth(-rounded_box(np.abs(g.X), g.Z, *PAD, 0.03) / 0.01) * (g.Y > 0.55)


def louvre_slots(g):
    """The opening in each plate (hard.py lays the blades over it)."""
    ax = np.abs(g.X)
    return np.maximum(rounded_box(ax, g.Z, PAD[0] + 0.022, PAD[1] - 0.022, LOUVRES[0], LOUVRES[-1], 0.006), 0.55 - g.Y)


def arch_lips(g):
    """A rolled lip round each wheel opening."""
    ax = np.abs(g.X)
    d = np.minimum(np.hypot(g.Z - FRONT_HUB[0], g.Y - WHEEL_R), np.hypot(g.Z - REAR_HUB[0], g.Y - WHEEL_R)) - 0.342
    return 0.005 * smooth((0.026 - d) / 0.012) * smooth((ax - 0.86) / 0.03)


# --- panel gaps --------------------------------------------------------------------------------------------------
SPLIT_Y = 0.4555  # the lower panels part from the upper ones at this height, all round
BOOT_X = 0.537  # the boot lid's edge (between the lamps); the rear bumper's joint carries it on down
door_front = prof((0.18, -0.545), (0.6, -0.556), (0.69, -0.572), (0.735, -0.595), (0.775, -0.628))  # z over height
bonnet_edge = prof((0.74, 0.655), (0.2, 0.665), (-0.2, 0.66), (-0.36, 0.642))  # |x| over z
# Cross-section of a gap: (distance from its middle, depth). Rolled edges, then straight walls.
GAP = ((0.0019, 0.009), (0.0022, 0.0024), (0.0025, 0.0014), (0.003, 0.0006), (0.0036, 0.00015), (0.0042, 0.0))
GAP_DARK = 0.0022  # inside this distance the walls and the floor are black


def seams(g):
    """Every gap between two panels: (signed distance from its middle, how much of it is there: 0 .. 1, half the extra width)."""
    ax = np.abs(g.X)

    def on(*ways):  # each: metres inside a limit; a gap runs out over 4 mm
        out = 1.0
        for w in ways:
            out = np.minimum(out, np.clip(w / 0.004, 0, 1))
        return out

    frames = np.maximum(panes(g, 0.016), 0.76 - g.Y)
    side = ax - 0.703  # not the cabin's inner walls
    boot = 0.003 * np.clip((BOOT_X + 0.005 - ax) / 0.002, 0, 1) * (g.Z < -3)  # the lid shuts over the bumper with a wide gap
    return [
        (g.Z - door_front(g.Y), on(side, g.Y - 0.186, 0.785 - g.Y, frames), 0),
        (g.Z + 1.525, on(side, g.Y - 0.186, frames), 0),
        # the foot of the front wing, behind the intake, and round the tail over the bumper
        (g.Y - SPLIT_Y, on(-np.minimum(inter(0, 0.8 - ax, slab(g.Z, -0.549, -0.25)), np.maximum(g.Z + 2.6, np.minimum(0.8 - ax, g.Z + 3.2)))), boot),
        (g.Y - 0.404, on(side, DUCT[1] + 0.004 - g.Z, g.Z + 2.4), 0),  # from the side intake to the wheel arch
        (ax - BOOT_X, on(g.Y - SPLIT_Y + 0.004, -2.7 - g.Z, frames, rear_wing(g) - 0.004), 0.0015),
        (ax - BOOT_X, on(SPLIT_Y + 0.004 - g.Y, -3.48 - g.Z), 0),
        (ax - bonnet_edge(g.Z), on(g.Y - LAMP_Y[1], 0.8 - g.Y, g.Z + 0.6, frames, np.hypot(g.Z, g.Y - WHEEL_R) - 0.355), 0),
    ]


def gap_depth(g):
    """How far the skin is let in at every point."""
    out = np.zeros(g.shape, np.float32)
    for s, there, wide in seams(g):
        out = np.maximum(out, np.interp(np.abs(s) - wide, *zip(*GAP)) * there)
    return out


def near_gap(g, reach=0.006):
    return np.any([(np.abs(s) - wide < reach) & (there > 0) for s, there, wide in seams(g)], 0)


# --- cabin -------------------------------------------------------------------------------------------------------
roof_y = prof(
    (-0.1, 0.6), (-0.24, 0.7), (-0.34, 0.758), (-0.5, 0.858), (-0.7, 0.979), (-0.88, 1.08), (-1.0, 1.141), (-1.1, 1.181), (-1.2, 1.203),
    (-1.4, 1.218), (-1.65, 1.222), (-1.9, 1.217), (-2.1, 1.202), (-2.24, 1.176), (-2.4, 1.112), (-2.6, 1.005), (-2.8, 0.893),
    (-2.95, 0.808), (-3.05, 0.75), (-3.25, 0.6),
)  # fmt: skip
cabin_base = prof(
    (-0.36, 0.67), (-0.6, 0.735), (-0.9, 0.765), (-1.5, 0.78), (-2.2, 0.765), (-2.6, 0.725), (-3.0, 0.66),
)  # fmt: skip


def cabin_w(y, z):
    return cabin_base(z) - (y - 0.76) * 0.47 - 0.28 * np.clip(y - 0.9, 0, 1) ** 2


def cabin_top(ax, z):
    """Screens curve back toward the pillars; the roof is slightly crowned."""
    u = (ax / 0.7) ** 2
    front = smooth((z + 1.4) / 0.3)
    back = smooth((-1.95 - z) / 0.3)
    return roof_y(z + 0.13 * u * front - 0.09 * u * back) - 0.02 * u


def cabin(g, inset=0.0):
    ax = np.abs(g.X)
    top = (g.Y - cabin_top(ax, g.Z)) * 0.88
    return inter(0.035, (ax - cabin_w(g.Y, g.Z)) * 0.9, top, 0.66 - g.Y) + inset


# --- rear wing ---------------------------------------------------------------------------------------------------
def rear_wing(g):
    """One piece: a broad blade with rounded ends on two raked posts, and a small second blade between them."""
    ax = np.abs(g.X)

    def blade(le, te, front, back):
        (z0, y0), (z1, y1) = le, te
        c = np.hypot(z1 - z0, y1 - y0)
        s = ((g.Z - z0) * (z1 - z0) + (g.Y - y0) * (y1 - y0)) / c
        n = ((g.Y - y0) * -(z1 - z0) + (g.Z - z0) * (y1 - y0)) / c
        u = np.clip(s / c, 0, 1)
        sag = 0.012 * 4 * u * (1 - u)
        half = front * np.sqrt(np.clip(u / 0.18, 0, 1)) * (1 - u) + back
        return inter(0.004, np.abs(n + sag) - half, slab(s, 0, c))

    x = lin((0.76, 0.7), (0.8, 0.688), (1.02, 0.652))(g.Y)
    foot = 0.012 + 0.016 * smooth((0.83 - g.Y) / 0.05)
    post = inter(0.009, np.abs(ax - x) - foot, polygon(g.Z, g.Y, [(-2.95, 0.765), (-3.215, 1.0), (-3.25, 1.012), (-3.535, 1.05), (-3.33, 0.765)]))
    top = np.maximum(blade((-3.225, 0.99), (-3.54, 1.028), 0.017, 0.006), ax - 0.645)
    low = np.maximum(blade((-3.2, 0.888), (-3.36, 0.898), 0.012, 0.005), ax - 0.662)
    d = smin(smin(post, top, 0.02), low, 0.012)
    return inter(0.03, d, ax - x - 0.03, g.Y - lin((-3.54, 1.043), (-3.25, 1.012), (-3.0, 1.0))(g.Z))


# --- panes -------------------------------------------------------------------------------------------------------
def polygon(u, v, pts):
    """Signed distance (convex outline, drawn either way round) in the plane of (u, v)."""
    p = np.asarray(pts, np.float32)
    q = np.roll(p, -1, 0)
    if ((p[:, 0] * q[:, 1]) - (q[:, 0] * p[:, 1])).sum() < 0:
        p, q = q[::-1], p[::-1]
    out = None
    for (a, b), (c, d) in zip(p, q):
        n = np.hypot(c - a, d - b)
        e = ((d - b) * (u - a) - (c - a) * (v - b)) / n
        out = e if out is None else np.maximum(out, e)
    return out


FRONT_WINDOW = [(-0.63, 0.787), (-1.075, 1.085), (-1.135, 1.115), (-1.21, 1.14), (-1.5, 1.163), (-1.5, 0.787)]
REAR_WINDOW = [(-1.545, 0.787), (-1.545, 1.163), (-2.13, 1.155), (-2.36, 0.79)]
QUARTER = [(-2.392, 0.79), (-2.165, 1.15), (-2.215, 1.142), (-2.745, 0.805)]


def side_face(g, deep=0.022):
    """Negative on the side of the cabin only (not on the roof or the screens)."""
    ax = np.abs(g.X)
    return cabin_w(g.Y, g.Z) - deep - ax


def windscreen(g, grow=0.0):
    ax = np.abs(g.X)
    edge = cabin_w(g.Y, g.Z) - 0.058
    return inter(0, ax - edge, slab(g.Y, 0.798 - 0.015 * (ax / 0.7) ** 2, 1.095), -1.2 - g.Z, g.Z - 0) - grow


def sun_strip(g):
    """Black band across the top of the windscreen."""
    ax = np.abs(g.X)
    return inter(0, ax - cabin_w(g.Y, g.Z) + 0.042, slab(g.Y, 1.09, 1.172), -1.2 - g.Z)


def rear_screen(g, grow=0.0):
    ax = np.abs(g.X)
    edge = cabin_w(g.Y, g.Z) - 0.085
    return np.maximum(inter(0, ax - edge, slab(g.Y, 0.832, 1.135), g.Z + 2.15) - grow, -3.03 - g.Z)


def side_windows(g, grow=0.0, deep=0.022):
    out = None
    for pts in (FRONT_WINDOW, REAR_WINDOW, QUARTER):
        d = polygon(g.Z, g.Y, pts) - grow
        out = d if out is None else np.minimum(out, d)
    return np.maximum(out, side_face(g, deep) - (0.01 if grow else 0))


def pillar(g):
    """The door post between the two side windows is black as well."""
    return np.maximum(inter(0, slab(g.Z, -1.6, -1.48), slab(g.Y, 0.771, 1.179)), side_face(g) - 0.01)


def open_window(g):
    """Behind the clear quarter plate the front side windows have no glass: the driver's has a net."""
    ax = np.abs(g.X)
    return inter(0, polygon(g.Z, g.Y, FRONT_WINDOW) - 0.016, g.Z + 0.94, cabin_w(g.Y, g.Z) - 0.03 - ax)


def panes(g, grow=0.0, deep=0.022):
    return np.minimum(np.minimum(windscreen(g, grow * 1.8), rear_screen(g, grow * 1.8)), side_windows(g, grow, deep))


# --- paint -------------------------------------------------------------------------------------------------------
def paint_ops(g):
    ax = np.abs(g.X)
    # Front corners: red behind each lamp, a grey stripe, then charcoal over the wing down to the arch.
    s = g.Z + 1.15 * (g.Y - 0.5) + 1.1 * (0.95 - ax)
    corner = inter(0, 0.548 - ax, 0.43 - g.Y, g.Y - 0.775)
    ops = [
        ('paint', inter(0, corner, slab(s, 0.46, 1.6)), GREY, 0),
        ('paint', inter(0, corner, slab(s, 0.81, 1.6), LAMP_Y[1] - g.Y), RED, 0),
        ('paint', inter(0, corner, slab(s, -0.06, 0.46)), CHAR, 0),
    ]
    # Sides: three stripes climbing rearwards from the sill over the rear wing.
    r = g.Z + 1.17 * (g.Y - 0.155)
    side = inter(0, 0.6 - ax, g.Z + 0.9, g.Y - 0.785)
    ops += [
        ('paint', inter(0, side, slab(r, -1.75, -1.21)), CHAR, 0),
        ('paint', inter(0, side, slab(r, -2.07, -1.75)), GREY, 0),
        ('paint', inter(0, side, slab(r, -2.445, -2.07)), RED, 0),
        # charcoal band along the foot of the doors
        ('paint', inter(0, 0.8 - ax, slab(g.Y, 0.05, 0.235), slab(g.Z, -1.4, -0.36)), CHAR, 0),
    ]
    # Bumper corner: charcoal, then the red lip.
    ops += [
        ('paint', inter(0, 0.8 - ax, slab(g.Y, 0.125, 0.215), 0.3 - g.Z), CHAR, 0),
        ('paint', inter(0, g.Y - 0.085 - 0.045 * smooth((ax - 0.76) / 0.06), 0.3 - g.Z), RED, 0),
    ]
    return ops


# The second livery (the Audi RS6's white and yellow, fitted to this body): the front edge of the yellow rear quarter ...
quarter = prof(
    (0.404, -1.52), (0.415, -1.6), (0.44, -1.665), (0.48, -1.715), (0.54, -1.77), (0.62, -1.85), (0.7, -1.94), (0.77, -2.02), (0.86, -2.11), (1.3, -2.55)
)  # fmt: skip
# ... and where the bars start: across the shoulders (at y 0.67), along the edges of the roof (at y 1.15), on the bonnet (at x 0.7).
SHOULDER_BARS = (-1.1, -1.41, -1.68)
ROOF_BARS = (-1.37, -1.66, -1.94, -2.62)
BONNET_BARS = (0.5, 0.36, 0.17)


def bars_ops(g):
    """(field, colour: 0 = white, then BARS) from the bottom layer up. The bars lean forward."""
    ax = np.abs(g.X)
    white, yellow, black, grey, red = range(5)
    foot = g.Y - np.where(g.Z > 0, 0.4315, 0.404)  # at the bumper's top edge in front, at the crease in the doors behind
    lid = inter(0, ax - BOOT_X, SPLIT_Y - g.Y, g.Z + 2.6)
    s = g.Z + 0.92 * (g.Y - 0.67)
    shoulder = inter(0, 0.67 - g.Y, g.Y - 0.86, 0.6 - ax, quarter(g.Y) - g.Z)
    r = g.Z + 0.92 * (g.Y - 1.15) + np.maximum(0.52 - ax, 0)
    roof = inter(0, 0.4 - ax, 0.86 - g.Y)
    tail = np.minimum(np.maximum(g.Z - quarter(g.Y), g.Y - 0.86), np.maximum(r - ROOF_BARS[3], roof))
    b = g.Z - 0.78 * (ax - 0.7)
    bonnet = inter(0, 0.515 - ax, ax - bonnet_edge(g.Z), LAMP_Y[1] - g.Y, -0.45 - g.Z)
    return [
        (np.minimum(foot, tail), yellow),
        (lid, white),
        (np.maximum(shoulder, s - SHOULDER_BARS[0]), black),
        (np.maximum(shoulder, s - SHOULDER_BARS[1]), grey),
        (np.maximum(shoulder, s - SHOULDER_BARS[2]), red),
        (inter(0, roof, slab(r, ROOF_BARS[1], ROOF_BARS[0])), black),
        (inter(0, roof, slab(r, ROOF_BARS[2], ROOF_BARS[1])), grey),
        (inter(0, roof, slab(r, ROOF_BARS[3], ROOF_BARS[2])), red),
        (np.maximum(bonnet, b - BONNET_BARS[0]), red),
        (np.maximum(bonnet, b - BONNET_BARS[1]), grey),
        (np.maximum(bonnet, b - BONNET_BARS[2]), black),
        (rear_wing(g) - 0.01, red),
    ]


LAMP_Y = (0.453, 0.607)


LAMP_SEAL = 0.0075  # the opening behind the cover starts this far inside its edge, under a black seal


def lamp_rear(y):
    """Where the lamps end on the side of the wings: z over height, raked."""
    return 0.562 + 0.5 * (y - 0.464)


def lamp_end(g):
    """The lamps' outer end, round the corner of the car, with its soft upper corner."""
    return smax((lamp_rear(g.Y) - g.Z) * 0.894, g.Y - LAMP_Y[1], 0.04)


def lamp_band(g):
    """The lamps and the black panel between them, down to the bumper: a part of its own, let in under the bonnet's edge."""
    return np.maximum(0.43 - g.Y, lamp_end(g))


def head_lamps(g, inset=0.0):
    """Outline of a head lamp's clear cover; `inset`: this much inside its edge."""
    ax = np.abs(g.X)
    out = inter(0.012, 0.548 - ax, lamp_end(g) + 0.002, LAMP_Y[0] - g.Y)
    return np.maximum(out + inset, -front_face(g) - 0.066)


# The lamp unit behind the cover, in its own frame: u outwards, v up, w back from its glass.
UNIT = (0.677, 0.525)  # a little under the middle of the opening: seen from above it looks centred, as it sits 4 cm back
UNIT_HALF = (0.109, 0.055)


def unit_z(u, v):
    return 0.75 - 0.2 * u - 0.17 * v


def unit_outline(u, v):
    """A rounded block with bowed ends."""
    return smax(np.abs(v) - UNIT_HALF[1], np.abs(u) - UNIT_HALF[0] + 0.02 * (v / UNIT_HALF[1]) ** 2, 0.012)


def lamp_box(g):
    """A shallow box behind the cover, round the corner with it, and the deep hole for the unit."""
    ax = np.abs(g.X)
    u, v = ax - UNIT[0], g.Y - UNIT[1]
    box = np.maximum(head_lamps(g, LAMP_SEAL), -front_face(g) - 0.048)
    hole = np.maximum(unit_outline(u, v) - 0.002, unit_z(u, v) - 0.1 - g.Z)
    return np.minimum(box, hole)


# Mesh vent in the black panel, on the car's right (|x| from .. to).
VENT_X = (0.385, 0.52)


def vent(g):
    return np.maximum(rounded_box(-g.X, g.Y, *VENT_X, 0.482, 0.592, 0.008), nose_z(np.abs(g.X), g.Y) - 0.06 - g.Z)


TAIL_Y = (0.524, 0.702)
TAIL_UNITS = ((0.3, 0.531), (0.543, 0.785))  # |x| from .. to: on the boot lid, on the wing


def tail_lamps(g, inset=0.0):
    """Two lamps a side: the outer one on the wing, the inner one on the boot lid beside the black centre panel."""
    ax = np.abs(g.X)
    out = np.minimum(*(rounded_box(ax, g.Y, a, b, *TAIL_Y, 0.008) for a, b in TAIL_UNITS))
    return np.maximum(out + inset, g.Z - tail_z(ax, g.Y) - 0.03)


def tail_box(g):
    ax = np.abs(g.X)
    return np.maximum(tail_lamps(g, 0.005), g.Z - tail_z(ax, g.Y) - 0.045)


def tail_band(g):
    ax = np.abs(g.X)
    return inter(0, g.Z - tail_z(ax, g.Y) - 0.03, slab(g.Y, 0.519, 0.706), ax - 0.791)


# --- openings ----------------------------------------------------------------------------------------------------
def well(g, hub, r, x0):
    ax = np.abs(g.X)
    d = np.hypot(g.Z - hub[0], g.Y - hub[1]) - r
    return inter(0.01, d, x0 - ax)


def rounded_box(a, b, a0, a1, b0, b1, r):
    da = np.abs(a - (a0 + a1) / 2) - (a1 - a0) / 2 + r
    db = np.abs(b - (b0 + b1) / 2) - (b1 - b0) / 2 + r
    return np.hypot(np.maximum(da, 0), np.maximum(db, 0)) + np.minimum(np.maximum(da, db), 0) - r


def front_intakes(g):
    ax = np.abs(g.X)
    big = np.maximum(rounded_box(ax, g.Y, 0.05, 0.655, 0.103, 0.304, 0.018), 0.63 - g.Z)
    slot = np.maximum(rounded_box(ax, g.Y, 0.76, 0.812, 0.108, 0.318, 0.014), 0.52 - g.Z)
    return np.minimum(big, slot)


def bumper_gills(g):
    """One tall opening in the bumper's side, ahead of the front wheel (hard.py stands the flat vanes in it)."""
    return np.maximum(rounded_box(g.Z, g.Y, 0.368, 0.668, 0.1, 0.4066, 0.022), 0.9 - np.abs(g.X))


# The intake in the rear doors: z of its tip and of its rear lip, the height of its middle, half its height at the lip.
DUCT = (-1.785, -2.045, 0.478, 0.079)
DUCT_FLOOR = 0.07  # how deep it is at the lip, under the door's own line
DUCT_BACK = 0.0225  # the channel to the wheel arch opens this far ahead of the lip, behind the wire mesh
DUCT_RISE = 0.021  # how far the skin swells out round the mouth
# A narrow neck, then the two sides swing apart (share of the full height over the share of the length).
duct_side = prof((0, 0.05), (0.04, 0.16), (0.1, 0.205), (0.2, 0.23), (0.3, 0.27), (0.4, 0.335), (0.5, 0.43), (0.6, 0.56), (0.7, 0.72), (0.8, 0.87), (0.9, 0.97), (1, 1))


def duct_at(z):
    """Share of the way from the intake's tip to its lip."""
    return np.clip((DUCT[0] - z) / (DUCT[0] - DUCT[1]), 0, 1)


def duct_rise(z):
    """How far the skin stands out along the edges of the mouth: from nothing at its tip to the lip, then back into the wing."""
    return DUCT_RISE * np.where(z > DUCT[1], smooth((DUCT[0] - 0.02 - z) / 0.215), smooth((z - DUCT[1] + 0.145) / 0.145))


def duct_swell(g):
    """The door's skin swells out round the mouth: a shoulder above and below it, flat between them behind the lip."""
    beside = np.abs(g.Y - DUCT[2]) - DUCT[3] * duct_side(duct_at(g.Z))
    fade = np.clip(1 - (beside - 0.006) / 0.046, 0, 1)
    out = duct_rise(g.Z) * fade**3 * (fade * (6 * fade - 15) + 10)
    roll = np.clip(1 - np.hypot(np.maximum(beside, 0), np.maximum(g.Z - DUCT[0], 0)) / 0.016, 0, 1)  # the edge rolls in
    out = out - np.where(g.Z > DUCT[1], 0.006 * roll**2, 0.006 * np.clip(1 - np.hypot(np.maximum(beside, 0), DUCT[1] - g.Z) / 0.012, 0, 1) ** 2)
    # ahead of the tip a shallow hollow leads into the neck
    ahead = np.clip(1 - np.hypot((g.Y - DUCT[2]) / 0.03, np.maximum(g.Z - DUCT[0] + 0.02, 0) / 0.09), 0, 1)
    out = out - 0.005 * smooth(ahead) * (g.Z > DUCT[1])
    return np.where(np.abs(g.X) > 0.8, out, 0)


def duct_mouth(g):
    """The open part: a floor that slopes in between two walls that swing apart."""
    ax = np.abs(g.X)
    s = duct_at(g.Z)
    sides = (np.abs(g.Y - DUCT[2]) - DUCT[3] * duct_side(s)) * 0.8
    return inter(0, sides, g.Z - DUCT[0], DUCT[1] - g.Z, side_w(g.Y, g.Z) - 0.009 - (DUCT_FLOOR - 0.009) * s - ax)


def duct_tunnel(g):
    """The channel behind the lip, through to the wheel arch."""
    ax = np.abs(g.X)
    w = side_w(DUCT[2], np.float32(DUCT[1]))
    return inter(0, np.abs(g.Y - DUCT[2]) - DUCT[3] + 0.003, slab(g.Z, -2.36, DUCT[1] + DUCT_BACK), ax - w + 0.004, w - DUCT_FLOOR - 0.012 - ax)


def door_crease(g):
    """A soft crease along the foot of the doors, at the height of the intake's lower edge: the skin steps in under it."""
    along = smooth((-0.7 - g.Z) / 0.15) * smooth((g.Z + 2.02) / 0.1)
    return np.where(np.abs(g.X) > 0.8, -0.006 * along * smooth((0.4035 - g.Y) / 0.014) * smooth((g.Y - 0.2) / 0.16), 0)


# The door handle, a plate of its own on the skin (hard.py `door_handles`).
HANDLE = (-1.479, -1.314, 0.632, 0.6765)  # z from .. to, y from .. to


def rear_outlets(g):
    """The rear wings are open behind: a tall outlet outboard of each tail lamp, inside a thin lip of bodywork."""
    ax = np.abs(g.X)
    side = ax - (side_w(g.Y, np.float32(-3.5)) - 0.026)
    return np.maximum(inter(0.045, inter(0.012, 0.803 - ax, 0.462 - g.Y), side, g.Y - 0.69), g.Z + 3.18)


# Over-centre latches across the split: y, z, |x| of the pocket's floor, how far the latch stands off it.
LATCHES = ((0.445, 0.35, 0.956, 0.012), (SPLIT_Y, -0.475, 0.965, 0.0))


def latch_pockets(g):
    return np.maximum(np.minimum(*(rounded_box(g.Z, g.Y, z - 0.017, z + 0.017, y - 0.056, y + 0.056, 0.006) for y, z, *_ in LATCHES)), np.where(g.Z > 0, LATCHES[0][2], LATCHES[1][2]) - np.abs(g.X))


# The exhaust comes out through a round hole at the foot of the car's right door: where its axis meets the skin, and its way out.
EXHAUST, EXHAUST_AXIS = (-0.898, 0.2615, -0.776), (-0.932, -0.03, -0.361)


def exhaust_hole(g):
    return np.maximum(np.hypot(g.Y - EXHAUST[1], g.Z - EXHAUST[2]) - 0.0665, g.X + 0.8013)


def cabin_space(g):
    ax = np.abs(g.X)
    up = cabin(g, 0.03)
    low = inter(0.03, ax - 0.7, slab(g.Z, -2.4, -0.55), 0.12 - g.Y, g.Y - 0.73)
    tub = np.maximum(np.hypot(g.Z - REAR_HUB[0], g.Y - WHEEL_R) - 0.362, 0.58 - ax)  # closed over the rear wheels
    return np.minimum(np.maximum(up, 0.7 - g.Y), np.maximum(low, -tub))


def skin_ops(g):
    """The closed skin alone, without paint: what the small parts on it are laid on (hard.py `on_skin`)."""
    return [op for op in shell_ops(g) if op[0] != 'paint']


def shade_ops(g):
    """The same with the panel gaps and the floor of the side intakes, for the shading of the painted parts (shell_normals.py)."""
    return [*skin_ops(g), ('bump', -gap_depth(g), BODY, 0), ('cut', duct_mouth(g), CHAR, 0.0)]


def shell_ops(g):
    paint = paint_ops(g)
    return [
        ('add', lower(g), BODY, 0.03),
        ('add', cabin(g), BODY, 0.018),
        ('bump', bonnet_pads(g), BODY, 0),
        ('bump', door_crease(g), BODY, 0),
        ('bump', duct_swell(g), BODY, 0),
        ('bump', arch_lips(g), BODY, 0),
        *paint[:-2],
        ('paint', louvre_slots(g), BLACK, 0),
        ('add', rear_bumper(g), BODY, 0.008),
        ('add', sill(g), RED, 0.004),
        ('add', rear_wing(g), RED, 0.012),
        ('cut', inter(0, lamp_band(g), -front_face(g) - 0.006), BLACK, 0),
        ('paint', head_lamps(g), BLACK, 0),
        ('paint', head_lamps(g, 0.006), LAMP, 0),
        ('add', bumper(g), BODY, 0.004),
        ('cut', bumper_recess(g), BODY, 0.022),
        *paint[-2:],
        ('paint', tail_band(g), BLACK, 0),
        ('paint', tail_lamps(g, 0.003), TAIL, 0),
        ('paint', inter(0, panes(g, 0.016), 0.76 - g.Y), FRAME, 0),
        ('paint', pillar(g), FRAME, 0),
        ('paint', sun_strip(g), FRAME, 0),
        ('paint', panes(g), GLASS, 0),
        ('paint', open_window(g), FRAME, 0),
    ]


def body_ops(g):
    return shell_ops(g) + [
        # nothing of the covers may be left round the openings cut below
        ('paint', head_lamps(g), BLACK, 0),
        ('paint', tail_lamps(g), BLACK, 0),
        ('paint', panes(g, 0.004), FRAME, 0),
        ('cut', well(g, FRONT_HUB, 0.342, 0.6), DARK, 0.0),
        ('cut', well(g, REAR_HUB, 0.342, 0.6), DARK, 0.0),
        ('cut', front_intakes(g), DARK, 0.0),
        ('cut', bumper_gills(g), DARK, 0.0),
        ('cut', duct_mouth(g), CHAR, 0.0),
        ('cut', duct_tunnel(g), DARK, 0.0),
        ('cut', latch_pockets(g), DARK, 0.0),
        ('cut', exhaust_hole(g), DARK, 0.0),
        ('cut', rear_outlets(g), DARK, 0.0),
        ('cut', vent(g), VENT, 0.0),
        ('cut', lamp_box(g), LAMP_BOX, 0.0),
        ('cut', tail_box(g), TAIL_BOX, 0.0),
        ('cut', cabin_space(g), CABIN, 0.0),
        ('cut', np.maximum(panes(g, deep=0.06), -cabin(g, 0.05)), FRAME, 0.0),
        ('paint', g.Y - lin((-2.215, 0.065), (-2.22, 0.104), (-2.86, 0.106), (-3.2, 0.158), (-3.6, 0.223))(g.Z), DARK, 0),  # the undertray
        ('paint', inter(0, slab(g.Z, -0.32, 0.305), g.Y - 0.104), DARK, 0),
        *(('paint', field, second(bar), 0) for field, bar in bars_ops(g)),
    ]
