"""
The hard parts of the Norma M20 FC that sit on the body shell (body.py): floor and splitter with the nose pylons, dive
planes, wing louvres, diffuser fences, three-element rear wing on its swan-neck mounts, front hoop and roof bars, mirrors, head lamps (projectors and clear
covers in the body's lamp pockets), tail lamps, exhaust, seat and steering wheel. Same drawing frame as body.py (z = 0
at the front axle). `parts()` -> [(part material, triangles), ...].
"""

import numpy as np

import body as B
from sdfkit import Points, Scene
from solids import both, box, ellipsoid, lathe, panel, prism, rounded, sheet, torus, tube

# Driver: on the centre line, in front of the air box.
SEAT_X = 0.0
WHEEL_AT = (SEAT_X, 0.54, -0.86)
WHEEL_R = 0.125
WHEEL_TILT = 14.0  # degrees back from upright

WING_HALF = 0.925


def floor():
    """Splitter under the nose, ramp between the front wheels, flat floor to the tunnels; the edge stands proud of the body."""
    out = []
    # splitter: full width in front of the wheels, corners cut
    out.append(
        prism(
            [(-0.93, 0.33), (-0.93, 0.9), (-0.87, 0.95), (0.87, 0.95), (0.93, 0.9), (0.93, 0.33)],
            0.076,
            0.096,
            'y',
        )
    )
    # ramp between the front wheels down to the running floor
    out.append(prism([(0.34, 0.076), (0.34, 0.096), (-0.37, 0.052), (-0.37, 0.032)], -0.6, 0.6, 'x'))
    # behind the rear wheels' front edge it is cut away under the two tunnels; the keel between them runs to the tail
    (t0, t1), tz = B.TUNNEL_X, B.TUNNEL_FRONT
    half = [
        (0.6, -0.36), (0.945, -0.36), (0.945, -2.36), (0.575, -2.36), (0.575, -3.07), (t1, -3.07), (t1, tz),
        (t0, tz), (t0, B.TAIL),
    ]  # fmt: skip
    plan = half + [(-x, z) for x, z in reversed(half)]
    out.append(prism(plan, 0.032, 0.052, 'y'))
    return np.concatenate(out)


def nose_pylons():
    """Two swept pylons carry the raised nose on the splitter."""
    return both(prism([(0.846, 0.09), (0.812, 0.2), (0.63, 0.2), (0.56, 0.09)], 0.062, 0.074, 'x'))


DIVE_OUT = 0.958  # the planes' outer edge (half width)


def _wing_side(y, z):
    """Outer x of the front wing's skin at height y and station z (arrays)."""
    x = np.arange(0.7, 0.99, 0.002)
    p = np.stack(np.broadcast_arrays(x[None, :], y[:, None], z[:, None]), -1).reshape(-1, 3).astype(np.float32)
    g = Points(p)
    inside = (Scene(g).apply(B.body_ops(g)).d < 0).reshape(len(y), len(x))
    return x[inside.shape[1] - 1 - inside[:, ::-1].argmax(1)]


def _dive_plane(y0, y1, w0, w1, lip, z0=0.775, z1=0.375, n=26):
    """One plane: from a point at the wing's front corner back along its side, climbing ever steeper and growing
    wider, with a turned-up lip on its outer edge."""
    t = np.linspace(0, 1, n)
    z = z0 + (z1 - z0) * t
    y = y0 + (y1 - y0) * t**1.9
    skin = _wing_side(y, z)
    inner = skin - 0.012
    outer = np.minimum(skin + w0 + (w1 - w0) * t**0.7, DIVE_OUT)
    top = np.stack([np.stack([inner, y, z], -1), np.stack([outer, y, z], -1)], 1)
    out = [panel(top, (0, -0.005, 0))]
    h = 0.004 + lip * t**1.2
    wall = np.stack([np.stack([outer, y - 0.005, z], -1), np.stack([outer, y + h, z], -1)], 1)
    out.append(panel(wall, (-0.004, 0, 0)))
    return np.concatenate(out)


def dive_planes():
    """Two carbon planes on the outer corner of each front wing: swept up to the rear, each with an end lip."""
    return both(np.concatenate([_dive_plane(0.15, 0.335, 0.014, 0.06, 0.06), _dive_plane(0.3, 0.525, 0.012, 0.05, 0.04)]))


def louvres():
    """Slats in the tray on top of each front wing, open to the rear."""
    out = []
    for z0 in np.linspace(B.LOUVRE_Z[0] + 0.012, B.LOUVRE_Z[1] - 0.05, 7):
        t = float(B.pont_top(np.array([z0 + 0.018]))[0])
        slat = [(z0 + 0.038, t - 0.017), (z0, t - 0.002), (z0, t + 0.002), (z0 + 0.038, t - 0.013)]
        out.append(prism(slat, B.LOUVRE_X[0] + 0.004, B.LOUVRE_X[1] - 0.004, 'x'))
    return both(np.concatenate(out))


LAMP_IN = 0.053  # the projector sits this far back from the face along its aim, clear of the raked cover
COVER_DOWN = 0.004  # the cover sits this far under the skin


def _lamp_point(a, s, w):
    """A point given in the lamp's own coordinates (body.lamp_frame), on the car's left."""
    cx, cy, cz = B.LAMP_C
    ny, nz = B.LAMP_N
    return np.stack([cx + a, cy + s * nz + w * ny, cz - s * ny + w * nz], -1)


def _lamp_skin(a, s):
    """How far out of the lamp's plane the body's skin is at (a, s): the field before its openings are cut."""

    def outside(w):
        g = Points(_lamp_point(a, s, w).reshape(-1, 3).astype(np.float32))
        return (Scene(g).apply([op for op in B.body_ops(g) if op[0] in ('add', 'bump')]).d > 0).reshape(a.shape)

    lo, hi = np.full(a.shape, -0.04), np.full(a.shape, 0.04)
    for _ in range(18):
        mid = (lo + hi) / 2
        out = outside(mid)
        lo, hi = np.where(out, lo, mid), np.where(out, mid, hi)
    return (lo + hi) / 2


def lamp_covers():
    """Clear cover let into the skin over each lamp pocket: it follows the wing's curve."""
    hw, hh, r = B.LAMP_HALF
    lap = 0.0015
    hw, hh, r = hw - lap, hh - lap, r - lap
    t = np.linspace(-np.pi / 2, np.pi / 2, 21)
    s = np.sin(t) * hh  # rows crowd toward the rounded ends
    over = np.maximum(np.abs(s) - (hh - r), 0)
    half = hw - r + np.sqrt(np.maximum(r * r - over**2, 0))
    a = half[:, None] * np.linspace(-1, 1, 15)[None, :]
    ss = np.broadcast_to(s[:, None], a.shape)
    top = _lamp_point(a, ss, _lamp_skin(a, ss) - COVER_DOWN)
    ny, nz = B.LAMP_N
    return both(sheet(top, (0, -0.003 * ny, -0.003 * nz)))


def lamps():
    """One round projector in each pocket, looking ahead along body.LAMP_AIM: (reflector and ring in chrome, lens,
    dark barrel round the reflector)."""
    cx, cy, cz = B.LAMP_C
    dy, dz = B.LAMP_AIM
    c = (cx, cy - LAMP_IN * dy, cz - LAMP_IN * dz)
    bowl = [(-0.03, 0.01), (-0.022, 0.026), (-0.008, 0.038), (0.0, 0.042), (0.004, 0.042), (0.004, 0.032)]
    lens = [(0.003, 0.032), (0.01, 0.027), (0.015, 0.017), (0.017, 0.004)]
    barrel = [(-0.034, 0.0435), (0.0032, 0.0435)]
    turned = [lathe(c, (0, dy, dz), p, sides=n) for p, n in ((bowl, 32), (lens, 32), (barrel, 18))]
    return [both(t) for t in turned]


def splitter_fences():
    """Low turned-up fence on each end of the splitter."""
    f = prism([(0.94, 0.076), (0.94, 0.12), (0.6, 0.175), (0.4, 0.175), (0.36, 0.076)], 0.918, 0.93, 'x')
    return both(f)


def diffuser():
    """Under the tail: a fence down each tunnel's outer wall, a strake in the middle of each tunnel and two under the
    ramp behind each rear wheel. They stand a little proud of the tail."""
    back = B.TAIL - 0.03
    z = np.linspace(-3.02, B.TAIL, 7)
    roof = B.tunnel_roof(z)

    def fin(x, top):
        outline = [(z[0], 0.036), (back, 0.036), (back, top[-1])] + list(zip(z[::-1], top[::-1]))
        return both(prism(outline, x - 0.004, x + 0.004, 'x'))

    out = [fin(sum(B.TUNNEL_X) / 2, roof + 0.004), fin(B.TUNNEL_X[1], roof - 0.07)]
    for x in (0.7, 0.86):
        out.append(both(prism([(-3.075, 0.036), (back, 0.036), (back, 0.16), (-3.075, 0.105)], x - 0.004, x + 0.004, 'x')))
    return np.concatenate(out)


def aerofoil(le, te, thick, camber, n=14):
    """Outline of an inverted wing section from leading edge to trailing edge, both (z, y): the belly faces down."""
    le, te = np.asarray(le, float), np.asarray(te, float)
    chord = te - le
    c = np.linalg.norm(chord)
    t = chord / c
    nrm = np.array([-t[1], t[0]])  # square to the chord
    if nrm[1] < 0:
        nrm = -nrm
    s = (1 - np.cos(np.linspace(0, np.pi, n))) / 2
    yt = 5 * thick * (0.2969 * np.sqrt(s) - 0.126 * s - 0.3516 * s**2 + 0.2843 * s**3 - 0.1036 * s**4)
    yc = -camber * 4 * s * (1 - s)
    up = le + np.outer(s, chord) + np.outer((yc + yt) * c, nrm)
    dn = le + np.outer(s, chord) + np.outer((yc - yt) * c, nrm)
    return [tuple(p) for p in up] + [tuple(p) for p in dn[-2:0:-1]]


# Rear wing, (z, y) of each element's leading and trailing edge: a deep main plane and two flaps, each steeper.
MAIN = ((-3.29, 0.905), (-3.6, 0.975))
FLAP = ((-3.582, 1.0), (-3.69, 1.062))
FLAP2 = ((-3.678, 1.078), (-3.738, 1.136))


def wing():
    main = prism(aerofoil(*MAIN, 0.13, 0.06), -WING_HALF, WING_HALF, 'x')
    flap = prism(aerofoil(*FLAP, 0.12, 0.07, 10), -WING_HALF, WING_HALF, 'x')
    flap2 = prism(aerofoil(*FLAP2, 0.12, 0.07, 8), -WING_HALF, WING_HALF, 'x')
    (tz, ty) = FLAP2[1]
    gurney = prism([(tz + 0.004, ty - 0.004), (tz - 0.003, ty - 0.004), (tz - 0.003, ty + 0.014), (tz + 0.004, ty + 0.014)], -WING_HALF, WING_HALF, 'x')
    plate = [
        (-3.2, 0.86), (-3.21, 0.97), (-3.28, 1.06), (-3.45, 1.13), (-3.66, 1.17), (-3.735, 1.17),
        (-3.745, 1.155), (-3.745, 0.7), (-3.72, 0.66), (-3.44, 0.66), (-3.36, 0.7), (-3.25, 0.8),
    ]  # fmt: skip
    # three louvre slots over the main plane
    slots = [[(-3.36, y), (-3.54, y + 0.036), (-3.54, y + 0.048), (-3.36, y + 0.012)] for y in (1.0, 1.03, 1.06)]
    ends = both(prism(plate, WING_HALF, WING_HALF + 0.012, 'x', holes=slots))
    return np.concatenate([main, flap, flap2, gurney, ends])


def wing_mounts():
    """Swan necks: two plates from the tail deck up and over the main plane, hung from its top."""
    neck = [
        (-3.215, 0.44), (-3.165, 0.76), (-3.172, 0.94), (-3.215, 1.02), (-3.31, 1.058), (-3.41, 1.04),
        (-3.47, 0.94), (-3.432, 0.934), (-3.392, 1.006), (-3.315, 1.026), (-3.245, 0.998), (-3.208, 0.935),
        (-3.2, 0.77), (-3.27, 0.44),
    ]  # fmt: skip
    return both(prism(neck, 0.195, 0.205, 'x'))


# Front hoop: its top corner and its foot on the scuttle (x, y, z), mirrored.
HALO_TOP = (0.27, 1.0, -1.02)
HALO_FOOT = (0.32, 0.6, -0.6)


def _on_leg(t):
    """Point on the front hoop's left leg, t = 0 at the top corner .. 1 at the foot."""
    a, b = np.array(HALO_TOP), np.array(HALO_FOOT)
    return a + t * (b - a)


def cage():
    """A front hoop leaning back over the scuttle and two roof bars from it to the rear hoop's beam (the rear hoop is
    part of the body: body.py `roll_hoop`)."""
    (tx, ty, tz), (fx, fy, fz) = HALO_TOP, HALO_FOOT
    front = rounded([(fx, fy, fz), (tx, ty, tz), (-tx, ty, tz), (-fx, fy, fz)], 0.07)
    out = [tube(front, 0.02, ref=(0, 0, 1))]
    for sx in (1, -1):
        out.append(tube([(sx * 0.262, 1.004, tz - 0.03), (sx * 0.292, 1.024, -1.47)], 0.019, ref=(1, 0, 0)))
    return np.concatenate(out)


def visor():
    """Carbon strip across the top of the front hoop."""
    a, b = _on_leg(0.0), _on_leg(0.12)
    strip = [(a[2], a[1]), (b[2], b[1]), (b[2] + 0.003, b[1] + 0.005), (a[2] + 0.003, a[1] + 0.005)]
    return prism(strip, -0.262, 0.262, 'x')


def mirrors():
    """A mirror on a short stalk outboard of each front-hoop leg."""
    leg = _on_leg(0.52)
    c = np.array([leg[0] + 0.105, leg[1] + 0.02, leg[2] - 0.01])
    stalk = tube([tuple(leg), tuple(c)], 0.007, 0.011, ref=(0, 0, 1))
    head = ellipsoid(tuple(c), (0.056, 0.036, 0.026), square=0.55)
    glass = lathe((c[0], c[1], c[2] - 0.022), (0, 0, -1), [(0.0, 0.001), (0.0, 0.027), (0.008, 0.027), (0.008, 0.001)])
    glass[:, :, 0] = c[0] + (glass[:, :, 0] - c[0]) * 1.75  # oval, wider than tall
    return both(np.concatenate([stalk, head])), both(glass)


def tail():
    """Two round lamps each side in the tail panel and a rain light in the middle."""
    lamps_ = []
    for x in (0.7, 0.6):
        lamps_.append(
            both(lathe((x, 0.335, B.TAIL + 0.03), (0, 0, -1), [(0.0, 0.036), (0.018, 0.036), (0.024, 0.03)]))
        )
    rain = box((-0.045, 0.3, B.TAIL + 0.004), (0.045, 0.37, B.TAIL + 0.032))
    return np.concatenate(lamps_), rain


def exhaust():
    """One short pipe angled up and back out of the floor of the exhaust bay on the car's right (body.py `valley`); its
    end stays under the deck line."""
    axis = np.array([-0.05, 0.6, -0.8])
    axis /= np.linalg.norm(axis)
    at = (-0.45, 0.33, -2.3)
    pipe = lathe(at, axis, [(0.0, 0.038), (0.2, 0.038), (0.2, 0.046), (0.19, 0.048), (0.0, 0.048)])
    bore = lathe(at, axis, [(0.06, 0.01), (0.195, 0.0385)])  # dark, so the pipe reads hollow
    return pipe, bore


def cockpit():
    """Seat shell, head rest, steering wheel on its column and a small dash."""
    x = SEAT_X
    shell = [
        (-0.82, 0.07), (-0.84, 0.145), (-0.95, 0.13), (-1.18, 0.105), (-1.27, 0.14), (-1.33, 0.31),
        (-1.4, 0.52), (-1.455, 0.71), (-1.495, 0.71), (-1.495, 0.07),
    ]  # fmt: skip
    seat = [prism(shell, x - 0.165, x + 0.165, 'x')]
    bolster = [
        (-0.9, 0.07), (-0.92, 0.21), (-1.2, 0.24), (-1.3, 0.43), (-1.375, 0.58), (-1.455, 0.71),
        (-1.495, 0.71), (-1.495, 0.07),
    ]  # fmt: skip
    for sx in (-1, 1):
        seat.append(prism(bolster, x + sx * 0.165, x + sx * 0.205, 'x'))
    head = ellipsoid((x, 0.78, -1.492), (0.1, 0.075, 0.04), square=0.6)
    # steering wheel
    t = np.radians(WHEEL_TILT)
    axis = np.array([0, -np.sin(t), np.cos(t)])  # along the column, toward the dash
    c = np.array(WHEEL_AT)
    rim = torus(c, axis, WHEEL_R, 0.013)
    hub = lathe(c, axis, [(-0.012, 0.03), (-0.012, 0.045), (0.02, 0.045), (0.035, 0.02)])
    spokes = [
        tube([c + axis * 0.004, c + axis * 0.004 + WHEEL_R * np.array([np.cos(a), np.sin(a) * np.cos(t), np.sin(a) * np.sin(t)])], 0.016, 0.006, ref=axis)
        for a in np.radians([0, 180, 270])
    ]  # fmt: skip
    column = tube([c + axis * 0.03, c + axis * 0.2], 0.018, ref=(1, 0, 0))
    dash = box((x - 0.15, 0.6, B.COCKPIT_FRONT - 0.02), (x + 0.15, 0.68, B.COCKPIT_FRONT + 0.012))
    return np.concatenate(seat + [head]), np.concatenate([rim, hub, column, dash] + spokes)


def parts():
    mirror_body, mirror_glass = mirrors()
    tail_lamps, rain = tail()
    pipe, bore = exhaust()
    seat, wheel = cockpit()
    bowl, lens, barrel = lamps()
    return [
        ('carbonmatte', floor()),
        ('carbonmatte', diffuser()),
        ('carbon', nose_pylons()),
        ('carbon', dive_planes()),
        ('carbonmatte', louvres()),
        ('carbon', splitter_fences()),
        ('carbon', wing()),
        ('carbon', wing_mounts()),
        ('headchrome', bowl),
        ('headbulb', lens),
        ('carbonmatte', barrel),
        ('lenscover', lamp_covers()),
        ('gloss', cage()),
        ('carbon', visor()),
        ('gloss', mirror_body),
        ('mirror', mirror_glass),
        ('tailled', tail_lamps),
        ('brakestripred', rain),
        ('steel', pipe),
        ('carbonmatte', bore),
        ('interior', seat),
        ('interior', wheel),
    ]
