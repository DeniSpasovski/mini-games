"""
Norma M20 FC bodywork as signed-distance volumes (see sdfkit.py), shaped to the maker's side / top / front drawings.

Drawing frame: x = left, y = up from the ground, z = forward with z = 0 at the FRONT AXLE (build.py shifts the result so
the game's z = 0 is the centre of mass). Overall: nose z 0.95 (splitter lip) .. tail -3.75 (wing end plates) = 4.70 m,
1.86 m wide, 1.07 m to the roll hoop, wheelbase 2.735 m.

Where the 2010 drawing and the single-seat hill-climb cars differ, the cars win: one seat on the centre line, a
carbon air box on the centre line behind the head, a raised wedge nose (centre section over wide low flanks) and blunt
front wings; the head lamps sit in a pocket in the middle of each wing's yellow band.

Volumes: central tub (nose centre section, cockpit sides, engine cover), nose base (the flanks and the lip), front wing pontoons, side
pods + rear deck, rear wings, air box. Cuts: wheel wells, cockpit, wing louvres, air box mouth, outlets.
Paint: `accent` marks the second paint colour (stripes), cut exactly in the mesh like every other part border.
"""

import numpy as np

from sdfkit import Scene, inter, lin, prof, smax, smin

# Labels of the faces (index into PARTS in build.py).
BODY, DARK, COCKPIT, GRILLE, ACCENT, CARBON, LAMP = 0, 1, 2, 3, 4, 5, 6

WHEELBASE = 2.735
FRONT_R = 0.2875
REAR_R = 0.3
FRONT_HUB = (0.0, FRONT_R)
REAR_HUB = (-WHEELBASE, REAR_R)
HALF_W = 0.93
FLOOR_TOP = 0.05
# The splitter is raised at the nose; the floor comes down to its running height behind the front wheels.
floor_top = lin((0.3, 0.095), (-0.36, FLOOR_TOP))

# --- central tub -------------------------------------------------------------------------------------------------
# Half width in plan: a blunt prow widening to a one-seat cockpit.
tub_w = prof(
    (0.862, 0.085), (0.85, 0.115), (0.8, 0.14), (0.5, 0.19), (0.2, 0.245), (-0.2, 0.31), (-0.5, 0.35),
    (-0.75, 0.37), (-1.75, 0.37),
)
# Top on the centreline (side view): nose tip, bonnet, cowl; behind the cowl it is the cockpit coaming.
tub_top = prof(
    (0.862, 0.285), (0.85, 0.3), (0.8, 0.335), (0.7, 0.375), (0.6, 0.41), (0.5, 0.45), (0.4, 0.49),
    (0.3, 0.53), (0.2, 0.56), (0.1, 0.59), (0.0, 0.615), (-0.1, 0.645), (-0.2, 0.665), (-0.3, 0.685),
    (-0.38, 0.697), (-0.72, 0.7), (-1.3, 0.715), (-1.75, 0.72),
)
# Height of the tub's shoulders (where the top turns into the side walls).
tub_side = prof(
    (0.862, 0.28), (0.8, 0.31), (0.5, 0.405), (0.3, 0.465), (0.0, 0.52), (-0.3, 0.56), (-0.5, 0.575),
    (-0.75, 0.6), (-1.1, 0.625), (-1.3, 0.64), (-1.75, 0.65),
)
# The nose is carried clear of the splitter (two pylons, parts.py); behind the front axle line it comes down to the floor.
NOSE_UNDER = 0.19
NOSE_FRONT = 0.862
nose_under = lin((0.5, NOSE_UNDER), (0.36, 0.09))


def under(z):
    return np.maximum(nose_under(z), floor_top(z))


# Behind the cockpit the same section carries on as the engine cover: one volume, so the two meet without a step.
# The shoulders sink away to the deck and the flat top rounds off to a dome toward the tail.
TUB_REAR = -1.75
cover_w = prof(
    (-1.75, 0.37), (-2.0, 0.36), (-2.3, 0.33), (-2.6, 0.29), (-3.0, 0.24), (-3.3, 0.2), (-3.525, 0.18),
)
cover_top = prof(
    (-1.75, 0.72), (-1.95, 0.735), (-2.15, 0.732), (-2.3, 0.71), (-2.6, 0.66), (-3.0, 0.59), (-3.3, 0.535),
    (-3.525, 0.505),
)
cover_side = prof(
    (-1.75, 0.65), (-2.1, 0.615), (-2.5, 0.555), (-2.9, 0.505), (-3.3, 0.478), (-3.525, 0.47),
)


def tub(g):
    ax = np.abs(g.X)
    front = g.Z > TUB_REAR
    w = np.where(front, tub_w(g.Z), cover_w(g.Z))
    t = np.where(front, tub_top(g.Z), cover_top(g.Z))
    s = np.where(front, tub_side(g.Z), cover_side(g.Z))
    u = np.clip(ax / np.maximum(w, 1e-3), 0, 1)
    e = 3.5 - 1.8 * np.clip((TUB_REAR - g.Z) / 0.9, 0, 1)
    top = s + (t - s) * (1 - u**e)
    bottom = np.where(front, under(g.Z), 0.3)
    return inter(0.025, ax - w, g.Y - top, bottom - g.Y, TAIL - g.Z, g.Z - NOSE_FRONT)


# --- nose base ---------------------------------------------------------------------------------------------------
# Wide low wedge under the centre section. Its front lip runs across to the front wings; behind the lip a channel opens
# between each flank and its wing.
BASE_FRONT = 0.83
base_w = prof(
    (0.83, 0.66), (0.8, 0.645), (0.7, 0.6), (0.6, 0.55), (0.45, 0.49), (0.3, 0.45), (0.0, 0.42),
    (-0.36, 0.44), (-0.5, 0.44),
)
base_top = prof(
    (0.83, 0.235), (0.8, 0.252), (0.6, 0.305), (0.3, 0.375), (0.0, 0.44), (-0.3, 0.49), (-0.5, 0.52),
)


def nose_base(g):
    ax = np.abs(g.X)
    return inter(0.012, ax - base_w(g.Z), g.Y - base_top(g.Z), under(g.Z) - g.Y, g.Z - BASE_FRONT, -0.5 - g.Z)


def channel_mesh(g):
    """Mesh in the channel between a flank and its wing (the coolers' intakes), set back from the lip."""
    ax = np.abs(g.X)
    top = base_top(g.Z) - 0.045
    face = g.Z - (0.52 - (g.Y - 0.1) * 0.7)
    return inter(0.008, (base_w(g.Z) - 0.03) - ax, ax - (pont_in(g.Z) + 0.03), g.Y - top, 0.06 - g.Y, face, -0.45 - g.Z)


# --- front wing pontoons -------------------------------------------------------------------------------------------
pont_out = prof(
    (0.812, 0.8), (0.8, 0.84), (0.77, 0.875), (0.72, 0.9), (0.6, 0.92), (0.4, HALF_W), (-0.5, HALF_W),
)
pont_in = prof(
    (0.812, 0.66), (0.8, 0.635), (0.76, 0.615), (0.7, 0.6), (0.5, 0.57), (0.3, 0.55), (0.0, 0.535),
    (-0.2, 0.535), (-0.33, 0.57), (-0.42, 0.63), (-0.5, 0.7),
)
# Top: a blunt, tall front face up from the splitter, then the long crown over the wheel (side view).
pont_top = prof(
    (0.812, 0.1), (0.8, 0.24), (0.78, 0.33), (0.74, 0.42), (0.68, 0.5), (0.6, 0.56), (0.5, 0.6),
    (0.3, 0.635), (0.1, 0.65), (0.0, 0.652), (-0.1, 0.65), (-0.2, 0.64), (-0.3, 0.62), (-0.4, 0.59),
    (-0.5, 0.555),
)
PONT_REAR = -0.5


def pontoon(g):
    ax = np.abs(g.X)
    top = pont_top(g.Z)
    d = inter(0.07, pont_in(g.Z) - ax, ax - pont_out(g.Z), g.Y - top, floor_top(g.Z) - g.Y)
    return smax(d, PONT_REAR - g.Z, 0.012)


def wing_louvre(g):
    """Shallow tray in the top of each front wing, behind the brow (parts.py lays the slats in it)."""
    ax = np.abs(g.X)
    return inter(0.012, LOUVRE_X[0] - ax, ax - LOUVRE_X[1], LOUVRE_Z[0] - g.Z, g.Z - LOUVRE_Z[1], (pont_top(g.Z) - 0.016) - g.Y)


LOUVRE_X = (0.675, 0.855)
LOUVRE_Z = (0.19, 0.47)


# --- side pods + rear deck -------------------------------------------------------------------------------------------
# Plan edge: sweeps out from the tub behind the front wheel (the floor shows beside it), full width from mid car to the tail.
pod_out = prof(
    (-0.36, 0.44), (-0.4, 0.47), (-0.5, 0.53), (-0.6, 0.6), (-0.8, 0.7), (-1.0, 0.8), (-1.2, 0.87),
    (-1.4, 0.915), (-1.5, HALF_W), (-3.44, HALF_W), (-3.5, 0.915), (-3.525, 0.88),
)
pod_top = prof(
    (-0.36, 0.55), (-0.6, 0.525), (-1.0, 0.478), (-2.2, 0.47), (-3.0, 0.48), (-3.525, 0.47),
)
# Underside: flat floor, then the diffuser rises behind the rear wheels.
pod_bottom = lin((-3.06, FLOOR_TOP), (-3.07, 0.115), (-3.525, 0.19))
TAIL = -3.525


def pods(g):
    ax = np.abs(g.X)
    d = inter(0.045, ax - pod_out(g.Z), g.Y - pod_top(g.Z), pod_bottom(g.Z) - g.Y)
    return inter(0.015, d, TAIL - g.Z, g.Z + 0.36)


# Outer side panel: full width and tall from the front wing back to where the pod reaches it, so the pod's swept
# leading edge sits in a channel behind it (dark from above in the top view).
plate_top = prof((-0.34, 0.6), (-0.5, 0.575), (-0.9, 0.51), (-1.3, 0.482), (-1.6, 0.474))


def side_plate(g):
    ax = np.abs(g.X)
    return inter(0.012, 0.898 - ax, ax - HALF_W, g.Y - plate_top(g.Z), FLOOR_TOP - g.Y, g.Z + 0.34, -1.6 - g.Z)


# --- rear wings (humps over the rear wheels) -------------------------------------------------------------------------
rear_in = prof(
    (-2.18, 0.9), (-2.25, 0.74), (-2.35, 0.6), (-2.5, 0.53), (-2.7, 0.5), (-3.0, 0.52), (-3.2, 0.57),
    (-3.35, 0.63), (-3.525, 0.68),
)
rear_top = prof(
    (-2.18, 0.44), (-2.3, 0.5), (-2.4, 0.565), (-2.55, 0.622), (-2.7, 0.645), (-2.85, 0.636),
    (-3.0, 0.61), (-3.2, 0.565), (-3.4, 0.522), (-3.525, 0.505),
)


def rear_wings(g):
    ax = np.abs(g.X)
    d = inter(0.075, rear_in(g.Z) - ax, ax - HALF_W, g.Y - rear_top(g.Z), 0.3 - g.Y)
    return inter(0.015, d, TAIL - g.Z, g.Z + 2.18)


# --- engine cover + air box ------------------------------------------------------------------------------------------
# Air box: a carbon pod on the centre line behind the head, its mouth over the roll hoop, running out as a spine.
box_top = prof(
    (-1.56, 1.1), (-1.6, 1.14), (-1.68, 1.155), (-1.8, 1.1), (-2.0, 0.93), (-2.3, 0.74), (-2.6, 0.63),
    (-2.9, 0.575), (-3.2, 0.535),
)
box_w = prof((-1.56, 0.095), (-1.7, 0.105), (-2.1, 0.09), (-2.5, 0.06), (-2.9, 0.035), (-3.2, 0.02))
BOX_FRONT = -1.56
MOUTH = (1.058, 1.132, 0.07)  # y from, y to, half width


def air_box(g):
    top = box_top(g.Z)
    flare = 1 + 0.9 * np.clip((top - 0.12 - g.Y) / 0.4, 0, 1)
    d = inter(0.035, np.abs(g.X) - box_w(g.Z) * flare, g.Y - top, 0.45 - g.Y)
    return inter(0.012, d, g.Z - BOX_FRONT, -3.2 - g.Z)


def air_box_mouth(g):
    """Intake in the air box's front face, over the hoop."""
    return inter(0.02, np.abs(g.X) - MOUTH[2], MOUTH[0] - g.Y, g.Y - MOUTH[1], -1.68 - g.Z)


# --- cuts ----------------------------------------------------------------------------------------------------------
def well(g, hub, rz, ry, inner):
    z, y = hub
    r = np.sqrt(((g.Z - z) / rz) ** 2 + ((g.Y - y) / ry) ** 2)
    return smax((r - 1) * min(rz, ry), inner - np.abs(g.X), 0.012)


COCKPIT_FRONT = -0.745
COCKPIT_REAR = -1.5
# One seat on the centre line.
COCKPIT_X = (-0.265, 0.265)
COCKPIT_FLOOR = 0.07


def cockpit(g):
    side = np.maximum(COCKPIT_X[0] - g.X, g.X - COCKPIT_X[1])
    plan = smax(side, g.Z - COCKPIT_FRONT, 0.1)
    return inter(0.03, plan, COCKPIT_REAR - g.Z, COCKPIT_FLOOR - g.Y)


def side_outlet(g):
    """Comet-shaped outlet in each side panel ahead of the rear wheel."""
    f = np.clip((g.Z + 2.22) / 0.26, 0, 1)
    return inter(0.01, np.abs(g.Y - 0.31) - (0.012 + 0.03 * np.sin(np.pi * f**0.6)), -2.22 - g.Z, g.Z + 1.96, 0.895 - np.abs(g.X))


def rear_vent(g):
    """Oval opening in the front of each rear wing's hump."""
    ax = np.abs(g.X)
    return np.sqrt(((ax - 0.76) / 0.085) ** 2 + ((g.Y - 0.5) / 0.05) ** 2 + ((g.Z + 2.3) / 0.09) ** 2) * 0.05 - 0.05


def tail_panel(g):
    """Recessed mesh panel across the tail, under the deck."""
    return inter(0.012, np.abs(g.X) - 0.8, 0.235 - g.Y, g.Y - 0.425, g.Z - (TAIL + 0.03))


# --- paint -----------------------------------------------------------------------------------------------------------
# Second colour: a stripe down each edge of the nose's centre section into the lip, an arch over the face of each front
# wing, and a straight stripe each side of the spine on the engine cover (a row of engine gills stands on its outer edge).
stripe_w = lin((0.862, 0.03), (0.7, 0.05), (0.3, 0.075), (-0.45, 0.075), (-0.8, 0.0))
LIP_DEPTH = 0.13
ARCH = (0.665, 0.43, 0.1, 0.555)  # red dome under the arch: inner edge x, top y, corner radius; the arch's top y
arch_back = lin((0.66, 0.6), (0.74, 0.45), (0.86, 0.2), (0.93, 0.1))
COVER_STRIPE = 0.11  # width
GILLS = (0.08, 0.115, -2.2, 7, 0.026)  # gill length across the stripe, pitch, first gill z, gills, height


def saw_in(z):
    """Inner edge of a cover stripe: its outer edge runs along the cover's shoulder."""
    return cover_w(z) - COVER_STRIPE - 0.03


def accent(g):
    ax = np.abs(g.X)
    w = tub_w(g.Z)
    red = w - stripe_w(g.Z)  # the centre section stays body colour inside this
    stripe = inter(0, red - ax, ax - (w + 0.02), -0.8 - g.Z, g.Z - 0.9)
    lip = inter(0, (BASE_FRONT - LIP_DEPTH) - g.Z, red - ax, ax - (ARCH[0] + 0.01), g.Y - 0.37)
    x0, y0, r, top = ARCH
    qx, qy = (x0 + r) - ax, g.Y - (y0 - r)
    dome = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) - r + np.minimum(np.maximum(qx, qy), 0)
    arch = inter(0, -dome, g.Y - top, arch_back(ax) - g.Z, (pont_in(g.Z) - 0.03) - ax)
    xi = saw_in(g.Z)
    grow = np.clip((-1.6 - g.Z) / 0.3, 0, 1)  # starts in a point beside the cockpit
    saw = inter(0, xi - ax, ax - (xi + COVER_STRIPE * grow), g.Z + 1.6, -3.4 - g.Z)
    return np.minimum(np.minimum(smin(stripe, lip, 0.02), arch), saw)


def _gill(g):
    """One gill's own coordinates: s = 0 .. 1 rearward along its pitch, t = 0 at its inboard point .. 1 at the stripe's
    outer edge, the mouth line s(t) (hooked: the point forward), and whether the point is in the row at all."""
    ax = np.abs(g.X)
    length, pitch, z0, n, _ = GILLS
    q = (z0 - g.Z) / pitch
    s = q - np.clip(np.floor(q), 0, n - 1)
    t = (ax - (saw_in(g.Z) + COVER_STRIPE - length)) / length
    mouth = 0.66 - 0.4 * (1 - np.clip(t, 0, 1)) ** 1.6
    row = (q > 0) & (q < n) & (g.Y > 0.4)
    return s, t, mouth, row


WALL = 0.06  # the gill's rear face, in pitches: about one grid cell, so the mesh keeps it


def _gill_high(t):
    return GILLS[4] * np.clip(t, 0, 1) * np.clip((1.12 - t) / 0.12, 0, 1)


def cover_gills(g):
    """Height of the engine gills on each cover stripe: a hood rising rearward to its mouth, taller toward the outer
    edge, then a steep rear face. The mouth faces the tail, so from the front only the painted hoods show."""
    s, t, mouth, row = _gill(g)
    hood = np.minimum(0.5, mouth - 0.04)  # its length, in pitches
    rise = np.clip((s - (mouth - hood)) / hood, 0, 1)
    fall = np.clip((mouth - s) / WALL, 0, 1)
    return np.where(row, _gill_high(t) * rise * fall, 0)


def gill_mouths(g):
    """The open rear face of each gill, below its lip, and the cover in its shadow right behind: dark. The lip and the
    hood stay paint, so nothing dark shows from the front."""
    s, t, mouth, row = _gill(g)
    pitch = GILLS[1]
    behind = 0.4 * _gill_high(t)
    d = inter(0, (mouth - 0.7 * WALL - s) * pitch, (s - mouth) * pitch - behind, (0.15 - t) * GILLS[0], (t - 1.02) * GILLS[0])
    return np.where(row, d, 1.0)


# --- head lamps ------------------------------------------------------------------------------------------------------
# An upright pocket in the middle of the yellow band on the raked face of each front wing, sunk straight back along
# the lamp's aim (parts.py puts one round projector and the clear cover in it).
LAMP_C = (0.765, 0.49, 0.688)  # its centre on the skin
LAMP_N = (0.685, 0.729)  # the face's normal there (y, z)
LAMP_HALF = (0.052, 0.066, 0.024)  # half width, half height up the face, corner radius
LAMP_AIM = (0.0995, 0.995)  # the projector's axis (y, z): ahead, a few degrees up
LAMP_BACK = 0.092  # the pocket's back wall, this far behind the centre along the aim


def lamp_frame(x, y, z):
    """Lamp coordinates of a point: a across the car from the lamp's centre, s up the raked face, w out of it."""
    cx, cy, cz = LAMP_C
    ny, nz = LAMP_N
    return np.abs(x) - cx, (y - cy) * nz - (z - cz) * ny, (y - cy) * ny + (z - cz) * nz


def lamp_outline(a, s, inset=0.0):
    """The pocket's rounded outline on the face (negative inside); `inset` shrinks it."""
    hw, hh, r = LAMP_HALF
    qx, qy = np.abs(a) - (hw - r), np.abs(s) - (hh - r)
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r + inset


def lamp_pocket(g):
    """The outline on the face, pushed back along the aim to a back wall square to it: the lamp looks ahead out of a
    pocket with a level shelf under it, not up along the raked face."""
    a, s, w = lamp_frame(g.X, g.Y, g.Z)
    (ny, nz), (dy, dz) = LAMP_N, LAMP_AIM
    s0 = s - w / (dy * ny + dz * nz) * (dy * nz - dz * ny)  # where the line along the aim leaves the face
    q = (g.Y - LAMP_C[1]) * dy + (g.Z - LAMP_C[2]) * dz
    return inter(0.004, lamp_outline(a, s0), -LAMP_BACK - q, w - 0.08)


def nose_underside(g):
    """The underside of the raised nose is bare carbon, not paint."""
    ax = np.abs(g.X)
    return inter(0, g.Y - (under(g.Z) + 0.006), 0.345 - g.Z, ax - (pont_in(g.Z) - 0.015))


def body_ops(g):
    """The body as a list of ops for sdfkit.Scene.apply (g = a Grid or Points)."""
    return [
        ('add', pods(g), BODY, 0.03),
        ('add', tub(g), BODY, 0.03),
        ('add', nose_base(g), BODY, 0.02),
        ('add', rear_wings(g), BODY, 0.06),
        ('add', pontoon(g), BODY, 0.012),
        ('add', side_plate(g), BODY, 0.012),
        ('bump', cover_gills(g), BODY, 0),
        ('paint', accent(g), ACCENT, 0),
        ('paint', gill_mouths(g), DARK, 0),
        ('paint', nose_underside(g), DARK, 0),
        ('add', channel_mesh(g), GRILLE, 0.006),
        ('add', air_box(g), CARBON, 0.03),
        ('cut', well(g, FRONT_HUB, 0.335, 0.297, 0.605), DARK, 0.012),
        ('cut', well(g, REAR_HUB, 0.355, 0.318, 0.575), DARK, 0.012),
        ('cut', cockpit(g), COCKPIT, 0.02),
        ('cut', wing_louvre(g), DARK, 0.006),
        ('cut', lamp_pocket(g), LAMP, 0.004),
        ('cut', air_box_mouth(g), DARK, 0.008),
        ('cut', tail_panel(g), GRILLE, 0.01),
        ('cut', side_outlet(g), DARK, 0.008),
        ('cut', rear_vent(g), DARK, 0.01),
    ]


def body_scene(grid):
    return Scene(grid).apply(body_ops(grid))
