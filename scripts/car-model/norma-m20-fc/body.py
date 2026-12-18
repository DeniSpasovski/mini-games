"""
Norma M20 FC bodywork as signed-distance volumes (see sdfkit.py), shaped to the maker's side / top / front drawings.

Drawing frame: x = left, y = up from the ground, z = forward with z = 0 at the FRONT AXLE (build.py shifts the result so
the game's z = 0 is the centre of mass). Overall: nose z 0.95 (splitter lip) .. tail -3.75 (wing end plates) = 4.70 m,
1.86 m wide, 1.07 m to the roll hoop, wheelbase 2.735 m.

Where the 2010 drawing and the single-seat hill-climb cars differ, the cars win: one seat on the centre line, a
carbon air box on the centre line behind the head, a raised wedge nose (centre section over wide low flanks) and blunt
front wings; the head lamps sit in a pocket in the middle of each wing's yellow band.

Volumes: central tub (nose centre section, cockpit sides, engine cover), nose base (the flanks and the lip), front wing pontoons, side
pods + rear deck, rear wings, air box, rear roll hoop. Cuts: wheel wells, cockpit, deck channels, wing louvres, air box mouth, outlets.
Paint: `accent` marks the second paint colour (stripes), cut exactly in the mesh like every other part border.
"""

import numpy as np

from sdfkit import Scene, inter, lin, prof, smax, smin

# Labels of the faces (index into PARTS in build.py).
BODY, DARK, COCKPIT, GRILLE, ACCENT, CARBON, LAMP, BLACK = 0, 1, 2, 3, 4, 5, 6, 7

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
    (-1.75, 0.72), (-1.95, 0.735), (-2.15, 0.735), (-2.4, 0.715), (-2.7, 0.675), (-3.0, 0.62), (-3.3, 0.545),
    (-3.525, 0.505),
)
cover_side = prof(
    (-1.75, 0.65), (-2.0, 0.625), (-2.3, 0.6), (-2.7, 0.565), (-3.0, 0.52), (-3.3, 0.48), (-3.525, 0.47),
)
# Behind the roll hoop the cover steps up in three levels: a slanted shoulder that faces sideways (the stripe and the
# engine gills are on it), a raised middle with a sloping side, and the black ridge along the top (the air box's base).
SHOULDER = (0.055, 0.07, 0.025)  # plan width; how far it starts below and ends above cover_side
LEDGE = 0.02  # level strip between the shoulder's top edge and the raised middle
MID_SIDE = 0.07  # plan width of the raised middle's sloping side
terrace = lin((-3.25, 0.0), (-2.8, 1.0), (-1.9, 1.0), (-1.72, 0.0))  # 1 where the cover is fully stepped


def tub(g):
    ax = np.abs(g.X)
    front = g.Z > TUB_REAR
    w = np.where(front, tub_w(g.Z), cover_w(g.Z))
    t = np.where(front, tub_top(g.Z), cover_top(g.Z))
    s = np.where(front, tub_side(g.Z), cover_side(g.Z))
    u = np.clip(ax / np.maximum(w, 1e-3), 0, 1)
    e = 3.5 - 1.8 * np.clip((TUB_REAR - g.Z) / 0.9, 0, 1)
    top = s + (t - s) * (1 - u**e)
    cw, lo, hi = SHOULDER
    slant = (s - lo) + (w - ax) * ((lo + hi) / cw)
    f = np.clip((w - cw - LEDGE - ax) / MID_SIDE, 0, 1)
    stepped = smin(slant, (s + hi) + (t - s - hi) * f * f * (3 - 2 * f), 0.012)
    top = top + terrace(g.Z) * (stepped - top)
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
    """Shallow tray in the top of each front wing, over the tyre (parts.py lays the slats in it)."""
    ax = np.abs(g.X)
    return inter(0.012, LOUVRE_X[0] - ax, ax - LOUVRE_X[1], LOUVRE_Z[0] - g.Z, g.Z - LOUVRE_Z[1], (pont_top(g.Z) - 0.016) - g.Y)


LOUVRE_X = (0.675, 0.855)
LOUVRE_Z = (-0.17, 0.17)  # over the tyre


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


# The deck drops into a channel between the engine cover and each rear wing, so the cover's flank stands tall.
valley_floor = prof((-1.95, 0.47), (-2.2, 0.405), (-3.2, 0.4), (-3.4, 0.47))


def valley(g):
    ax = np.abs(g.X)
    out = np.minimum(rear_in(g.Z) - 0.03, 0.75)
    f = np.clip((ax - (out - 0.12)) / 0.12, 0, 1)
    vf = valley_floor(g.Z)
    floor = vf + (0.475 - vf) * f * f * (3 - 2 * f)
    return inter(0.02, (cover_w(g.Z) + 0.002) - ax, ax - out, floor - g.Y, g.Z + 1.95, -3.4 - g.Z)


# --- engine cover + air box ------------------------------------------------------------------------------------------
# Air box, two parts on the centre line behind the head. The base is black: a wide low collar at the roll hoop that
# sweeps in to a flat-topped ridge, which runs on down the engine cover to the wing mounts. The roof is a narrower
# carbon scoop standing on the front of it, its mouth over the hoop.
BOX_FRONT = -1.56
RIDGE_REAR = -3.2
RIDGE_UP = 0.075  # the ridge stands this far above the cover
collar_w = prof((-1.56, 0.29), (-1.8, 0.225), (-2.0, 0.165), (-2.2, 0.115), (-2.5, 0.105))
collar_up = prof((-1.56, 0.13), (-1.8, 0.105), (-2.0, 0.085), (-2.2, RIDGE_UP))
collar_round = lin((-1.56, 0.04), (-1.95, 0.012))  # how far the top's edge sits below its middle
ROOF_FRONT = -1.5
ROOF_REAR = -2.2
roof_w = prof(
    (-1.5, 0.118), (-1.6, 0.128), (-1.82, 0.128), (-1.98, 0.11), (-2.08, 0.085), (-2.16, 0.05), (-2.2, 0.0),
)
roof_top = prof((-1.5, 1.125), (-1.58, 1.155), (-1.7, 1.16), (-1.85, 1.115), (-2.0, 1.02), (-2.12, 0.9), (-2.2, 0.78))
MOUTH = (1.066, 1.132, 0.098)  # y from, y to, half width


def _crowned(g, w, top, shoulder, k):
    """A volume with a crowned top: `top` on the centre line, down by `shoulder` at its edge |x| = w."""
    u = np.clip(np.abs(g.X) / np.maximum(w, 1e-3), 0, 1)
    return inter(k, np.abs(g.X) - w, g.Y - (top - shoulder * u**2.5), 0.45 - g.Y)


def ridge_w(z):
    """Half width of the base: it narrows with the cover, to a box of even width toward the tail."""
    return np.minimum(collar_w(z), np.maximum(cover_w(z) - 0.185, 0.085))


def air_base(g):
    base = _crowned(g, ridge_w(g.Z), cover_top(g.Z) + collar_up(g.Z), collar_round(g.Z), 0.014)
    return inter(0.012, base, g.Z - BOX_FRONT, RIDGE_REAR - g.Z)


def air_roof(g):
    """The scoop: its flanks spread a little toward its foot on the base."""
    spread = 1 + 0.3 * np.clip((cover_top(g.Z) + 0.3 - g.Y) / 0.3, 0, 1) ** 2
    roof = _crowned(g, roof_w(g.Z) * spread, roof_top(g.Z), 0.045, 0.03)
    return inter(0.012, roof, g.Z - ROOF_FRONT, ROOF_REAR - g.Z)


# Rear roll hoop: a wide black shroud over the tub behind the head. Two side plates stand on the tub's shoulders,
# longer at the foot, and a flat beam joins them across the top, its front edge a lip toward the roof bars.
HOOP_TOP = 1.05
HOOP_FOOT = 0.6
HOOP_WALL = 0.045  # the side plates' thickness
HOOP_BEAM = 0.055  # the beam's depth
hoop_out = lin((0.6, 0.388), (1.05, 0.335))  # outer half width by height
hoop_front = lin((0.6, -1.43), (0.985, -1.475), (1.0, -1.445))  # front edge z by height
hoop_rear = prof((0.6, -1.76), (0.75, -1.715), (0.9, -1.655), (1.05, -1.62))


def roll_hoop(g):
    ax = np.abs(g.X)
    wo = hoop_out(g.Y)
    outer = inter(0.05, ax - wo, g.Y - HOOP_TOP)
    inner = inter(0.03, ax - (wo - HOOP_WALL), g.Y - (HOOP_TOP - HOOP_BEAM))
    shell = np.maximum(outer, -inner)
    return inter(0.012, shell, g.Z - hoop_front(g.Y), hoop_rear(g.Y) - g.Z, HOOP_FOOT - g.Y)


def air_box_mouth(g):
    """Intake across the roof scoop's front face, over the hoop."""
    return inter(0.015, np.abs(g.X) - MOUTH[2], MOUTH[0] - g.Y, g.Y - MOUTH[1], -1.68 - g.Z)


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
    return inter(0.012, np.abs(g.X) - 0.8, 0.295 - g.Y, g.Y - 0.425, g.Z - (TAIL + 0.03))


# --- venturi tunnels -------------------------------------------------------------------------------------------------
# Two arched tunnels in the underside, either side of the gearbox keel, from ahead of the rear axle to the tail.
TUNNEL_X = (0.12, 0.545)
TUNNEL_FRONT = -2.5
TUNNEL_R = 0.1  # the arch's corner radius
tunnel_roof = prof((-2.5, 0.045), (-2.62, 0.062), (-2.9, 0.128), (-3.2, 0.205), (-3.525, 0.262))


def keel(g):
    """The floor carries on flat under the gearbox to the tail, between the tunnels."""
    return inter(0.01, np.abs(g.X) - 0.17, FLOOR_TOP - g.Y, g.Y - 0.26, TAIL - g.Z, g.Z + 2.95)


def tunnels(g):
    mid, half = (TUNNEL_X[0] + TUNNEL_X[1]) / 2, (TUNNEL_X[1] - TUNNEL_X[0]) / 2
    qx = np.abs(np.abs(g.X) - mid) - (half - TUNNEL_R)
    qy = g.Y - (tunnel_roof(g.Z) - TUNNEL_R)
    arch = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2) + np.minimum(np.maximum(qx, qy), 0) - TUNNEL_R
    return np.maximum(arch, g.Z - TUNNEL_FRONT)


# --- paint -----------------------------------------------------------------------------------------------------------
# Second colour: a stripe down each edge of the nose's centre section into the lip, an arch over the face of each front
# wing, and a stripe down the slanted shoulder on each flank of the engine cover (a row of engine gills stands out of it).
stripe_w = lin((0.862, 0.03), (0.7, 0.05), (0.3, 0.075), (-0.45, 0.075), (-0.8, 0.0))
LIP_DEPTH = 0.13
ARCH = (0.665, 0.43, 0.1, 0.555)  # red dome under the arch: inner edge x, top y, corner radius; the arch's top y
arch_back = lin((0.66, 0.6), (0.74, 0.45), (0.86, 0.2), (0.93, 0.1))
GILLS = (0.105, -2.2, 7, 0.022)  # pitch, first gill z, gills, height
GILL_LEN = 0.11  # down the cover's flank, from cover_side: across the stripe's lower half and on below it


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
    cw, lo, hi = SHOULDER
    side = cover_side(g.Z)
    grow = np.clip((-1.6 - g.Z) / 0.3, 0, 1)  # starts in a point beside the cockpit
    low = np.maximum((side + hi) - (lo + hi + 0.012) * grow, valley_floor(g.Z) + 0.02)  # never out onto the deck
    edge = cover_w(g.Z)
    saw = inter(0, (edge - cw - 0.004) - ax, ax - (edge + 0.03), low - g.Y, g.Z + 1.6, -3.4 - g.Z)
    return np.minimum(np.minimum(smin(stripe, lip, 0.02), arch), saw)


def _gill(g):
    """One gill's own coordinates: s = 0 .. 1 rearward along its pitch, t = 0 at its top end .. 1 at its foot down the
    cover's flank, the mouth line s(t) (hooked: the top end forward), and whether the point is in the row at all."""
    ax = np.abs(g.X)
    pitch, z0, n, _ = GILLS
    q = (z0 - g.Z) / pitch
    s = q - np.clip(np.floor(q), 0, n - 1)
    w = cover_w(g.Z)
    t = (cover_side(g.Z) - g.Y) / GILL_LEN
    mouth = 0.66 - 0.4 * (1 - np.clip(t, 0, 1)) ** 1.6
    row = (q > 0) & (q < n) & (ax > w - SHOULDER[0] - 0.03) & (ax < w + 0.05)
    return s, t, mouth, row


WALL = 0.06  # the gill's rear face, in pitches: about one grid cell, so the mesh keeps it


def _gill_high(t):
    # nothing at either end, fullest below the middle
    return GILLS[3] * np.maximum(np.sin(np.pi * np.clip(t / 1.12, 0, 1) ** 0.8), 0) ** 1.5


def cover_gills(g):
    """Height of the engine gills on each flank of the cover: a hood standing out sideways, rising rearward to its
    mouth, then a steep rear face. The mouth faces the tail, so from the front only the painted hoods show."""
    s, t, mouth, row = _gill(g)
    hood = np.minimum(0.5, mouth - 0.04)  # its length, in pitches
    rise = np.clip((s - (mouth - hood)) / hood, 0, 1)
    fall = np.clip((mouth - s) / WALL, 0, 1)
    return np.where(row, _gill_high(t) * rise * fall, 0)


def gill_mouths(g):
    """The open rear face of each gill, below its lip, and the cover in its shadow right behind: dark. The lip and the
    hood stay paint, so nothing dark shows from the front."""
    s, t, mouth, row = _gill(g)
    pitch = GILLS[0]
    behind = 0.4 * _gill_high(t)
    d = inter(0, (mouth - 0.7 * WALL - s) * pitch, (s - mouth) * pitch - behind, (0.1 - t) * GILL_LEN, (t - 1.08) * GILL_LEN)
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
        ('add', keel(g), BODY, 0.01),
        ('cut', valley(g), BODY, 0.02),
        ('bump', cover_gills(g), BODY, 0),
        ('paint', accent(g), ACCENT, 0),
        ('paint', gill_mouths(g), DARK, 0),
        ('paint', nose_underside(g), DARK, 0),
        ('add', channel_mesh(g), GRILLE, 0.006),
        ('add', air_base(g), BLACK, 0.01),
        ('add', air_roof(g), CARBON, 0.012),
        ('cut', well(g, FRONT_HUB, 0.335, 0.297, 0.605), DARK, 0.012),
        ('cut', well(g, REAR_HUB, 0.355, 0.318, 0.575), DARK, 0.012),
        ('cut', tunnels(g), CARBON, 0.008),
        ('cut', cockpit(g), COCKPIT, 0.02),
        ('add', roll_hoop(g), BLACK, 0.008),
        ('cut', wing_louvre(g), DARK, 0.006),
        ('cut', lamp_pocket(g), LAMP, 0.004),
        ('cut', air_box_mouth(g), DARK, 0.008),
        ('cut', tail_panel(g), GRILLE, 0.01),
        ('cut', side_outlet(g), DARK, 0.008),
        ('cut', rear_vent(g), DARK, 0.01),
    ]


def body_scene(grid):
    return Scene(grid).apply(body_ops(grid))
