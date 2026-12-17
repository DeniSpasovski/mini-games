"""
The hard parts of the Norma M20 FC that sit on the body shell (body.py): floor and splitter with the nose pylons, dive
planes, wing louvres, diffuser, rear wing on its swan-neck mounts, roll cage, mirrors, head lamps (projectors and clear
covers in the body's lamp pockets), tail lamps, exhaust, seat and steering wheel. Same drawing frame as body.py (z = 0
at the front axle). `parts()` -> [(part material, triangles), ...].
"""

import numpy as np

import body as B
from sdfkit import Points, Scene
from solids import both, box, ellipsoid, lathe, prism, rounded, sheet, torus, tube

# Driver: on the centre line, in front of the air box.
SEAT_X = 0.0
WHEEL_AT = (SEAT_X, 0.54, -0.86)
WHEEL_R = 0.125
WHEEL_TILT = 14.0  # degrees back from upright

WING_HALF = 0.905


def floor():
    """Splitter under the nose, ramp between the front wheels, flat floor to the diffuser; the edge stands proud of the body."""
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
    half = [(0.6, -0.36), (0.945, -0.36), (0.945, -2.36), (0.575, -2.36), (0.575, -3.07)]
    plan = half + [(-x, z) for x, z in reversed(half)]
    out.append(prism(plan, 0.032, 0.052, 'y'))
    return np.concatenate(out)


def nose_pylons():
    """Two swept pylons carry the raised nose on the splitter."""
    return both(prism([(0.846, 0.09), (0.812, 0.2), (0.63, 0.2), (0.56, 0.09)], 0.062, 0.074, 'x'))


def dive_planes():
    """Two carbon planes round the outer corner of each front wing, rising to the rear."""
    plan = [(0.72, 0.842), (0.86, 0.835), (0.925, 0.77), (0.948, 0.64), (0.948, 0.43), (0.85, 0.43), (0.72, 0.6)]
    out = []
    for y0, rise in ((0.125, 0.2), (0.25, 0.36)):
        p = prism(plan, y0, y0 + 0.006, 'y')
        p[:, :, 1] += rise * (0.842 - p[:, :, 2])
        out.append(p)
    return both(np.concatenate(out))


def louvres():
    """Slats in the tray on top of each front wing, open to the rear."""
    out = []
    for z0 in np.linspace(B.LOUVRE_Z[0] + 0.012, B.LOUVRE_Z[1] - 0.05, 6):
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
    out = [prism([(-3.05, 0.032), (-3.05, 0.052), (-3.54, 0.2), (-3.54, 0.18)], -0.575, 0.575, 'x')]
    strake = [(-3.07, 0.036), (-3.54, 0.036), (-3.54, 0.19)]
    for x in (0.19, 0.42, 0.567):
        out.append(both(prism(strake, x - 0.004, x + 0.004, 'x')))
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


MAIN = ((-3.355, 0.9), (-3.615, 0.948))
FLAP = ((-3.6, 0.972), (-3.725, 1.028))


def wing():
    main = prism(aerofoil(*MAIN, 0.13, 0.05), -WING_HALF, WING_HALF, 'x')
    flap = prism(aerofoil(*FLAP, 0.12, 0.06, 10), -WING_HALF, WING_HALF, 'x')
    plate = [
        (-3.28, 0.93), (-3.3, 0.975), (-3.4, 1.025), (-3.6, 1.07), (-3.7, 1.08), (-3.735, 1.07),
        (-3.745, 1.04), (-3.72, 0.72), (-3.42, 0.72), (-3.38, 0.76), (-3.33, 0.86),
    ]  # fmt: skip
    ends = both(prism(plate, WING_HALF, WING_HALF + 0.012, 'x'))
    return np.concatenate([main, flap, ends])


def wing_mounts():
    """Swan necks: two plates from the tail deck up and over the main plane, hung from its top."""
    neck = [
        (-3.275, 0.44), (-3.23, 0.76), (-3.238, 0.95), (-3.285, 1.035), (-3.375, 1.066),
        (-3.455, 1.045), (-3.5, 0.966), (-3.462, 0.962), (-3.437, 1.014), (-3.375, 1.034),
        (-3.305, 1.01), (-3.27, 0.945), (-3.265, 0.77), (-3.33, 0.44),
    ]  # fmt: skip
    return both(prism(neck, 0.196, 0.204, 'x'))


HOOP_Z = -1.525
HOOP = [(0.335, 0.62), (0.285, 1.045), (-0.285, 1.045), (-0.335, 0.62)]
# Front hoop: its top corner and its foot on the scuttle (x, y, z), mirrored.
HALO_TOP = (0.27, 1.0, -1.02)
HALO_FOOT = (0.32, 0.6, -0.6)


def _on_leg(t):
    """Point on the front hoop's left leg, t = 0 at the top corner .. 1 at the foot."""
    a, b = np.array(HALO_TOP), np.array(HALO_FOOT)
    return a + t * (b - a)


def cage():
    """Main hoop behind the head, a front hoop leaning back over the scuttle, two roof bars between them, two back stays."""
    main = rounded([(x, y, HOOP_Z) for x, y in HOOP], 0.1)
    out = [tube(main, 0.024, 0.027, ref=(0, 0, 1))]
    (tx, ty, tz), (fx, fy, fz) = HALO_TOP, HALO_FOOT
    front = rounded([(fx, fy, fz), (tx, ty, tz), (-tx, ty, tz), (-fx, fy, fz)], 0.07)
    out.append(tube(front, 0.02, ref=(0, 0, 1)))
    for sx in (1, -1):
        out.append(tube([(sx * 0.262, 1.004, tz - 0.03), (sx * 0.275, 1.038, HOOP_Z)], 0.019, ref=(1, 0, 0)))
        out.append(tube([(sx * 0.26, 1.0, HOOP_Z - 0.01), (sx * 0.33, 0.5, -1.95)], 0.019, ref=(1, 0, 0)))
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
    """One pipe up out of the deck on the car's right, between the engine cover and the rear wing."""
    axis = np.array([-0.1, 0.8, -0.6])
    axis /= np.linalg.norm(axis)
    at = (-0.44, 0.42, -2.42)
    pipe = lathe(at, axis, [(0.0, 0.038), (0.21, 0.038), (0.21, 0.046), (0.2, 0.048), (0.0, 0.048)])
    bore = lathe(at, axis, [(0.0, 0.01), (0.205, 0.0385)])  # dark, so the pipe reads hollow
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
        ('satin', wing_mounts()),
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
