"""
Norma M20 FC bodywork as signed-distance volumes (sdfkit.py), shaped to photos of the single-seat hill-climb car: its
corners were measured from several photos at once (looked at and measured, never shipped), the wheelbase and the tail
come from the maker's drawing.

Drawing frame: x = left, y = up from the ground, z = forward with z = 0 at the FRONT AXLE (build.py shifts the result so
the game's z = 0 is the centre of mass). Overall: splitter z 1.0 .. wing -3.7, body 1.86 m wide, wing 2.02 m, wheelbase 2.735 m.

Volumes: nose + tub + engine cover (one section with a crisp knee along the stripe), flanks from the swept lip up to
it, front wings, side pods + rear deck, rear wings, air box, roll hoop fairings. `shade_ops` = the skin before its
openings are cut (what the paint is shaded from), `body_ops` = the finished body.
Paint: `accent` marks the second colour (stripes); a thin dark line runs round it. Both are cut exactly in the mesh.
"""

import numpy as np

from sdfkit import Points, inter, lin, prof, smax, smin

# Labels of the faces (index into SHELL in build.py).
BODY, DARK, COCKPIT, GRILLE, ACCENT, CARBON, LAMP, BLACK, SHIELD, LINE, GLOSS = range(11)
SMOOTH = ('body', 'trim', 'carbon', 'gloss')  # parts shaded from the exact skin (shell_normals.py)
RELAX = True
CUTS = True  # and an opening's walls from the body with its openings

WHEELBASE = 2.735
FRONT_R = 0.2875
REAR_R = 0.3
FRONT_HUB = (0.0, FRONT_R)
REAR_HUB = (-WHEELBASE, REAR_R)
HALF_W = 0.93
FLOOR_TOP = 0.05
TAIL = -3.525
# The splitter is raised at the nose; the floor comes down to its running height behind the front wheels.
floor_top = lin((0.3, 0.108), (-0.36, FLOOR_TOP))


def bend_from(part, p):
    """Degrees between a vertex's own normal and the faces beside it from which the faces decide its shading."""
    return np.full(len(p), 10.0)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def slope(f, z, h=0.004):
    return (f(z + h) - f(z - h)) / (2 * h)


# --- nose, tub and engine cover ----------------------------------------------------------------------------------
# One section from the lip to the cockpit: the bonnet inside the knee, a steep facet below it (the yellow stripe) down
# to the lower edge, then the wall. (x, y) of each edge along the car.
knee_x = prof((0.93, 0.15), (0.653, 0.197), (0.3, 0.245), (-0.1, 0.295), (-0.376, 0.33), (-0.6, 0.38), (-0.73, 0.42), (-1.0, 0.44), (-1.75, 0.445))
knee_y = prof((0.93, 0.33), (0.653, 0.442), (0.3, 0.532), (0.0, 0.586), (-0.376, 0.638), (-0.73, 0.668), (-1.1, 0.7), (-1.45, 0.735), (-1.6, 0.72), (-1.72, 0.665), (-1.84, 0.57))
low_x = prof((0.93, 0.19), (0.753, 0.228), (0.305, 0.287), (-0.1, 0.355), (-0.4, 0.425), (-0.7, 0.479), (-1.0, 0.495), (-1.75, 0.49), (-1.84, 0.468))
low_y = prof((0.93, 0.3), (0.753, 0.339), (0.305, 0.463), (-0.1, 0.527), (-0.4, 0.562), (-0.7, 0.59), (-1.2, 0.6), (-1.6, 0.585), (-1.84, 0.5))
bonnet = prof((0.93, 0.332), (0.763, 0.408), (0.492, 0.507), (0.159, 0.588), (-0.025, 0.63), (-0.264, 0.682), (-0.45, 0.709), (-0.6, 0.717), (-0.75, 0.715), (-1.5, 0.74), (-1.84, 0.57))
TUB_REAR = -1.75

# The lip runs straight across the bonnet and sweeps back to the front wings on either side, drooping a little.
def lip_z(ax):
    return 0.914 - 0.6 * np.sqrt(np.maximum(ax - 0.15, 0) ** 2 + 0.02**2) + 0.012


lip_y = lin((0.15, 0.33), (0.56, 0.296))
chin_y = lin((0.16, 0.305), (0.3, 0.262), (0.56, 0.205))  # the black underside's front edge


def under(ax, z):
    """Underside of the nose: carried clear of the splitter back to the front axle line, then down to the floor."""
    t = smooth((z - 0.2) / 0.36)
    return floor_top(z) + (chin_y(ax) - floor_top(z)) * t


def front_edge(g, ax):
    """The lip: paint down to its edge, then the black chin that leans back under it."""
    drop = np.maximum(lip_y(ax) - g.Y, 0)
    return (g.Z - lip_z(ax) + 0.35 * drop) * 0.86


def nose(g):
    ax = np.abs(g.X)
    kx, ky, lx, ly = knee_x(g.Z), knee_y(g.Z), low_x(g.Z), low_y(g.Z)
    # Toward the cockpit the bonnet swells in the middle, with a hollow on either side of it.
    u = np.clip(ax / kx, 0, 1)
    swell = smooth((0.45 - g.Z) / 0.55)
    shape = (1 - u**2.2) * (1 - swell) + (1 - smooth(u * 1.12)) * swell
    top = g.Y - (ky + (bonnet(g.Z) - ky) * shape)
    size = np.hypot(lx - kx, ky - ly)
    facet = ((ax - kx) * (ky - ly) + (g.Y - ky) * (lx - kx)) / size
    wall = (ax - lx - 0.12 * (ly - g.Y)) * 0.99
    d = inter(0.012, top * 0.96, facet, wall)
    d = smax(d, front_edge(g, ax), 0.008)
    return inter(0.012, d, under(ax, g.Z) - g.Y, TUB_REAR - 0.1 - g.Z)


# --- flanks ----------------------------------------------------------------------------------------------------------
# From the lip the flanks climb to the radiator channel, more steeply beside the front wings than beside the bonnet.
climb = prof((-0.05, -0.02), (0.0, 0.0), (0.15, 0.068), (0.44, 0.152), (0.7, 0.215), (0.85, 0.235), (1.1, 0.24))
FLANK_REAR = -0.13


def flank_top(ax, z):
    return lip_y(ax) + climb(lip_z(ax) - z) * (0.3 + 0.7 * smooth((ax - 0.2) / 0.26))


def flanks(g):
    ax = np.abs(g.X)
    d = smax((g.Y - flank_top(ax, g.Z)) * 0.93, front_edge(g, ax), 0.008)
    return inter(0.02, d, under(ax, g.Z) - g.Y, ax - wing_mid(g.Z), FLANK_REAR - g.Z)


# --- front wings -----------------------------------------------------------------------------------------------------
# Egg-shaped: the point of the plan is near the inner side, the outer side sweeps back from it. Behind the wheel a
# panel closes the wing, its rear edge raked.
wing_in = prof((0.845, 0.635), (0.83, 0.605), (0.79, 0.578), (0.72, 0.562), (0.5, 0.552), (0.0, 0.55), (-0.2, 0.556), (-0.4, 0.6), (-0.58, 0.68))
wing_out = prof((0.845, 0.66), (0.83, 0.71), (0.79, 0.762), (0.72, 0.808), (0.6, 0.856), (0.45, 0.895), (0.3, 0.918), (0.1, HALF_W), (-0.6, HALF_W))
wing_top = prof((0.845, 0.1), (0.838, 0.24), (0.82, 0.345), (0.785, 0.43), (0.73, 0.497), (0.65, 0.55), (0.56, 0.584), (0.43, 0.612), (0.28, 0.63), (0.1, 0.638), (-0.1, 0.635), (-0.3, 0.618), (-0.43, 0.598), (-0.58, 0.562))
wing_rear = lin((0.08, -0.355), (0.3, -0.45), (0.56, -0.578))  # by height
WING_FRONT = 0.845


def wing_mid(z):
    return (wing_in(z) + wing_out(z)) / 2


def egg(g, xin, xout, top, rin, rout):
    """A section with an elliptic shoulder on either side of its top; the field is scaled down where it climbs along the car."""
    ax = np.abs(g.X)
    x0, x1, t = xin(g.Z), xout(g.Z), top(g.Z)
    half = (x1 - x0) / 2
    sides = []
    for edge, r, side in ((ax - x1, rout, slope(xout, g.Z)), (x0 - ax, rin, slope(xin, g.Z))):
        r = np.minimum(r(g.Z), half * 0.97)
        qx, qy = edge + r, (g.Y - t) + r
        px, py = np.maximum(qx, 0), np.maximum(qy, 0)
        n = np.maximum(np.hypot(px, py), 1e-6)
        both = np.minimum(np.maximum(qx, qy), 0)
        wx = np.where(both < 0, (qx > qy) * 1.0, px / n)
        wy = np.where(both < 0, (qx <= qy) * 1.0, py / n)
        sides.append((n + both - r) / np.sqrt(1 + (wx * side) ** 2 + (wy * slope(top, g.Z)) ** 2))
    return np.maximum(*sides)


wing_round_out = lin((0.8, 0.19), (0.5, 0.15), (0.25, 0.09), (0.0, 0.06), (-0.5, 0.05))
wing_round_in = lin((0.8, 0.16), (0.5, 0.12), (0.0, 0.1), (-0.5, 0.07))


def front_wing(g):
    d = egg(g, wing_in, wing_out, wing_top, wing_round_in, wing_round_out)
    d = inter(0.01, d, floor_top(g.Z) - 0.012 - g.Y, g.Z - WING_FRONT)
    return smax(d, (wing_rear(g.Y) - g.Z) * 0.9, 0.012)


# The louvred panel on top lets the air out of the wheel arch: its corners (x, z), the rebate its frame lies in, and the
# opening through to the tyre, which runs down behind it to VENT_FOOT. parts.py lays the frame and the slats in it.
PANEL = ((0.652, 0.115), (0.842, 0.105), (0.868, -0.425), (0.728, -0.43))
PANEL_DEEP = 0.004
PANEL_LEDGE = 0.008
VENT_FOOT = 0.4


def panel_plan(x, z, inset=0.0):
    """The panel's outline from above (negative inside)."""
    d = np.full(np.broadcast_shapes(np.shape(x), np.shape(z)), -1.0, np.float32)
    n = len(PANEL)
    for i in range(n):
        (x0, z0), (x1, z1) = PANEL[i], PANEL[(i + 1) % n]
        size = np.hypot(x1 - x0, z1 - z0)
        d = smax(d, ((z0 - z1) * (x - x0) + (x1 - x0) * (z - z0)) / size, 0.02)
    return d + inset


def wing_panel(g):
    ax = np.abs(g.X)
    skin = egg(g, wing_in, wing_out, wing_top, wing_round_in, wing_round_out)
    rebate = inter(0.002, panel_plan(ax, g.Z), -PANEL_DEEP - skin)
    return np.minimum(rebate, inter(0.004, panel_plan(ax, g.Z, PANEL_LEDGE), VENT_FOOT - g.Y))


# --- side pods + rear deck -------------------------------------------------------------------------------------------
# Each pod starts with the radiator mouth behind the front wing and grows to full width at mid car. A crease runs along
# its side; below it the side tucks in, and the bottom panel is black.
POD_FRONT = -0.655
pod_out = prof((-0.62, 0.7), (-0.7, 0.735), (-0.9, 0.805), (-1.15, 0.862), (-1.4, 0.9), (-1.7, 0.925), (-2.0, HALF_W), (-3.0, HALF_W), (-3.4, 0.92), (-3.525, 0.9))
pod_top = prof((-0.62, 0.525), (-0.9, 0.53), (-1.3, 0.515), (-1.8, 0.475), (-2.2, 0.462), (-3.0, 0.465), (-3.525, 0.455))
pod_edge = prof((-0.62, 0.5), (-0.9, 0.505), (-1.3, 0.49), (-1.8, 0.46), (-2.2, 0.455), (-3.525, 0.45))  # height at the outer edge
pod_bottom = lin((-3.06, FLOOR_TOP), (-3.07, 0.115), (-3.525, 0.19))
CREASE = 0.405
TUCK = lin((0.05, 0.05), (0.236, 0.034), (0.27, 0.012), (0.33, 0.004), (CREASE, 0.0), (0.46, 0.004), (0.7, 0.03))


def pod_tuck(g):
    return TUCK(g.Y) * smooth((g.Z + 2.75) / 0.2)


def pods(g):
    ax = np.abs(g.X)
    x0 = low_x(g.Z) + (cover_w(g.Z) - low_x(g.Z)) * smooth((TUB_REAR + 0.05 - g.Z) / 0.1)
    v = np.clip((ax - x0) / np.maximum(pod_out(g.Z) - x0, 0.05), 0, 1)
    top = pod_top(g.Z) + (pod_edge(g.Z) - pod_top(g.Z)) * v**2
    tuck = pod_tuck(g)
    # beside the rear wing the pod steps back behind its side: two faces that nearly coincide blend into a ripple
    side = (ax - pod_out(g.Z) + tuck + 0.03 * smooth((-2.2 - g.Z) / 0.25)) * 0.95
    d = smax(side, g.Y - top, 0.045)
    return inter(0.012, d, pod_bottom(g.Z) - g.Y, TAIL - g.Z, g.Z - POD_FRONT)


black_line = lin((-0.6, 0.228), (-1.5, 0.232), (-2.0, 0.2), (-2.4, 0.09))  # the black bottom panel's upper edge


def bottom_panel(g):
    return inter(0, g.Y - black_line(g.Z), 0.7 - np.abs(g.X), g.Z + 0.62, -2.42 - g.Z)


# --- rear wings ------------------------------------------------------------------------------------------------------
# Blunt: from above a leaf whose point is at the outer side, from the side a steep front face and a flat top.
hump_in = prof((-1.95, 0.81), (-2.02, 0.755), (-2.1, 0.695), (-2.19, 0.638), (-2.33, 0.578), (-2.47, 0.545), (-2.68, 0.518), (-3.0, 0.515), (-3.525, 0.52))
hump_out = prof((-1.95, 0.81), (-2.05, 0.838), (-2.14, 0.868), (-2.25, 0.897), (-2.37, 0.917), (-2.6, HALF_W), (-3.0, HALF_W), (-3.4, 0.92), (-3.525, 0.9))
hump_top = prof((-1.95, 0.638), (-2.1, 0.652), (-2.3, 0.664), (-2.6, 0.668), (-2.85, 0.655), (-3.05, 0.625), (-3.25, 0.585), (-3.525, 0.54))
HUMP_FRONT = -2.0
spread = lin((-2.6, 0.12), (-2.2, 0.28), (-1.95, 0.35))  # how far the face leans out toward its foot
HUMP_SLOPE = 1.1  # on the car's left the inner flank runs down to the engine cover at about this slope from here back


def rear_wings(g):
    ax = np.abs(g.X)
    foot = np.maximum(0.645 - g.Y, 0)
    lean = np.where(g.X > 0, spread(g.Z) + (1 / HUMP_SLOPE - 0.12) * smooth((-2.35 - g.Z) / 0.45), spread(g.Z))
    xin = hump_in(g.Z) - foot * lean
    xout = hump_out(g.Z) + foot * 0.25
    a = (xin - ax) / np.sqrt(1 + lean**2 + slope(hump_in, g.Z) ** 2)
    b = (ax - smin(xout, HALF_W - pod_tuck(g) * smooth((0.5 - g.Y) / 0.08), 0.05)) / np.sqrt(1 + slope(hump_out, g.Z) ** 2)
    crown = 0.012 * np.clip((ax - 0.72) / 0.21, -1, 1) ** 2
    front = (g.Z - (HUMP_FRONT + 0.3 * foot)) * 0.92
    d = smax(smax(a, front, 0.035), g.Y - (hump_top(g.Z) - crown), 0.03)
    return inter(0.012, smax(d, b, 0.045), np.where(g.Z < -2.2, pod_bottom(g.Z), 0.3) - g.Y, TAIL - g.Z)


def side_and_wings(g):
    # their sides run on into one another: only a small blend there
    return smin(pods(g), rear_wings(g), 0.02 - 0.016 * smooth((np.abs(g.X) - 0.82) / 0.05))


# --- engine cover ----------------------------------------------------------------------------------------------------
# Behind the cockpit the stripe's facet leans out over a wall with the engine gills; inside it a cheek swells up beside
# the black ridge and tapers to a point toward the tail.
cover_w = prof((-1.6, 0.49), (-1.784, 0.482), (-2.0, 0.437), (-2.24, 0.372), (-2.455, 0.31), (-2.593, 0.269), (-2.724, 0.233), (-2.91, 0.188), (-3.2, 0.165), (-3.525, 0.16))
cover_side = prof((-1.75, 0.572), (-2.0, 0.564), (-2.4, 0.545), (-2.8, 0.512), (-3.1, 0.482), (-3.525, 0.45))  # the facet's lower edge
cover_top = prof((-1.6, 0.735), (-1.8, 0.735), (-2.1, 0.725), (-2.4, 0.69), (-2.7, 0.64), (-3.0, 0.575), (-3.3, 0.525), (-3.525, 0.49))
FACET = lin((-3.0, 0.045), (-2.6, 0.058), (-1.75, 0.075))  # plan width of the facet
FACET_UP = lin((-3.0, 0.036), (-2.4, 0.055), (-1.75, 0.068))
COVER_FRONT = -1.6  # it starts inside the tub, so the two run into one another without a step
cheek_on = lin((-2.95, 0.0), (-2.6, 0.75), (-2.2, 1.0))


def cover(g):
    ax = np.abs(g.X)
    w, s, f, up = cover_w(g.Z), cover_side(g.Z), FACET(g.Z), FACET_UP(g.Z)
    facet = ((ax - (w - f)) * up + (g.Y - (s + up)) * f) / np.hypot(f, up)
    ledge = w - f - 0.012
    t = np.clip((ledge - ax) / np.maximum(ledge - collar_w(g.Z), 0.03), 0, 1)
    swell = np.maximum(cover_top(g.Z) - s - up, 0.01) * cheek_on(g.Z)
    top = g.Y - (s + up + 0.004 + swell * smooth(t * 1.35))
    wall = ax - w - 0.06 * (s - g.Y)
    d = inter(0.008, smax(top * 0.8, facet, 0.006), wall)
    return inter(0.01, d, 0.3 - g.Y, TAIL - g.Z, g.Z - COVER_FRONT)


# On the car's right the deck drops into the exhaust bay between the engine cover and the rear wing (a bare metal heat
# shield, `bay_shield`); the exhaust comes up out of its floor (parts.py).
valley_floor = prof((-2.22, 0.5), (-2.4, 0.41), (-2.7, 0.38), (-2.88, 0.4), (-2.95, 0.47))


def valley(g):
    ax = np.abs(g.X)
    x0 = cover_w(g.Z) + 0.012
    x1 = lin((-2.24, 0.5), (-2.4, 0.505), (-2.95, 0.5))(g.Z)
    qx = np.maximum(x0 - ax, ax - x1)
    end = np.maximum(g.Z + 2.24, -2.9 - g.Z)
    d = smax(qx, end, 0.07)
    return inter(0.02, d, valley_floor(g.Z) - g.Y, g.X)


def bay_shield(g):
    return inter(0, valley(g) - 0.004, g.Y - np.minimum(valley_floor(g.Z) + 0.014, 0.462))


def wall_foot(g):
    """Plan line of the crease where the cover's side wall turns into the deck: the border of the wall's paint."""
    return cover_w(g.Z) + 0.012 + 0.014 * smooth((g.Z + 1.88) / 0.05) + 1.3 * cover_gills(g)


# Air box, two parts on the centre line behind the head. The base is painted in the livery's line colour: a collar at the
# roll hoop that sweeps in to a flat-topped ridge, narrowing down the engine cover. The roof is a carbon scoop standing on
# the front of it.
BOX_FRONT = -1.56
RIDGE_REAR = -2.86
collar_w = prof((-1.56, 0.3), (-1.75, 0.22), (-1.95, 0.15), (-2.225, 0.106), (-2.61, 0.074), (-2.86, 0.05))
ridge_top = prof((-1.56, 0.86), (-1.8, 0.835), (-2.0, 0.812), (-2.2, 0.795), (-2.5, 0.755), (-2.86, 0.7))
ROOF_FRONT = -1.575
ROOF_REAR = -2.16
roof_w = prof((-1.5, 0.118), (-1.65, 0.12), (-1.8, 0.117), (-1.95, 0.102), (-2.06, 0.076), (-2.13, 0.042), (-2.16, 0.0))
roof_top = prof((-1.5, 1.07), (-1.6, 1.088), (-1.7, 1.085), (-1.82, 1.05), (-1.95, 0.97), (-2.06, 0.88), (-2.16, 0.78))
MOUTH_FOOT = 0.94


def _crowned(g, w, top, shoulder, k):
    """A volume with a crowned top: `top` on the centre line, down by `shoulder` at its edge |x| = w."""
    u = np.clip(np.abs(g.X) / np.maximum(w, 1e-3), 0, 1)
    return inter(k, np.abs(g.X) - w, g.Y - (top - shoulder * u**2.5), 0.45 - g.Y)


def air_base(g):
    lean = 1 + 0.35 * np.clip((ridge_top(g.Z) - g.Y) / 0.12, 0, 1)
    base = _crowned(g, collar_w(g.Z) * lean, ridge_top(g.Z), 0.006, 0.01)
    return inter(0.012, base * 0.95, g.Z - BOX_FRONT, RIDGE_REAR - g.Z)


def _scoop(g):
    foot = 1 + 0.25 * np.clip((1.0 - g.Y) / 0.25, 0, 1) ** 1.5
    return _crowned(g, roof_w(g.Z) * foot, roof_top(g.Z), 0.03, 0.045)


def air_roof(g):
    """The scoop, right behind the hoop: its flanks spread a little toward its foot on the base."""
    return inter(0.012, _scoop(g) * 0.9, g.Z - ROOF_FRONT, ROOF_REAR - g.Z)


def air_box_mouth(g):
    """Intake over the whole front of the scoop, above the hoop: it leaves a lip of even thickness."""
    return inter(0.012, _scoop(g) + 0.01, MOUTH_FOOT - g.Y, -1.74 - g.Z)


def mount_bowl(g):
    """The black well at the end of the engine cover where the rear wing's mounts stand."""
    r = np.hypot(np.abs(g.X) / 0.148, np.maximum(g.Z + 2.99, 0) / 0.15)
    return inter(0.012, (r - 1) * 0.14, 0.462 - g.Y, -3.44 - g.Z)


def bowl_rim(g):
    r = np.hypot(np.abs(g.X) / 0.166, np.maximum(g.Z + 2.99, 0) / 0.17)
    return inter(0, (r - 1) * 0.16, 0.44 - g.Y, -3.6 - g.Z)


# --- roll hoop fairings ----------------------------------------------------------------------------------------------
# A black plate on either side behind the main hoop: it leans in with the hoop's leg and sweeps back down to the cover.
HOOP_FOOT = 0.6
HOOP_TOP = 1.0
hoop_x = lin((0.6, 0.445), (0.735, 0.425), (1.0, 0.215))  # the leg's centre line by height
hoop_z = lin((0.6, -1.49), (1.0, -1.54))
hoop_back = prof((0.6, -1.93), (0.7, -1.845), (0.85, -1.7), (0.95, -1.61), (1.0, -1.565))


def fairings(g):
    ax = np.abs(g.X)
    at = hoop_x(g.Y) - 0.15 * np.maximum(hoop_z(g.Y) - g.Z, 0)
    plate = (np.abs(ax - at) - 0.009) / np.sqrt(1.02 + slope(hoop_x, g.Y) ** 2)
    return inter(0.006, plate, g.Z - hoop_z(g.Y) - 0.01, (hoop_back(g.Y) - g.Z) * 0.8, HOOP_FOOT - 0.03 - g.Y, g.Y - HOOP_TOP - 0.01)


# --- under the nose --------------------------------------------------------------------------------------------------
# Two swept pylons carry the nose on the splitter; between them the mouth of the cooling duct. Each is a wing section: its
# leading edge runs down from the nose, then sweeps forward in a soft S to the foot, bowed outward, and it swells at
# either end.
pylon_front = prof((0.09, 0.968), (0.125, 0.962), (0.17, 0.938), (0.22, 0.903), (0.265, 0.884), (0.33, 0.878))
pylon_rear = lin((0.09, 0.66), (0.31, 0.59))
pylon_half = prof((0.09, 0.025), (0.125, 0.021), (0.19, 0.018), (0.26, 0.021), (0.33, 0.034))
pylon_x = prof((0.09, 0.126), (0.16, 0.128), (0.24, 0.12), (0.33, 0.106))


def pylons(g):
    t = np.clip((pylon_front(g.Y) - g.Z) / (pylon_front(g.Y) - pylon_rear(g.Y)), 0, 1)
    section = 2.97 * np.sqrt(t) - 1.26 * t - 3.516 * t**2 + 2.843 * t**3 - 0.96 * t**4  # 1 at its thickest
    side = np.abs(np.abs(g.X) - pylon_x(g.Y)) - pylon_half(g.Y) * section - 0.0025
    return inter(0.004, side * 0.92, (g.Z - pylon_front(g.Y)) * 0.9, pylon_rear(g.Y) - g.Z, 0.085 - g.Y, g.Y - 0.322)


def duct(g):
    return inter(0.012, np.abs(g.X) - 0.1, 0.198 - g.Y, g.Y - 0.33, g.Z - (0.79 + 0.45 * (g.Y - 0.2)), 0.42 - g.Z)


def duct_mouth(g):
    return inter(0.015, np.abs(g.X) - 0.084, 0.212 - g.Y, g.Y - 0.302, 0.6 - g.Z)


# --- cuts ----------------------------------------------------------------------------------------------------------
def well(g, hub, front, rear, up, inner):
    z, y = hub
    dz = g.Z - z
    r = np.sqrt((dz / np.where(dz > 0, front, rear)) ** 2 + ((g.Y - y) / up) ** 2)
    return smax((r - 1) * min(front, rear, up), inner - np.abs(g.X), 0.012)


COCKPIT_REAR = -1.5
COCKPIT_FLOOR = 0.07
cockpit_half = lin((-0.6, 0.355), (-0.75, 0.38), (-1.5, 0.385))


def cockpit(g):
    """One wide opening between the hoops; the bonnet's rear edge bows forward over the steering wheel's sides."""
    ax = np.abs(g.X)
    lean = np.maximum(g.Y - 0.6, 0) * 0.35
    plan = smax((ax - cockpit_half(g.Z) + lean) * 0.94, g.Z - (-0.7 + 0.09 * smooth(ax / 0.33)), 0.05)
    return inter(0.02, plan, COCKPIT_REAR - g.Z, COCKPIT_FLOOR - g.Y)


VENT = (-2.235, -1.955, 0.12, 0.352)  # z from, z to, y from, y to


def side_vent(g):
    """The tall opening ahead of the rear wheel on the car's right (parts.py puts the vanes in it)."""
    z0, z1, y0, y1 = VENT
    return inter(0.01, z0 - g.Z, g.Z - z1, y0 - g.Y, g.Y - y1, 0.83 - np.abs(g.X), g.X)


def tail_panel(g):
    """Recessed mesh panel across the tail, under the deck."""
    return inter(0.012, np.abs(g.X) - 0.8, 0.295 - g.Y, g.Y - 0.425, g.Z - (TAIL + 0.03))


RAD_IN = 0.505
rad_out = lin((0.12, 0.65), (0.3, 0.682))  # clear of the pod's corner, which sweeps back
RAD_Y = (0.1, 0.475)
RAD_DEEP = 0.05


def radiator_intake(g):
    ax = np.abs(g.X)
    return inter(0.02, RAD_IN - ax, ax - rad_out(g.Y), RAD_Y[0] - g.Y, g.Y - RAD_Y[1], (POD_FRONT - RAD_DEEP) - g.Z, g.Z + 0.62)


def radiator_core(g):
    return np.maximum(radiator_intake(g) - 0.006, g.Z - (POD_FRONT - RAD_DEEP) - 0.012)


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
# Second colour: the facet beside the bonnet from the lip to the cockpit, a band along the lip, an arch over the face of
# each front wing that runs down its inner side into the lip, and the facet and wall of the engine cover.
bonnet_edge = lin((0.92, 0.124), (0.683, 0.152), (0.655, 0.199))  # half width of the bonnet's own colour ahead of the knee
arch_back = lin((0.54, 0.56), (0.6, 0.525), (0.68, 0.455), (0.78, 0.37), (0.86, 0.29), (0.93, 0.21))
ARCH_TOP = 0.411  # the red under the arch: its top, and by height its inner edge as the angle (degrees) round the wing's nose
arch_leg = prof((0.28, 40.5), (0.33, 38.0), (0.37, 35.5), (0.41, 31.5), (0.43, 28.0), (0.45, 22.5), (0.48, 12.0), (0.52, 0.0))
GILLS = (0.076, -2.2, 7, 0.02)  # pitch, first gill z, gills, height
STRIPE_END = -3.4  # the cover stripe runs from the engine cover's front edge (`cover_split`) to the tail
GILL_LEN = 0.1  # down the cover's flank, from the facet across the wall
PIN = 0.0022  # half width of the dark line round the second colour


def accent(g):
    ax = np.abs(g.X)
    z = g.Z
    red = np.where(z > 0.655, bonnet_edge(z), knee_x(z) + 0.002)
    stripe = inter(0, red - ax, ax - low_x(z), -0.726 - z, low_y(z) - 0.012 - g.Y, z - 0.93)
    # the arch's leg narrows to nothing where the nose's lip runs into the wing, so the two edges meet in one line
    round_nose = np.degrees(np.arctan2(0.75 - ax, np.maximum(z - 0.45, 0.02)))
    dome = smax((round_nose - arch_leg(g.Y)) * 0.0052, g.Y - ARCH_TOP - 0.13 * (0.75 - ax), 0.03)
    on_nose = np.minimum(-dome, ax - 0.545)
    # the lip's band: between the lip and a line that runs back with it
    band = inter(0, red - ax, (0.753 - 0.655 * (ax - 0.228) - z) * 0.84, on_nose, g.Y - 0.45, lip_y(ax) - 0.004 - g.Y)
    arch = inter(0, -dome, (arch_back(ax) - z) * 0.8, (wing_in(z) - 0.02) - ax, 0.292 - g.Y)
    in_bay = 0.01 * smooth((-2.24 - z) / 0.05) * smooth((z + 2.95) / 0.05) * (g.X < 0)  # there the wall runs on down into the bay
    saw = inter(0, (cover_w(z) - FACET(z) - 0.002) - ax, ax - wall_foot(g) - in_bay, 0.33 - g.Y, z - cover_split(g.Y), STRIPE_END - z)
    return np.minimum(np.minimum(np.minimum(stripe, band), arch), saw)


def _gill(g):
    """One gill's own coordinates: s = 0 .. 1 rearward along its pitch, t = 0 at its top end .. 1 at its foot down the
    cover's flank, the mouth line s(t) (hooked: the top end forward), and whether the point is in the row at all."""
    ax = np.abs(g.X)
    pitch, z0, n, _ = GILLS
    q = (z0 - g.Z) / pitch
    s = q - np.clip(np.floor(q), 0, n - 1)
    w = cover_w(g.Z)
    t = (cover_side(g.Z) + 0.035 - g.Y) / GILL_LEN
    mouth = 0.7 - 0.45 * (1 - np.clip(t, 0, 1)) ** 1.6
    row = (q > 0) & (q < n) & (ax > w - 0.08) & (ax < w + 0.035)
    return s, t, mouth, row


WALL = 0.07  # the gill's rear face, in pitches


def _gill_high(t):
    # nothing at either end, fullest below the middle
    return GILLS[3] * np.maximum(np.sin(np.pi * np.clip(t / 1.12, 0, 1) ** 0.8), 0) ** 1.5


def _off_deck(g):
    """0 at the deck beside the cover .. 1 a little above it: a gill dies out where it meets the deck."""
    return smooth((smax(side_and_wings(g), -valley(g), 0.012) - 0.002) / 0.02)


def cover_gills(g):
    """Height of the engine gills on each flank of the cover: a hood standing out sideways, rising rearward to its
    mouth, then a steep rear face. The mouth faces the tail, so from the front only the painted hoods show."""
    s, t, mouth, row = _gill(g)
    if not row.any():
        return np.zeros(row.shape)
    hood = np.minimum(0.62, mouth - 0.04)  # its length, in pitches
    rise = smooth((s - (mouth - hood)) / hood)
    fall = np.clip((mouth - s) / WALL, 0, 1)
    return np.where(row, _gill_high(t) * rise * fall * _off_deck(g), 0)


def gill_mouths(g):
    """The open rear face of each gill, below its lip, and the cover in its shadow right behind: dark."""
    s, t, mouth, row = _gill(g)
    pitch = GILLS[0]
    behind = 0.4 * _gill_high(t)
    if not row.any():
        return np.ones(row.shape)
    d = inter(0, 0.005 - smax(side_and_wings(g), -valley(g), 0.012), (mouth - 0.75 * WALL - s) * pitch, (s - mouth) * pitch - behind, (0.1 - t) * GILL_LEN, (t - 1.08) * GILL_LEN)
    return np.where(row, d, 1.0)


def nose_underside(g):
    """Below the lip the nose is black."""
    ax = np.abs(g.X)
    return inter(0, g.Y - (lip_y(ax) - 0.006), 0.15 - g.Z, ax - (wing_in(g.Z) - 0.004), front_edge(g, ax) - 0.02)


# --- head lamps ------------------------------------------------------------------------------------------------------
# An upright pocket in the middle of the yellow band on the face of each front wing, sunk straight back along the lamp's
# aim (parts.py puts one round projector and the clear cover in it).
LAMP_XY = (0.69, 0.487)  # its centre on the face, seen from ahead
LAMP_HALF = (0.052, 0.052, 0.022)  # half width, half height, corner radius, seen from ahead
LAMP_AIM = (0.0, 0.0995, 0.995)  # the projector's axis: ahead, a few degrees up
LAMP_UP = (0.0, 0.995, -0.0995)
LAMP_BACK = 0.095  # the pocket's back wall, this far behind the centre along the aim


def _lamp_on_face():
    lo, hi = 0.3, 0.9
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if front_wing(Points(np.array([[*LAMP_XY, mid]], np.float32)))[0] < 0 else (lo, mid)
    return np.array([*LAMP_XY, lo])


LAMP_C = _lamp_on_face()


def lamp_outline(g, inset=0.0):
    """The pocket's rounded outline seen along the lamp's aim (negative inside); `inset` shrinks it."""
    hw, hh, r = LAMP_HALF
    s = (g.Y - LAMP_C[1]) * LAMP_UP[1] + (g.Z - LAMP_C[2]) * LAMP_UP[2]
    qx, qy = np.abs(np.abs(g.X) - LAMP_C[0]) - (hw - r), np.abs(s) - (hh - r)
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r + inset


# --- panel gaps ------------------------------------------------------------------------------------------------------
# The engine cover, the deck and the rear wings lift off in one piece: its front edge runs down the tub's wall behind the
# roll hoop, across the deck through the latches and down the pod's side, then along the side to the wheel arch. The nose
# comes off ahead of the cockpit, at its own latches.
_side_edge = prof((0.06, -1.94), (0.2, -1.9), (0.33, -1.874), (0.43, -1.868), (0.484, -1.868))
_wall_edge = lin((0.484, -1.868), (0.572, -1.784), (0.62, -1.772))


def cover_split(y):
    """z of the engine cover's front edge by height: one smooth line down the side, a corner in the crease at the deck."""
    return np.where(y < 0.484, _side_edge(y), _wall_edge(y))



SIDE_SPLIT = 0.366  # height of the side's joint
NOSE_SPLIT = -0.345
# Cross-section of a gap: (distance from its middle, depth). Rolled edges, then straight walls.
GAP = ((0.0019, 0.009), (0.0022, 0.0024), (0.0025, 0.0014), (0.003, 0.0006), (0.0036, 0.00015), (0.0042, 0.0))
GAP_DARK = 0.0022


def seams(g):
    """Every gap between two panels: (signed distance from its middle, how much of it is there: 0 .. 1, half the extra width)."""
    ax = np.abs(g.X)

    def on(*ways):  # each: metres inside a limit; a gap runs out over 4 mm
        out = 1.0
        for w in ways:
            out = np.minimum(out, np.clip(w / 0.004, 0, 1))
        return out

    lean = np.sqrt(1 + slope(cover_split, g.Y) ** 2)
    return [
        ((g.Z - cover_split(g.Y)) / lean, on(ax - 0.4, g.Y - 0.06, 0.64 - g.Y, fairings(g) - 0.003, 0.61 - g.Y), 0),
        (g.Y - SIDE_SPLIT, on(ax - 0.84, cover_split(SIDE_SPLIT * np.ones(1, np.float32))[0] + 0.004 - g.Z, g.Z + 2.6), 0),
        (g.Z - NOSE_SPLIT, on(0.5 - ax, g.Y - 0.05), 0),
    ]


def near_gap(g, reach=0.006):
    return np.any([(np.abs(s) - wide < reach) & (there > 0) for s, there, wide in seams(g)], 0)


# --- the lists of ops ------------------------------------------------------------------------------------------------
def shade_ops(g):
    """The skin with its paint, before any opening is cut."""
    stripes = accent(g)
    return [
        ('add', nose(g), BODY, 0.03),
        ('add', flanks(g), BODY, 0.03),
        ('add', side_and_wings(g), BODY, 0.035),
        ('add', cover(g), BODY, 0.012),
        ('add', front_wing(g), BODY, 0.03),
        ('add', keel(g), BODY, 0.01),
        ('cut', valley(g), BODY, 0.012),
        ('bump', cover_gills(g), BODY, 0),
        ('paint', bottom_panel(g), BLACK, 0),
        # the line first and the colour over it: a line drawn as |distance| breaks up where it is narrower than a cell
        ('paint', stripes - PIN, LINE, 0),
        ('paint', stripes + PIN, ACCENT, 0),
        ('paint', bay_shield(g), SHIELD, 0),
        ('paint', np.maximum(lamp_outline(g), 0.4 - g.Z), LAMP, 0),  # left open by build.py
        ('paint', gill_mouths(g), DARK, 0),
        ('paint', nose_underside(g), BLACK, 0),
        ('add', pylons(g), GLOSS, 0.014),
        ('add', duct(g), BLACK, 0.006),
        ('add', air_base(g), LINE, 0.006),
        ('add', air_roof(g), CARBON, 0.01),
        ('paint', bowl_rim(g), BLACK, 0),
        ('add', fairings(g), BLACK, 0.004),
    ]


def body_ops(g):
    """The body as a list of ops for sdfkit.Scene.apply (g = a Grid or Points)."""
    return shade_ops(g) + [
        ('cut', well(g, FRONT_HUB, 0.37, 0.335, 0.322, 0.59), DARK, 0.004),
        ('cut', well(g, REAR_HUB, 0.35, 0.345, 0.32, 0.575), DARK, 0.004),
        ('cut', tunnels(g), CARBON, 0.008),
        ('cut', cockpit(g), COCKPIT, 0.012),
        ('cut', mount_bowl(g), BLACK, 0.006),
        ('cut', wing_panel(g), DARK, 0.002),
        ('cut', air_box_mouth(g), DARK, 0.006),
        ('cut', duct_mouth(g), DARK, 0.004),
        ('cut', tail_panel(g), GRILLE, 0.01),
        ('cut', side_vent(g), DARK, 0.005),
        ('cut', radiator_intake(g), DARK, 0.005),
        ('paint', radiator_core(g), GRILLE, 0),
    ]
