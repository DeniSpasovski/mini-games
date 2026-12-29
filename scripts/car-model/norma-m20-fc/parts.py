"""
The hard parts of the Norma M20 FC that sit on the body shell (body.py): splitter with its end plates, floor and skids,
dive planes, wing louvres, diffuser fences, rear wing with the beam wing under it on two swan-neck plates, roll hoops,
head lamps (projectors and clear covers in the body's lamp pockets), tail lamps, exhaust, latches, seat and steering wheel.
Same drawing frame as body.py (z = 0 at the front axle). `parts()` -> [(part material, triangles), ...].
"""

import numpy as np

import body as B
from sdfkit import Points
from solids import both, box, ellipsoid, lathe, mirror, panel, prism, rounded, sheet, torus, tube

WHEEL_AT = (0.0, 0.54, -0.86)
WHEEL_R = 0.125
WHEEL_TILT = 14.0  # degrees back from upright

SPLIT_FRONT = 1.0
SPLIT_HALF = 0.905


def splitter():
    """A flat carbon plate whose front edge rolls up into a thick round lip; behind it the ramp down to the floor."""
    lip = [(SPLIT_FRONT - 0.013 + 0.014 * np.sin(a), 0.111 - 0.015 * np.cos(a)) for a in np.linspace(0, np.pi * 1.1, 11)]
    outline = [(0.33, 0.088), (0.33, 0.104), (0.87, 0.104), (0.95, 0.107)] + [(z, y) for z, y in lip[::-1]] + [(0.96, 0.09)]
    out = [prism(outline, -SPLIT_HALF, SPLIT_HALF, 'x')]
    out.append(prism([(0.34, 0.088), (0.34, 0.104), (-0.37, 0.052), (-0.37, 0.032)], -0.6, 0.6, 'x'))
    return np.concatenate(out)


def splitter_ends():
    """Upright end plates and, outside them, the flange that carries the skid."""
    plate = [
        (0.98, 0.076), (0.996, 0.095), (0.994, 0.128), (0.97, 0.144), (0.77, 0.146), (0.7, 0.128), (0.6, 0.122),
        (0.5, 0.155), (0.4, 0.16), (0.36, 0.135), (0.34, 0.076),
    ]  # fmt: skip
    return both(np.concatenate([prism(plate, SPLIT_HALF, SPLIT_HALF + 0.014, 'x'), box((SPLIT_HALF, 0.076, 0.33), (0.944, 0.083, 0.79))]))


def skids():
    """The wear strips along the outer edges of the splitter and the floor, painted like the body."""
    return both(np.concatenate([box((0.92, 0.069, 0.33), (0.946, 0.076, 0.79)), box((0.925, 0.03, -2.3), (0.951, 0.038, -0.62))]))


def tow_loop():
    c = np.array([0, 0.114, 0.925])
    ring = torus(c, (0, 1, 0), 0.028, 0.005, sides=24, section=8)
    ring[:, :, 0] *= 1.6
    return ring


def floor():
    """Flat floor to the tunnels, its side edges standing proud of the body as skirts."""
    (t0, t1), tz = B.TUNNEL_X, B.TUNNEL_FRONT
    half = [
        (0.6, -0.36), (0.8, -0.42), (0.948, -0.62), (0.948, -2.3), (0.9, -2.36), (0.575, -2.36), (0.575, -3.07), (t1, -3.07),
        (t1, tz), (t0, tz), (t0, B.TAIL),
    ]  # fmt: skip
    return prism(half + [(-x, z) for x, z in reversed(half)], 0.037, 0.052, 'y')


# --- on the front wings ----------------------------------------------------------------------------------------------
def _wing_field(p):
    p = np.asarray(p, np.float32)
    return B.front_wing(Points(p.reshape(-1, 3))).reshape(p.shape[:-1])


def _reach(start, step):
    """Along `step` from inside the wing to its skin."""
    lo, hi = np.zeros(start.shape[:-1]), np.ones(start.shape[:-1])
    for _ in range(24):
        mid = (lo + hi) / 2
        inside = _wing_field(start + step * mid[..., None]) < 0
        lo, hi = np.where(inside, mid, lo), np.where(inside, hi, mid)
    return start + step * lo[..., None]


def _on_top(x, z):
    """Points of the wing's skin above (x, z)."""
    x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float))
    return _reach(np.stack([x, np.full(x.shape, 0.3), z], -1), np.array([0, 0.5, 0]))


def _dive_plane(turn, height, width, curl, n=40):
    """A carbon plane wrapped round the wing's outer corner: `turn` = plan angles (degrees, 0 = ahead, 90 = outward) it
    runs between, `height`, `width`, `curl` = functions of 0 .. 1 along it (its outer edge curls up by `curl`)."""
    t = np.linspace(0, 1, n)
    a = np.radians(turn[0] + (turn[1] - turn[0]) * t)
    out = np.stack([np.sin(a), 0 * a, np.cos(a)], -1)
    y = height(t)
    centre = np.stack([np.full(n, 0.72), y, np.full(n, 0.43)], -1)
    skin = _reach(centre, out * 0.6)
    e = 0.006
    gx, gz = (_wing_field(skin + d) - _wing_field(skin - d) for d in (np.array([e, 0, 0]), np.array([0, 0, e])))
    nrm = np.stack([gx, 0 * gx, gz], -1)
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
    s = np.linspace(0, 1, 7)
    top = skin[:, None] - 0.008 * nrm[:, None] + (s[None, :, None] * (width(t) + 0.008)[:, None, None]) * nrm[:, None]
    top[:, :, 1] += (s**2.2)[None] * curl(t)[:, None]
    return panel(top, (0, -0.005, 0))


def dive_planes():
    ends = np.interp
    lower = _dive_plane(
        (-17, 108), lambda t: 0.2 + 0.025 * t + 0.085 * t**3,
        lambda t: ends(t, [0, 0.12, 0.45, 0.8, 0.95, 1], [0.015, 0.045, 0.1, 0.12, 0.1, 0.06]), lambda t: 0.04 * t,
    )  # fmt: skip
    upper = _dive_plane(
        (4, 92), lambda t: 0.35 + 0.05 * t + 0.115 * t**2.4,
        lambda t: ends(t, [0, 0.15, 0.55, 0.85, 1], [0.004, 0.02, 0.07, 0.085, 0.05]), lambda t: 0.04 * t,
    )  # fmt: skip
    return both(np.concatenate([lower, upper]))


def _panel_at(u, v):
    """Plan point of the wing panel: u = 0 inner .. 1 outer edge, v = 0 front .. 1 rear."""
    a, b, c, d = (np.array(k) for k in B.PANEL)
    u, v = np.asarray(u)[..., None], np.asarray(v)[..., None]
    return (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v


def louvres():
    """The panel over each front tyre: a frame that follows the skin and slats over the opening, closed from the front and
    open to the rear, so the arch's air is drawn out; its screws."""
    slats, n = [], 9
    u = np.linspace(0.05, 0.95, 13)
    lip = 0.0012 + 0.003 * np.sin(np.pi * np.linspace(0, 1, 13)) ** 0.5  # the ends tuck under the frame
    for i in range(n):
        v0 = 0.05 + 0.9 * i / n
        rows = []
        for f in np.linspace(0, 1, 6):
            q = _on_top(*np.moveaxis(_panel_at(u, np.full(u.shape, v0 + 0.9 * 0.66 / n * f)), -1, 0))
            q[:, 1] += -0.015 + (0.015 + lip) * np.sin(f * np.pi / 2) ** 0.9
            rows.append(q)
        slats.append(panel(np.stack(rows), (0, -0.0018, 0)))
    ring = [(k, 0.0) for k in np.linspace(0, 1, 9)] + [(1.0, k) for k in np.linspace(0, 1, 13)[1:]]
    ring += [(k, 1.0) for k in np.linspace(1, 0, 9)[1:]] + [(0.0, k) for k in np.linspace(1, 0, 13)[1:]]
    outer = np.array(ring)
    inner = 0.5 + (outer - 0.5) * (0.83, 0.93)
    edge = []
    for uv, up in ((outer, 0.0005), (outer, 0.003), (inner, 0.003)):
        q = _on_top(*np.moveaxis(_panel_at(uv[:, 0], uv[:, 1]), -1, 0))
        q[:, 1] += up
        edge.append(q)
    frame = sheet(np.stack(edge), (0, -0.003, 0))
    heads = []
    for su, sv in ((0.03, 0.02), (0.97, 0.02), (0.03, 0.5), (0.97, 0.5), (0.03, 0.98), (0.97, 0.98)):
        c = _on_top(*_panel_at(su, sv))
        heads.append(lathe(c, (0, 1, 0), [(0.0, 0.006), (0.0045, 0.006), (0.0055, 0.004)], sides=10))
    return both(np.concatenate(slats + [frame])), both(np.concatenate(heads))


LAMP_IN = 0.055  # the projector sits this far back from the face along its aim, clear of the raked cover
COVER_DOWN = 0.003  # the cover sits this far under the skin


def lamp_covers():
    """Clear cover let into the skin over each lamp pocket: it follows the wing's curve."""
    hw, hh, r = (k - 0.001 for k in B.LAMP_HALF)
    t = np.linspace(-np.pi / 2, np.pi / 2, 21)
    s = np.sin(t) * hh  # rows crowd toward the rounded ends
    over = np.maximum(np.abs(s) - (hh - r), 0)
    half = hw - r + np.sqrt(np.maximum(r * r - over**2, 0))
    a = half[:, None] * np.linspace(-1, 1, 15)[None, :]
    aim = np.array(B.LAMP_AIM)
    start = B.LAMP_C + a[..., None] * np.array((1.0, 0, 0)) + s[:, None, None] * np.array(B.LAMP_UP) - 0.09 * aim
    top = _reach(start, aim * 0.2) - aim * COVER_DOWN
    return both(sheet(top, -0.004 * aim))


def lamp_pockets():
    """The lining of each lamp pocket, from just under the skin round body.lamp_outline straight back along the aim."""
    hw, hh, r = (k + 0.0006 for k in B.LAMP_HALF)
    ring = []
    for cx, cy, t0 in ((hw - r, hh - r, 0), (r - hw, hh - r, 90), (r - hw, r - hh, 180), (hw - r, r - hh, 270)):
        t = np.radians(np.linspace(t0, t0 + 90, 8))
        ring.append(np.stack([cx + r * np.cos(t), cy + r * np.sin(t)], 1))
    ring = np.concatenate(ring)
    # points along the straight sides too: the face curves
    ring = np.concatenate([np.linspace(a, b, 8, endpoint=False) if np.hypot(*(b - a)) > 0.02 else a[None] for a, b in zip(ring, np.roll(ring, -1, 0))])
    aim = np.array(B.LAMP_AIM)
    back = B.LAMP_C + ring[:, :1] * np.array((1.0, 0, 0)) + ring[:, 1:] * np.array(B.LAMP_UP) - B.LAMP_BACK * aim
    front = _reach(back, aim * 0.25) - 0.0015 * aim
    f2, b2 = np.roll(front, -1, 0), np.roll(back, -1, 0)
    mid = np.broadcast_to(back.mean(0), back.shape)
    # seen from inside
    walls = np.concatenate([np.stack([front, b2, back], 1), np.stack([front, f2, b2], 1), np.stack([mid, back, b2], 1)])
    return both(walls.astype(np.float32))


def lamps():
    """One round projector in each pocket, looking ahead along body.LAMP_AIM: (reflector and ring in chrome, lens,
    dark barrel round the reflector)."""
    aim = np.array(B.LAMP_AIM)
    c = B.LAMP_C - LAMP_IN * aim
    bowl = [(-0.03, 0.01), (-0.022, 0.026), (-0.008, 0.038), (0.0, 0.042), (0.004, 0.042), (0.004, 0.032)]
    lens = [(0.003, 0.032), (0.01, 0.027), (0.015, 0.017), (0.017, 0.004)]
    barrel = [(-0.034, 0.0435), (0.0032, 0.0435)]
    return [both(lathe(c, aim, p, sides=n)) for p, n in ((bowl, 32), (lens, 32), (barrel, 18))]


# --- tail ------------------------------------------------------------------------------------------------------------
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


# (z, y) of each element's leading and trailing edge: a deep main plane, the flap over its tail, the beam wing below.
WING_HALF = 0.99
MAIN = ((-3.29, 0.752), (-3.565, 0.8))
FLAP = ((-3.542, 0.822), (-3.665, 0.878))
BEAM = ((-3.4, 0.612), (-3.58, 0.65))
BEAM_HALF = 0.5


def wing():
    main = prism(aerofoil(*MAIN, 0.14, 0.055, 18), -WING_HALF, WING_HALF, 'x')
    flap = prism(aerofoil(*FLAP, 0.12, 0.06, 12), -WING_HALF, WING_HALF, 'x')
    (tz, ty) = FLAP[1]
    gurney = prism([(tz + 0.003, ty - 0.004), (tz - 0.002, ty - 0.004), (tz - 0.002, ty + 0.012), (tz + 0.003, ty + 0.012)], -WING_HALF, WING_HALF, 'x')
    plate = [
        (-3.255, 0.73), (-3.265, 0.8), (-3.305, 0.855), (-3.39, 0.89), (-3.54, 0.91), (-3.69, 0.916), (-3.702, 0.905),
        (-3.702, 0.65), (-3.68, 0.622), (-3.49, 0.61), (-3.37, 0.63), (-3.29, 0.67),
    ]  # fmt: skip
    slots = [[(-3.33 - k, 0.81 + h), (-3.42 - k, 0.832 + h), (-3.42 - k, 0.842 + h), (-3.33 - k, 0.82 + h)] for k, h in ((0, 0), (0.02, 0.02), (0.04, 0.04))]
    ends = both(prism(plate, WING_HALF, WING_HALF + 0.01, 'x', holes=slots))
    beam = prism(aerofoil(*BEAM, 0.12, 0.06, 12), -BEAM_HALF, BEAM_HALF, 'x')
    tips = both(prism([(-3.37, 0.6), (-3.39, 0.655), (-3.59, 0.69), (-3.605, 0.62), (-3.54, 0.585)], BEAM_HALF, BEAM_HALF + 0.006, 'x'))
    return np.concatenate([main, flap, gurney, ends, beam, tips])


MOUNT_X = 0.105


def wing_mounts():
    """Two broad plates that stand in the well behind the engine cover, reach over the wing and hold it from above."""
    over = rounded([(-3.04, 0.45, 0), (-3.17, 0.66, 0), (-3.215, 0.955, 0), (-3.4, 0.955, 0), (-3.49, 0.805, 0)], 0.075, 7)[:, :2]
    under = rounded([(-3.44, 0.795, 0), (-3.375, 0.888, 0), (-3.32, 0.888, 0), (-3.285, 0.66, 0), (-3.4, 0.45, 0)], 0.03, 5)[:, :2]
    plate = prism([tuple(p) for p in over] + [tuple(p) for p in under], MOUNT_X - 0.005, MOUNT_X + 0.005, 'x')
    brace = box((-MOUNT_X, 0.56, -3.25), (MOUNT_X, 0.568, -3.15))
    return np.concatenate([both(plate), brace])


def tail():
    """Two round lamps each side in the tail panel and a rain light in the middle."""
    lamps_ = []
    for x in (0.7, 0.6):
        lamps_.append(both(lathe((x, 0.335, B.TAIL + 0.03), (0, 0, -1), [(0.0, 0.036), (0.018, 0.036), (0.024, 0.03)])))
    rain = box((-0.045, 0.3, B.TAIL + 0.004), (0.045, 0.37, B.TAIL + 0.032))
    return np.concatenate(lamps_), rain


def exhaust():
    """One bare steel pipe out of the bay's floor on the car's right, bent back and cut off square; open, dark inside."""
    path = np.array(rounded([(-0.43, 0.36, -2.36), (-0.43, 0.5, -2.37), (-0.415, 0.6, -2.5)], 0.11, 9))
    axis = path[-1] - path[-2]
    axis = axis / np.linalg.norm(axis)
    end = path[-1].copy()
    path[-1] = end - 0.06 * axis
    pipe = tube(path, 0.05, ref=(1, 0, 0), sides=28)
    mouth = lathe(end, axis, [(-0.06, 0.05), (0.0, 0.05), (0.0, 0.0465), (-0.05, 0.0465)], sides=28)
    bore = lathe(end, axis, [(-0.05, 0.046), (-0.049, 0.046)], sides=28)
    return np.concatenate([pipe, mouth]), bore


def vent_vanes():
    """Upright vanes in the opening ahead of the rear wheel on the car's right."""
    z0, z1, y0, y1 = B.VENT
    out = []
    for z in np.linspace(z0, z1, 6)[1:-1]:
        out.append(prism([(-0.905, z + 0.012), (-0.899, z + 0.014), (-0.84, z - 0.03), (-0.846, z - 0.032)], y0 - 0.002, y1 + 0.002, 'y'))
    return np.concatenate(out)


# --- cage and cockpit ------------------------------------------------------------------------------------------------
HALO_TOP = (0.232, 1.004, -0.9)
HALO_FOOT = (0.396, 0.645, -0.7)
HOOP_TOP = (0.21, 0.995, -1.545)


def cage():
    """A front hoop leaning back over the cockpit, the main hoop behind the seat (body.py `fairings` close its sides),
    two roof bars between them and a brace across the main hoop."""
    (tx, ty, tz), (fx, fy, fz) = HALO_TOP, HALO_FOOT
    (hx, hy, hz) = HOOP_TOP
    front = rounded([(fx, fy, fz), (tx, ty, tz), (-tx, ty, tz), (-fx, fy, fz)], 0.075)
    main = rounded([(0.448, 0.6, -1.49), (0.425, 0.735, -1.505), (hx, hy, hz), (-hx, hy, hz), (-0.425, 0.735, -1.505), (-0.448, 0.6, -1.49)], 0.06)
    out = [tube(front, 0.02, ref=(0, 0, 1), sides=16), tube(main, 0.021, ref=(0, 0, 1), sides=16)]
    for sx in (1, -1):
        out.append(tube([(sx * 0.2, 1.002, tz - 0.012), (sx * 0.185, 1.0, hz + 0.01)], 0.018, ref=(1, 0, 0), sides=16))
        out.append(tube([(sx * 0.03, 0.985, hz), (sx * 0.35, 0.72, hz + 0.02)], 0.014, ref=(0, 0, 1)))
    return np.concatenate(out)


def visor():
    """The carbon sleeve round the front hoop's top bar."""
    (tx, ty, tz), (fx, fy, fz) = HALO_TOP, HALO_FOOT
    path = rounded([(fx, fy, fz), (tx, ty, tz), (-tx, ty, tz), (-fx, fy, fz)], 0.075)
    n = len(path)
    return tube(path[1 : n - 1], 0.0215, 0.0235, ref=(0, 0, 1), sides=18)


def latches():
    """Quick latches: one on each stripe over the front axle, one on each side pod, each centred across the gap
    it holds shut: (black housings, bare metal levers)."""
    black, metal = [], []
    front, rear = B.NOSE_SPLIT, float(B.cover_split(np.array([0.475]))[0])
    k = np.array([B.knee_x(np.array([front]))[0], B.knee_y(np.array([front]))[0]], float)
    low = np.array([B.low_x(np.array([front]))[0], B.low_y(np.array([front]))[0]], float)
    mid, down = k + 0.3 * (low - k), (low - k) / np.linalg.norm(low - k)
    out = np.array([-down[1], down[0]])
    y = float(B.pod_top(np.array([rear]))[0]) - 0.004
    for c, a, n in (
        (np.array([mid[0], mid[1], front]), np.array([down[0], down[1], 0]), np.array([out[0], out[1], 0])),
        (np.array([0.754, y, rear]), np.array([1.0, 0, 0]), np.array([0, 1.0, 0])),
    ):
        w = np.array([0, 0, 1.0])
        for half, up, into in (((0.02, 0.032), 0.006, black), ((0.011, 0.02), 0.009, metal)):
            p = [c + a * i * half[0] + w * j * half[1] + n * up for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            q = [v - n * (up + 0.012) for v in p]
            t = [(p[0], p[1], p[2]), (p[0], p[2], p[3]), (q[0], q[2], q[1]), (q[0], q[3], q[2])]
            for i in range(4):
                j = (i + 1) % 4
                t += [(p[i], q[i], q[j]), (p[i], q[j], p[j])]
            t = np.array(t, np.float32)
            vol = np.einsum('ij,ij->i', t[:, 0] - c, np.cross(t[:, 1] - c, t[:, 2] - c)).sum()
            into.append(t if vol > 0 else t[:, ::-1])
    return both(np.concatenate(black)), both(np.concatenate(metal))


def seat():
    """A carbon bucket seat: one shell, its edges drawn up round the hips, the shoulders and the head."""
    #      z      y      half width, how far the edges come forward
    rows = np.array([
        (-0.84, 0.15, 0.17, 0.05), (-0.93, 0.135, 0.18, 0.09), (-1.08, 0.105, 0.19, 0.12), (-1.2, 0.105, 0.195, 0.13),
        (-1.29, 0.16, 0.195, 0.13), (-1.335, 0.28, 0.195, 0.12), (-1.37, 0.42, 0.205, 0.11), (-1.405, 0.55, 0.22, 0.1),
        (-1.43, 0.66, 0.2, 0.06), (-1.45, 0.74, 0.14, 0.05), (-1.465, 0.82, 0.135, 0.09), (-1.475, 0.89, 0.12, 0.07),
    ])  # fmt: skip
    s = np.linspace(0, len(rows) - 1, 34)
    from scipy.interpolate import PchipInterpolator

    z, y, w, d = PchipInterpolator(np.arange(len(rows)), rows)(s).T
    path = np.stack([z, y], -1)
    tan = np.gradient(path, axis=0)
    tan /= np.linalg.norm(tan, axis=1, keepdims=True)
    nrm = np.stack([tan[:, 1], -tan[:, 0]], -1)  # toward the driver
    u = np.linspace(-1, 1, 21)
    x = w[:, None] * np.sign(u) * np.abs(u) ** 0.8
    f = d[:, None] * np.maximum(np.abs(u) - 0.35, 0) ** 1.7 / 0.65**1.7
    top = np.stack([x, y[:, None] + f * nrm[:, 1:], z[:, None] + f * nrm[:, :1]], -1)
    back = np.stack([np.zeros((len(s), 21)), np.repeat(-0.012 * nrm[:, 1:], 21, 1), np.repeat(-0.012 * nrm[:, :1], 21, 1)], -1)
    return panel(top, back)


def cockpit():
    """Head rest pad, steering wheel on its column and a small dash."""
    head = ellipsoid((0, 0.8, -1.452), (0.095, 0.07, 0.03), square=0.6)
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
    dash = box((-0.13, 0.6, -0.725), (0.13, 0.675, -0.69))
    return head, np.concatenate([rim, hub, column, dash] + spokes)


def parts():
    tail_lamps, rain = tail()
    pipe, bore = exhaust()
    head, wheel = cockpit()
    bowl, lens, barrel = lamps()
    slats, screws = louvres()
    housings, levers = latches()
    return [
        ('carbon', splitter()),
        ('carbonmatte', splitter_ends()),
        ('body', skids()),
        ('body', tow_loop()),
        ('carbonmatte', floor()),
        ('carbonmatte', diffuser()),
        ('carbon', dive_planes()),
        ('gloss', slats),
        ('steel', screws),
        ('carbon', wing()),
        ('gloss', wing_mounts()),
        ('headchrome', bowl),
        ('headbulb', lens),
        ('carbonmatte', barrel),
        ('lenscover', lamp_covers()),
        ('lamphousing', lamp_pockets()),
        ('gloss', cage()),
        ('carbon', visor()),
        ('gloss', housings),
        ('steel', levers),
        ('tailled', tail_lamps),
        ('brakestripred', rain),
        ('hotsteel', pipe),
        ('interior', bore),
        ('carbonmatte', vent_vanes()),
        ('carbon', seat()),
        ('interior', head),
        ('interior', wheel),
    ]
