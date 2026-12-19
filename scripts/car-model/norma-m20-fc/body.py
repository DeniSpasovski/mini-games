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
BODY, DARK, COCKPIT, GRILLE, ACCENT, CARBON, LAMP, BLACK, SHIELD = 0, 1, 2, 3, 4, 5, 6, 7, 8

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
# Half width in plan: a shield, wide from the cockpit to the front axle line, then tapering to a blunt prow.
tub_w = prof(
    (0.862, 0.14), (0.85, 0.17), (0.8, 0.2), (0.6, 0.25), (0.4, 0.32), (0.2, 0.365), (0.0, 0.39), (-0.2, 0.405),
    (-0.5, 0.425), (-0.75, 0.45), (-1.2, 0.48), (-1.75, 0.49),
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
    (-1.75, 0.49), (-2.0, 0.46), (-2.3, 0.4), (-2.6, 0.34), (-2.9, 0.29), (-3.2, 0.24), (-3.525, 0.2),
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


def channel_floor(g):
    """Painted floor of the shallow channel between a flank and its wing, from the lip back."""
    ax = np.abs(g.X)
    top = base_top(g.Z) - 0.045
    return inter(
        0.008, (base_w(g.Z) - 0.03) - ax, ax - (pont_in(g.Z) + 0.03), g.Y - top, under(g.Z) - g.Y, g.Z - 0.8, -0.45 - g.Z
    )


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
# Plan edge: close to the tub behind the front wheel (an open channel there, the floor shows in it), then a sharp sweep
# out to full width from mid car to the tail.
pod_out = prof(
    (-0.36, 0.44), (-0.6, 0.46), (-0.85, 0.5), (-1.0, 0.58), (-1.1, 0.7), (-1.2, 0.82), (-1.3, 0.89),
    (-1.4, 0.92), (-1.5, HALF_W), (-3.44, HALF_W), (-3.5, 0.915), (-3.525, 0.88),
)
pod_top = prof(
    (-0.36, 0.55), (-0.6, 0.525), (-1.0, 0.478), (-2.2, 0.47), (-3.0, 0.48), (-3.525, 0.47),
)
# Underside: flat floor, then the diffuser rises behind the rear wheels.
pod_bottom = lin((-3.06, FLOOR_TOP), (-3.07, 0.115), (-3.525, 0.19))
TAIL = -3.525


# Beside the cockpit each pod rises to a rounded crown, with a groove between it and the tub; behind the cockpit it
# sinks back to the deck under the rear wing humps.
pod_crown = prof((-0.36, 0.52), (-0.6, 0.545), (-0.9, 0.555), (-1.5, 0.555), (-2.0, 0.55), (-2.3, 0.53), (-2.6, 0.47))
POD_GROOVE = 0.035  # the groove's width along the tub


def pods(g):
    ax = np.abs(g.X)
    edge = np.where(g.Z > TUB_REAR, tub_w(g.Z), cover_w(g.Z)) + POD_GROOVE
    width = pod_out(g.Z) - edge
    v = np.clip((ax - edge) / np.maximum(width, 1e-3), 0, 1)
    wide = np.clip((width - 0.03) / 0.34, 0, 1)  # the crown grows with the pod: none on the strip along the tub
    base = pod_top(g.Z)
    top = base + np.maximum(pod_crown(g.Z) - base, 0) * (1 - np.abs(2 * v - 1) ** 4) * wide * wide * (3 - 2 * wide)
    d = inter(0.045, ax - pod_out(g.Z), g.Y - top, pod_bottom(g.Z) - g.Y)
    return inter(0.015, d, TAIL - g.Z, g.Z + 0.36)


# --- rear wings (humps over the rear wheels) -------------------------------------------------------------------------
rear_in = prof(
    (-2.18, 0.9), (-2.25, 0.74), (-2.35, 0.6), (-2.5, 0.53), (-2.7, 0.5), (-3.0, 0.5), (-3.525, 0.5),
)
rear_top = prof(
    (-2.18, 0.44), (-2.3, 0.5), (-2.4, 0.565), (-2.55, 0.622), (-2.7, 0.645), (-2.85, 0.64),
    (-3.0, 0.618), (-3.2, 0.588), (-3.4, 0.558), (-3.525, 0.545),
)
HUMP_SLOPE = 0.9  # on the car's left the hump's inner flank runs down to the engine cover at this slope


def rear_wings(g):
    ax = np.abs(g.X)
    rin = rear_in(g.Z) - 0.03
    left = inter(0.075, (cover_w(g.Z) - 0.01) - ax, g.Y - (rear_top(g.Z) - HUMP_SLOPE * np.maximum(rin - ax, 0)))
    right = inter(0.075, rear_in(g.Z) - ax, g.Y - rear_top(g.Z))
    d = inter(0.04, np.where(g.X > 0, left, right), ax - HALF_W, 0.3 - g.Y)
    return inter(0.015, d, TAIL - g.Z, g.Z + 2.18)


# On the car's right the deck drops into the exhaust bay between the engine cover and the rear wing (a bare metal heat
# shield, `bay_shield`); the exhaust comes up out of its floor (parts.py).
valley_floor = prof((-2.1, 0.52), (-2.3, 0.41), (-3.2, 0.4), (-3.42, 0.5))


def valley(g):
    ax = np.abs(g.X)
    out = np.minimum(rear_in(g.Z) - 0.03, cover_w(g.Z) + 0.24)
    f = np.clip((ax - (out - 0.12)) / 0.12, 0, 1)
    vf = valley_floor(g.Z)
    floor = vf + (0.475 - vf) * f * f * (3 - 2 * f)
    return inter(0.02, (cover_w(g.Z) + 0.002) - ax, ax - out, floor - g.Y, g.Z + 2.12, -3.42 - g.Z, g.X)


GROOVE_FLAT = 0.035  # level strip at the wall's foot, so the gill hoods stand clear of the flank


def groove(g):
    """The same wall on the car's left: there the rear wing's inner flank runs straight down to the wall's foot, so
    both flanks of the cover (and their gills) stand as tall."""
    ax = np.abs(g.X)
    w = cover_w(g.Z)
    rin = rear_in(g.Z) - 0.03
    out = np.minimum(rin, w + 0.24)
    crest = np.maximum(0.475, rear_top(g.Z) - HUMP_SLOPE * np.maximum(rin - out, 0))
    vf = valley_floor(g.Z)
    floor = vf + (crest - vf) * np.clip((ax - w - GROOVE_FLAT) / (out - w - GROOVE_FLAT), 0, 1)
    return inter(0.02, (w + 0.002) - ax, ax - out, floor - g.Y, g.Z + 2.12, -3.42 - g.Z, -g.X)


def wall_foot(g):
    """Plan line of the crease where the cover's side wall turns into the bay's floor (right) or the wing's flank
    (left): the border of the wall's paint. The gill hoods stand out of the wall and belong to it."""
    return cover_w(g.Z) + 0.008 + 1.3 * cover_gills(g)


def bay_shield(g):
    """The bay's floor and its outer wall, bare metal; the engine cover's flank stays paint."""
    return inter(0, valley(g) - 0.006, wall_foot(g) - np.abs(g.X))


# --- engine cover + air box ------------------------------------------------------------------------------------------
# Air box, two parts on the centre line behind the head. The base is black: a wide low collar at the roll hoop that
# sweeps in to a flat-topped ridge, which runs on down the engine cover to the wing mounts. The roof is a narrower
# carbon scoop standing on the front of it, its mouth over the hoop.
BOX_FRONT = -1.56
RIDGE_REAR = -3.2
RIDGE_UP = 0.075  # the ridge stands this far above the cover
collar_w = prof((-1.56, 0.33), (-1.8, 0.25), (-2.0, 0.18), (-2.2, 0.125), (-2.5, 0.105))
collar_up = prof((-1.56, 0.13), (-1.8, 0.105), (-2.0, 0.085), (-2.2, RIDGE_UP))
collar_round = lin((-1.56, 0.04), (-1.95, 0.012))  # how far the top's edge sits below its middle
ROOF_FRONT = -1.5
ROOF_REAR = -2.2
roof_w = prof(
    (-1.5, 0.118), (-1.6, 0.128), (-1.82, 0.128), (-1.98, 0.11), (-2.08, 0.085), (-2.16, 0.05), (-2.2, 0.0),
)
roof_top = prof((-1.5, 1.11), (-1.58, 1.14), (-1.7, 1.145), (-1.85, 1.1), (-2.0, 1.01), (-2.12, 0.895), (-2.2, 0.78))
MOUTH = (1.056, 1.118, 0.098)  # y from, y to, half width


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
hoop_out = lin((0.6, 0.47), (1.05, 0.4))  # outer half width by height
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
    f = np.clip((g.Z + 2.36) / 0.2, 0, 1)
    return inter(0.01, np.abs(g.Y - 0.31) - (0.012 + 0.026 * np.sin(np.pi * f**0.6)), -2.36 - g.Z, g.Z + 2.16, 0.895 - np.abs(g.X))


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
stripe_w = lin((0.862, 0.025), (0.7, 0.035), (0.3, 0.05), (-0.45, 0.05), (-0.8, 0.0))
LIP_DEPTH = 0.13
ARCH = (0.665, 0.43, 0.1, 0.555)  # red dome under the arch: inner edge x, top y, corner radius; the arch's top y
arch_back = lin((0.66, 0.6), (0.74, 0.45), (0.86, 0.2), (0.93, 0.1))
GILLS = (0.105, -2.2, 7, 0.022)  # pitch, first gill z, gills, height
STRIPE_Z = (-1.72, -3.4)  # the cover stripe: from the roll hoop's foot to the wing mounts
GILL_LEN = 0.11  # down the cover's flank, from cover_side: across the stripe's lower half and on below it


def accent(g):
    ax = np.abs(g.X)
    w = tub_w(g.Z)
    red = w - stripe_w(g.Z)  # the centre section stays body colour inside this
    stripe = inter(0, red - ax, ax - (w + 0.02), -0.8 - g.Z, g.Z - 0.9, (tub_side(g.Z) - 0.13) - g.Y)  # not down the side walls
    lip = inter(0, (BASE_FRONT - LIP_DEPTH) - g.Z, red - ax, ax - (ARCH[0] + 0.01), g.Y - 0.37)
    x0, y0, r, top = ARCH
    qx, qy = (x0 + r) - ax, g.Y - (y0 - r)
    dome = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) - r + np.minimum(np.maximum(qx, qy), 0)
    arch = inter(0, -dome, g.Y - top, arch_back(ax) - g.Z, (pont_in(g.Z) - 0.03) - ax)
    cw, lo, hi = SHOULDER
    edge = cover_w(g.Z)
    ends = np.maximum(g.Z - STRIPE_Z[0], STRIPE_Z[1] - g.Z)
    # The cover's slanted shoulder and, below it, its side wall, down to the crease at the wall's foot.
    saw = inter(0, (edge - cw - 0.004) - ax, ax - wall_foot(g), 0.33 - g.Y, ends)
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
    row = (q > 0) & (q < n) & (ax > w - SHOULDER[0] - 0.03) & (ax < w + 0.035)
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


# Radiator intake: an opening in the forward face of each pod's sweep out, with the core set back from the skin.
RAD_X = (0.535, 0.87)  # the opening, across the car (the skin outside it is HALF_W)
RAD_Y = (0.11, 0.42)
RAD_DEPTH = 0.05  # the core, behind the pod's face
RAD_R = 0.028  # corner radius


def _rad(g):
    """(the opening's outline seen from ahead, depth behind the pod's forward face) at each point."""
    ax = np.abs(g.X)
    h = 0.01
    slope = (pod_out(g.Z - h) - pod_out(g.Z + h)) / (2 * h)
    depth = (pod_out(g.Z) - ax) / np.sqrt(1 + slope**2)
    outline = inter(RAD_R, RAD_X[0] - ax, ax - RAD_X[1], RAD_Y[0] - g.Y, g.Y - RAD_Y[1])
    return np.maximum(np.maximum(outline, g.Z + 0.7), -1.5 - g.Z), depth


def radiator_intake(g):
    outline, depth = _rad(g)
    return smax(outline, depth - RAD_DEPTH, 0.006)


def radiator_core(g):
    """The pocket's back wall is the core's mesh."""
    outline, depth = _rad(g)
    return np.maximum(outline - 0.01, np.abs(depth - RAD_DEPTH) - 0.004)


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
        ('add', channel_floor(g), BODY, 0.012),
        ('add', keel(g), BODY, 0.01),
        ('cut', valley(g), BODY, 0.02),
        ('cut', groove(g), BODY, 0.02),
        ('bump', cover_gills(g), BODY, 0),
        ('paint', accent(g), ACCENT, 0),
        ('paint', bay_shield(g), SHIELD, 0),
        ('paint', gill_mouths(g), DARK, 0),
        ('paint', nose_underside(g), DARK, 0),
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
        ('cut', radiator_intake(g), DARK, 0.006),
        ('paint', radiator_core(g), GRILLE, 0),
        ('cut', rear_vent(g), DARK, 0.01),
    ]


def body_scene(grid):
    return Scene(grid).apply(body_ops(grid))
