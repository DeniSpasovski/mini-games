"""
The hard parts of the Audi Quattro GTO that sit on or in the body shell (body.py): lamp units, radiators, bumper vanes,
latches and fasteners, mirrors, wiper, aerials, flat floor, roll cage, dash, seat, steering wheel, window net. Same drawing frame as
body.py (z = 0 at the front axle). `parts()` -> [(part material, triangles), ...].
"""

import mapbox_earcut as earcut
import numpy as np

import body as B
from sdfkit import Points, Scene, smax
from solids import both, box, ellipsoid, frame, lathe, mirror, panel, prism, rounded, torus, tube

SEAT_X = 0.36  # the driver sits on the car's left
WHEEL_AT = (SEAT_X, 0.68, -1.04)
WHEEL_R = 0.165
WHEEL_TILT = 20.0


def radiators():
    """Finned cores set back in the two openings behind a coarse wire grid, and the grids of the side slots and the vent."""
    fins, wire = [], []
    for y in np.arange(0.108, 0.302, 0.0095):
        fins.append(box((0.045, y, 0.69), (0.66, y + 0.0035, 0.722)))
    fins.append(box((0.445, 0.1, 0.7), (0.468, 0.31, 0.732)))

    def grid(at, x0, x1, y0, y1, step=0.0125, r=0.0009):
        for x in np.arange(x0 + step / 2, x1, step):
            wire.append(tube([at(x, y0), at(x, y1)], r, ref=(1, 0, 0), sides=4))
        xs = np.linspace(x0, x1, 7)
        for y in np.arange(y0 + step / 2, y1, step):
            wire.append(tube([at(x, y) for x in xs], r, ref=(0, 1, 0), sides=4))

    def behind(back):
        return lambda x, y: (x, y, float(B.bumper_front(np.array(x), np.array(y))) - back)

    grid(behind(0.098), 0.046, 0.659, 0.099, 0.308)
    grid(behind(0.1), 0.757, 0.813, 0.104, 0.322)
    core, wires = both(np.concatenate(fins)), both(np.concatenate(wire))
    wire.clear()
    grid(lambda x, y: (-x, y, float(B.nose_z(np.array(x), np.array(y))) - 0.012), B.VENT_X[0] - 0.004, B.VENT_X[1] + 0.004, 0.478, 0.596, 0.0105)
    return np.concatenate([core, wires, np.concatenate(wire)])


def louvres():
    """Nine flat blades over each bonnet opening: they rise toward the screen, and the air leaves under the raised edge."""
    out = []
    x = np.linspace(B.PAD[0] + 0.016, B.PAD[1] - 0.016, 5)
    # 1.5 mm proud of the plate: the thinned shell is off by up to 0.5 mm, and its black opening must stay under the blades
    base = lambda z: B.top_y(x, np.full_like(x, z)) + 0.0095  # noqa: E731
    pitch = B.LOUVRES[1] - B.LOUVRES[0]
    for z1 in B.LOUVRES[1:]:
        rows = []
        for t, h in ((-0.1, 0.0), (0.1, 0.0012), (0.55, 0.006), (0.9, 0.0105), (0.97, 0.0108)):
            z = z1 - pitch * t
            rows.append(np.column_stack([x, base(z) + h, np.full_like(x, z)]))
        blade = panel(np.array(rows), (0, -0.0022, 0))
        vol = np.einsum('ij,ij->i', blade[:, 0], np.cross(blade[:, 1], blade[:, 2])).sum()
        out.append(blade if vol > 0 else blade[:, ::-1])
        for a in (x[0], x[-1]):  # cheeks close the ends
            i = 0 if a == x[0] else -1
            y1 = base(z1 - pitch * 0.95)[i]
            out.append(box((a - 0.0012, y1 - 0.004, z1 - pitch * 0.95), (a + 0.0012, y1 + 0.004, z1 - pitch * 0.4)))
    return both(np.concatenate(out))


def vanes():
    """Three flat upright vanes in each bumper side: white, with the charcoal band across their feet."""

    def x_at(z):
        ax = np.linspace(0.8, 0.996, 400)
        front = B.bumper_front(ax, np.full_like(ax, 0.25))
        return float(ax[front >= z][-1]) - 0.007

    white, dark = [], []
    for z in (0.43, 0.514, 0.598):
        a, b = z - 0.029, z + 0.029
        plan = [(x_at(a), a), (x_at(b), b), (x_at(b) - 0.005, b), (x_at(a) - 0.005, a)]
        white.append(prism([(p[0], p[1]) for p in plan], 0.215, 0.42, 'y'))
        dark.append(prism([(p[0], p[1]) for p in plan], 0.098, 0.215, 'y'))
    return both(np.concatenate(white)), both(np.concatenate(dark))


def tow_eye():
    """The red tow eye under the boot."""
    return tube(rounded([(0.408, 0.352, -3.56), (0.412, 0.342, -3.645), (0.358, 0.342, -3.645), (0.362, 0.352, -3.56)], 0.026), 0.011, 0.003, ref=(0, 1, 0), sides=10)


def exhaust():
    """The open pipe that comes out through the foot of the passenger door (car's right), just behind the front wheel: (pipe, its sooty inside)."""
    at, axis = np.array(B.EXHAUST), np.array(B.EXHAUST_AXIS)
    pipe = lathe(at, axis, [(-0.125, 0.05), (0.066, 0.05), (0.0675, 0.0488), (0.066, 0.0474), (0.056, 0.0472)], sides=48)
    soot = lathe(at, axis, [(0.057, 0.0472), (-0.03, 0.0468), (-0.1, 0.046), (-0.102, 0.001)], sides=48)
    return pipe, soot


def loft(rings, close=True):
    """Skin over closed rings of points [k, n, 3], with flat ends."""
    r = np.asarray(rings, np.float32)
    a, b = r[:-1], r[1:]
    c, d = np.roll(a, -1, 1), np.roll(b, -1, 1)
    out = [np.stack([a, b, d], 2).reshape(-1, 3, 3), np.stack([a, d, c], 2).reshape(-1, 3, 3)]
    for ring, flip in ((r[0], False), (r[-1], True)):
        mid = np.broadcast_to(ring.mean(0), ring.shape)
        cap = np.stack([mid, ring, np.roll(ring, -1, 0)], 1)
        out.append(cap[:, ::-1] if flip else cap)
    t = np.concatenate(out)
    vol = np.einsum('ij,ij->i', t[:, 0], np.cross(t[:, 1], t[:, 2])).sum()
    return t if vol > 0 else t[:, ::-1]


def mirrors():
    """
    One a side, at the front corner of the window: a flat bottle-shaped shell that narrows to a ribbed joint on the
    screen pillar, the glass turned toward the driver. Returns (shell and joint, glass).
    """
    root = np.array([0.712, 0.898, -0.758])
    turn = np.radians(9)  # the outer end lies further back
    out, fwd, up = np.array([np.cos(turn), 0.05, -np.sin(turn)]), np.array([np.sin(turn), 0, np.cos(turn)]), np.array([0, 1.0, 0])
    n, k = 40, 4.5
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    ey = np.sign(np.sin(a)) * np.abs(np.sin(a)) ** (2 / k)
    ez = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** (2 / k)
    ez = np.where(ez > 0, ez * (1 - 0.28 * ey**2), ez)  # bowed in front, flat behind

    def ring(u, half, deep):
        return root + out * u + (up * half) * ey[:, None] + fwd * (deep * (ez + 1) / 2 - 0.03)[:, None]

    shell = [
        ring(u, h, d)
        for u, h, d in (
            (0.03, 0.017, 0.04), (0.042, 0.02, 0.043), (0.056, 0.03, 0.05), (0.07, 0.04, 0.056), (0.086, 0.047, 0.061), (0.11, 0.0505, 0.065),
            (0.16, 0.052, 0.067), (0.205, 0.0515, 0.065), (0.219, 0.05, 0.062), (0.228, 0.046, 0.056), (0.233, 0.04, 0.048), (0.235, 0.03, 0.036),
        )
    ]  # fmt: skip
    joint = lathe(root - fwd * 0.012, out, [(-0.03, 0.024), (0.002, 0.024), (0.006, 0.016), (0.011, 0.0195), (0.016, 0.0155), (0.021, 0.0185), (0.026, 0.0145), (0.036, 0.016)], sides=24)

    def pane(grow, w):
        u, v = 0.146 + (0.076 + grow) * ez0, (0.0445 + grow) * ey
        return root + out * u[:, None] + up * v[:, None] - fwd * (0.03 + w)

    ez0 = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** (2 / k)
    lip = loft([pane(0.003, -0.004), pane(0.003, 0.001), pane(0.001, 0.0022)])
    glass = loft([pane(0.0, 0.0), pane(0.0, 0.0026)])
    return both(np.concatenate([loft(shell), joint, lip])), both(glass)


def screen_y(x, z):
    return float(B.cabin_top(np.array(abs(x)), np.array(z)))


def wiper():
    """One long race wiper on a double arm, parked upright just right of the screen's centre."""
    foot = np.array([0.04, screen_y(0.04, -0.4) + 0.02, -0.4])
    tip = np.array([-0.05, screen_y(0.05, -0.93) + 0.02, -0.93])

    def on(t, side=0.0, lift=0.0):
        p = foot + (tip - foot) * t
        return np.array([p[0] + side, screen_y(p[0], p[2]) + 0.012 + lift, p[2]])

    rubber = tube([on(t) for t in np.linspace(0.22, 1.0, 12)], 0.0035, 0.009, ref=(1, 0, 0), sides=6)
    spine = tube([on(t, 0, 0.011 + 0.012 * np.sin(np.pi * (t - 0.22) / 0.78)) for t in np.linspace(0.24, 0.98, 12)], 0.007, 0.003, ref=(1, 0, 0), sides=6)
    out = [rubber, spine]
    for t in (0.26, 0.38, 0.5, 0.72, 0.84, 0.96):  # claws
        out.append(tube([on(t, 0, 0.0), on(t, 0, 0.016)], 0.005, 0.0025, ref=(1, 0, 0), sides=6))
    for s in (-0.016, 0.016):
        out.append(tube([foot + (s, 0.012, 0), on(0.32, s * 0.9, 0.028), on(0.62, s * 0.25, 0.03)], 0.0045, ref=(1, 0, 0), sides=8))
    out.append(lathe(foot - (0, 0.04, 0), (0, 1, 0.3), [(0, 0.02), (0.045, 0.02), (0.052, 0.013), (0.062, 0.012)], sides=16))
    return np.concatenate(out)


def aerials():
    out = []
    for x, z, h in ((0.0, -1.35, 0.3), (0.1, -1.72, 0.13)):
        y = screen_y(x, z)
        out.append(lathe((x, y - 0.004, z), (0, 1, 0.12), [(0, 0.016), (0.02, 0.012), (0.03, 0.004), (h, 0.0018)], sides=10))
    return np.concatenate(out)


def door_handles():
    """
    The door handles, as on the road car: a plate in the paint of the door on a thin dark gasket, with a flap let into its
    lower half that is pulled from above. Returns (paint, dark), and the key lock in the one of the car's right door.
    """
    z0, z1, y0, y1 = B.HANDLE
    hole = (z0 + 0.027, z1 - 0.025, y0 + 0.0045, y0 + 0.031)

    def ring(q, d, r, h):
        """The rounded box `q` drawn in by `d`, `h` off the door; it curls in more at its foot."""
        a, b, c, e = q[0] + d, q[1] - d, q[2] + d, q[3] - d
        r = max(r - d, 0.0006)
        turn = np.radians(np.linspace(0, 90, 6))
        at = [(b - r, e - r), (a + r, e - r), (a + r, c + r), (b - r, c + r)]
        zy = np.concatenate([np.stack([z + r * np.cos(turn + k * np.pi / 2), y + r * np.sin(turn + k * np.pi / 2)], 1) for k, (z, y) in enumerate(at)])
        return zy, h(zy[:, 1]) if callable(h) else np.full(len(zy), float(h))

    def off(zy, h):
        """Laid on the door, seen straight from the side."""
        p = np.column_stack([np.full(len(zy), 0.89), zy[:, 1], zy[:, 0]])
        for _ in range(4):
            q, n = on_skin(p, 1)
            p[:, 0] += ((q - p) * n).sum(1) / n[:, 0]
        return p + n * h[:, None]

    def walls(rings):
        p = [off(*k) for k in rings]
        out = []
        for a, b in zip(p[:-1], p[1:]):
            a1, b1 = np.roll(a, -1, 0), np.roll(b, -1, 0)
            out += [np.stack([a, b1, a1], 1), np.stack([a, b, b1], 1)]
        return np.concatenate(out)

    def lid(outer, *inner):
        flat = np.concatenate([outer[0], *(i[0] for i in inner)])
        ends = np.cumsum([len(outer[0]), *(len(i[0]) for i in inner)]).astype(np.uint32)
        p = off(flat, np.concatenate([outer[1], *(i[1] for i in inner)]))
        return p[earcut.triangulate_float32(flat.astype(np.float32), ends).reshape(-1, 3)[:, ::-1]]

    def top(y):
        return 0.0068 - 0.0022 * np.clip((y0 + 0.012 - y) / 0.012, 0, 1) ** 2

    def pull(y):  # hollowed toward its upper edge, for the fingers
        return top(y) - 0.0004 - 0.0026 * np.clip((y - y0 - 0.013) / 0.014, 0, 1) ** 2

    def rolled(q, r, crown, steps=((0.0, 0.0016), (0.0004, 0.0008), (0.001, 0.0002), (0.0018, 0.0))):
        return [ring(q, 0, r, -0.004), *(ring(q, d, r, lambda y, k=k: crown(y) - k) for d, k in steps)]

    plate = rolled((z0 + 0.0016, z1 - 0.0016, y0 + 0.0016, y1 - 0.0016), 0.0085, top)
    rim = [ring(hole, -0.0012, 0.003, top), ring(hole, -0.0003, 0.003, lambda y: top(y) - 0.0004), ring(hole, 0, 0.003, lambda y: top(y) - 0.0012), ring(hole, 0, 0.003, -0.004)]
    flap = rolled((hole[0] + 0.0011, hole[1] - 0.0011, hole[2] + 0.0011, hole[3] - 0.0032), 0.0022, pull)
    levels = [ring((hole[0] + 0.0011, hole[1] - 0.0011, hole[2] + 0.0011, hole[3] - 0.0032), 0.003 + k * 0.0018, 0.0022, pull) for k in range(5)]
    paint = np.concatenate([walls(plate), lid(plate[-1], rim[0]), walls(rim), walls(flap + levels), lid(levels[-1])])
    gasket = [ring(B.HANDLE, 0, 0.01, -0.004), ring(B.HANDLE, 0, 0.01, 0.0008), ring(B.HANDLE, 0.0005, 0.01, 0.0012)]
    dark = np.concatenate([walls(gasket), lid(gasket[-1])])

    c = off(np.array([(z0 + 0.0145, y0 + 0.0215)] * 2), np.array([0.0068, 0.0168])) * (-1, 1, 1)
    lock = lathe(c[0], (c[1] - c[0]) * 100, [(-0.002, 0.0068), (0.0012, 0.0068), (0.0018, 0.006), (0.0008, 0.0052), (0.0008, 0.002)], sides=20)
    return both(paint), both(dark), lock


def pins():
    out = []
    for x, z in ((0.37, -0.08), (0.3, 0.72)):
        y = float(B.top_y(np.array(x), np.array(z)))
        out.append(lathe((x, y - 0.002, z), (0, 1, 0.2), [(0, 0.013), (0.012, 0.013), (0.013, 0.005), (0.028, 0.005)], sides=12))
    return both(np.concatenate(out))


def floor():
    """Flat floor between the wheels and under the engine."""
    front = [(-0.6, 0.8), (0.6, 0.8), (0.8, 0.7), (0.9, 0.55), (0.93, 0.4), (0.6, 0.4), (0.6, -0.38), (0.96, -0.38), (0.96, -2.14), (0.6, -2.14)]
    plan = front + [(0.6, -2.85), (-0.6, -2.85)]
    plan += [(-0.6, -2.14), (-0.96, -2.14), (-0.96, -0.38), (-0.6, -0.38), (-0.6, 0.4), (-0.93, 0.4), (-0.9, 0.55), (-0.8, 0.7)]
    return prism(plan, 0.06, 0.075, 'y')


def cage():
    r = 0.02
    hoop = rounded([(0.66, 0.12, -1.58), (0.66, 0.74, -1.58), (0.5, 1.16, -1.58), (-0.5, 1.16, -1.58), (-0.66, 0.74, -1.58), (-0.66, 0.12, -1.58)], 0.09)
    out = [tube(hoop, r, ref=(0, 0, 1), sides=12)]
    side = rounded([(0.66, 0.12, -0.68), (0.65, 0.72, -0.72), (0.5, 1.12, -1.2), (0.5, 1.16, -1.56)], 0.08)
    out.append(both(tube(side, r, ref=(1, 0, 0), sides=12)))
    out.append(tube([(0.5, 1.13, -1.2), (-0.5, 1.13, -1.2)], r, ref=(0, 0, 1), sides=12))
    out.append(both(tube([(0.5, 1.14, -1.6), (0.52, 0.52, -2.425)], r, ref=(1, 0, 0), sides=12)))
    out.append(tube([(0.5, 1.12, -1.59), (-0.62, 0.35, -1.59)], r, ref=(0, 0, 1), sides=12))
    for y0, y1 in ((0.3, 0.58), (0.58, 0.3)):
        out.append(both(tube([(0.67, y0, -0.64), (0.67, y1, -1.56)], r, ref=(1, 0, 0), sides=12)))
    return np.concatenate(out)


def seat():
    x = SEAT_X
    shell = [
        (-1.14, 0.17), (-1.14, 0.3), (-1.2, 0.33), (-1.43, 0.27), (-1.5, 0.3), (-1.6, 0.6), (-1.68, 0.86), (-1.73, 0.86),
        (-1.73, 0.8), (-1.6, 0.17),
    ]  # fmt: skip
    side = [(-1.14, 0.17), (-1.14, 0.36), (-1.3, 0.42), (-1.42, 0.44), (-1.5, 0.66), (-1.6, 0.8), (-1.73, 0.82), (-1.6, 0.17)]
    out = [prism(shell, x - 0.2, x + 0.2, 'x')]
    for s in (-1, 1):
        out.append(prism(side, x + s * 0.2, x + s * 0.245, 'x'))
    out.append(ellipsoid((x, 0.9, -1.7), (0.13, 0.11, 0.045), square=0.6))
    return np.concatenate(out)


def field(q):
    g = Points(np.asarray(q, np.float32))
    return Scene(g).apply(B.skin_ops(g)).d.astype(float)


def on_skin(p, steps=6):
    """Points moved onto the painted skin (openings not cut), with the skin's normals there."""
    p = np.atleast_2d(np.asarray(p, float)).copy()
    for _ in range(steps):
        d = field(p)
        n = np.stack([field(p + e) - field(p - e) for e in np.eye(3) * 0.004], 1)
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        p -= n * np.clip(d, -0.03, 0.03)[:, None]
    return p, n


def fasteners():
    """Quarter-turn studs, screws and bolts set on the skin: (steel, dark slots)."""
    studs = [  # approximate place, radius
        *[((x, 0.46, 0.86), 0.009) for x in (0.3,)],
        *[((x, 0.36, -3.6), 0.009) for x in (B.BOOT_X - 0.03, B.BOOT_X + 0.03)],
        *[((x, 0.41, -3.6), 0.009) for x in (B.BOOT_X - 0.03, B.BOOT_X + 0.03)],
        ((B.BOOT_X - 0.03, 0.752, -3.55), 0.01),
        ((B.BOOT_X + 0.03, 0.752, -3.55), 0.01),
        ((0.95, 0.432, -2.88), 0.008),
        ((0.95, 0.479, -2.88), 0.008),
        ((0.62, 0.62, 0.72), 0.008),
        ((0.69, 0.75, -0.28), 0.008),
        ((0.62, 0.8, -3.02), 0.008),
    ]
    screws = [((0.95, y, z), 0.0038) for y, z in ((0.32, -0.5), (0.62, -0.52), (0.3, -1.49), (0.62, -1.49), (0.3, -1.56), (0.62, -1.56), (0.12, -0.5), (0.12, -1.1), (0.12, -1.7), (0.12, -2.1))]
    screws += [((x, 0.075, 0.87), 0.0045) for x in (0.12, 0.36, 0.6, 0.8)] + [((0.985, 0.075, z), 0.0045) for z in (0.62, 0.42)]
    screws += [((0.98, y, 0.7), 0.004) for y in (0.12, 0.25, 0.39)] + [((0.985, y, 0.345), 0.004) for y in (0.14, 0.27)]
    steel, dark = [], []
    p, n = on_skin([q for q, _ in studs + screws])
    for (at, r), c, w in zip(studs + screws, p, n):
        big = r > 0.006
        if big:
            steel.append(lathe(c, w, [(-0.002, r * 1.35), (0.0014, r * 1.35), (0.0022, r * 1.2), (0.0022, r), (0.004, r * 0.92), (0.0045, r * 0.6)], sides=12))
            u, v, _ = frame(w)
            t = (u + v) / 2**0.5
            dark.append(tube([c + w * 0.0044 - t * r * 0.75, c + w * 0.0044 + t * r * 0.75], 0.0011, 0.0016, ref=w, sides=4))
        else:
            steel.append(lathe(c, w, [(-0.002, r), (0.0015, r), (0.003, r * 0.6)], sides=8))
    # four screws in the corners of the vent's plate and of each lamp cover
    for x, y in ((0.372, 0.474), (0.372, 0.599), (0.533, 0.474), (0.533, 0.599)):
        steel.append(lathe((-x, y, float(B.nose_z(np.array(x), np.array(y)))), (0, 0.17, 1), [(-0.004, 0.0045), (0.0016, 0.0045), (0.003, 0.0028)], sides=8))
    cover = []
    for corner, inward in (((0.548, B.LAMP_Y[0], 0.8), (1, 1, 0)), ((0.548, 0.605, 0.8), (1, -1, 0)), ((0.95, B.LAMP_Y[0], 0.56), (0, 1, 1)), ((0.93, 0.605, 0.635), (0, -1, 1))):
        # from the corner inwards to the middle of the cover's rim
        way = np.array(corner) + np.linspace(0, 0.03, 61)[:, None] * inward
        way = on_skin(way)[0]
        edge = B.head_lamps(Points(way.astype(np.float32)))
        at, w = on_skin([way[np.argmax(edge < -0.0045)]])
        cover.append(lathe(at[0], w[0], [(-0.004, 0.0034), (0.0014, 0.0034), (0.0024, 0.0022)], sides=8))
    vent = np.concatenate(steel[-4:])
    k = len(studs)
    small = np.concatenate([both(np.concatenate(steel[k:-4])), vent, both(np.concatenate(cover))])
    return both(np.concatenate(steel[:k])), small, both(np.concatenate(dark))


def latches():
    """Chrome over-centre latches in their pockets (body.py): wing to bumper, and the split behind the front wheel."""
    steel, n, up = [], np.array([1.0, 0, 0]), np.array([0, 1.0, 0])
    fore = np.cross(up, n)
    for y, z, floor, off in B.LATCHES:
        c = np.array([floor + off - 0.001, y, z])

        def at(a, b, h):
            return c + fore * a + up * b + n * h

        def plate(w, b0, b1, h0, h1, r=0.004):
            q = [(-w, b0 + r), (-w + r, b0), (w - r, b0), (w, b0 + r), (w, b1 - r), (w - r, b1), (-w + r, b1), (-w, b1 - r)]
            return loft([[at(a, b, h) for a, b in q] for h in (h0, h1)])

        steel.append(plate(0.0085, -0.045, 0.012, 0.0015, 0.007, 0.003))
        steel.append(plate(0.0065, -0.008, 0.03, 0.007, 0.0105, 0.003))
        steel.append(plate(0.0095, 0.03, 0.046, 0.0015, 0.009, 0.003))
        for a in (-0.0065, 0.0065):
            steel.append(tube([at(a, 0.004, 0.009), at(a, 0.041, 0.0095)], 0.0014, ref=n, sides=6))
        for b in (-0.004, 0.038):
            steel.append(tube([at(-0.0105, b, 0.008), at(0.0105, b, 0.008)], 0.0026, ref=n, sides=8))
    return both(np.concatenate(steel))


def pins():
    """Bonnet pins through the louvre plates with their clips and lanyards."""
    out = []
    x, z = 0.367, -0.12
    y = float(B.top_y(np.array(x), np.array(z))) + 0.012
    out.append(lathe((x, y - 0.012, z), (0, 1, 0.1), [(0, 0.02), (0.0135, 0.02), (0.015, 0.017), (0.015, 0.006), (0.034, 0.006), (0.036, 0.004)], sides=16))
    out.append(tube(rounded([(x - 0.022, y + 0.013, z), (x + 0.02, y + 0.013, z), (x + 0.02, y + 0.017, z + 0.014), (x - 0.02, y + 0.015, z + 0.012)], 0.005), 0.0014, ref=(0, 1, 0), sides=6))
    t = np.linspace(0, 1, 14)
    loop = np.column_stack([x + 0.02 + 0.03 * np.sin(t * 5), y + 0.012 - 0.004 * t, z + 0.012 - 0.05 * t + 0.012 * np.sin(t * 9)])
    out.append(tube(loop, 0.0011, ref=(0, 1, 0), sides=5))
    return both(np.concatenate(out))


def screen_clips():
    """Three clips hold the windscreen's top edge down, each with two screws; bolts round the quarter windows."""
    dark, steel = [], []
    for x in (-0.36, 0.0, 0.36):
        p, n = on_skin([(x, 1.183, -1.09)])
        c, n = p[0], n[0]
        fwd = np.cross((1.0, 0, 0), n)
        fwd /= np.linalg.norm(fwd)
        side = np.array([1.0, 0, 0])
        q = [(-0.02, -0.022), (0.02, -0.022), (0.02, 0.022), (-0.02, 0.022)]
        dark.append(loft([[c + side * a + fwd * b + n * h for a, b in q] for h in (-0.002, 0.003)]))
        for a in (-0.01, 0.01):
            steel.append(lathe(c + side * a - fwd * 0.006 + n * 0.003, n, [(-0.001, 0.0045), (0.0015, 0.0045), (0.0025, 0.003)], sides=8))
    bolts = [(-2.41, 0.81), (-2.52, 0.81), (-2.64, 0.81), (-2.32, 0.92), (-2.25, 1.04), (-2.55, 0.925), (-2.4, 1.03)]
    c, n = on_skin([(float(B.cabin_w(np.array(y), np.array(z))), y, z) for z, y in bolts])
    dark.append(both(np.concatenate([lathe(a, w, [(-0.002, 0.007), (0.002, 0.007), (0.0035, 0.004)], sides=10) for a, w in zip(c, n)])))
    return np.concatenate(dark), np.concatenate(steel)


# --- head lamps --------------------------------------------------------------------------------------------------
def unit_edge(n, grow=0.0):
    """The lamp unit's outline as n points [(u, v), ...], from the same field that cuts its hole in the body."""
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    lo, hi = np.zeros(n), np.full(n, 0.2)
    for _ in range(24):
        r = (lo + hi) / 2
        out = B.unit_outline(r * np.cos(a), r * np.sin(a)) - grow > 0
        lo, hi = np.where(out, lo, r), np.where(out, r, hi)
    return lo * np.cos(a), lo * np.sin(a)


def unit_sheet(columns, rows, depth, grow=0.0):
    """A sheet over the unit's outline: depth(u, v) back from its glass. Faces forward."""
    v = np.linspace(-1, 1, rows + 1) * (B.UNIT_HALF[1] + grow)
    lo, hi = np.zeros(rows + 1), np.full(rows + 1, 0.2)
    for _ in range(24):
        m = (lo + hi) / 2
        out = B.unit_outline(m, v) - grow > 1e-6
        lo, hi = np.where(out, lo, m), np.where(out, m, hi)
    u = np.linspace(-1, 1, columns + 1)[:, None] * lo[None]
    v = np.broadcast_to(v, u.shape)
    p = np.stack([B.UNIT[0] + u, B.UNIT[1] + v, B.unit_z(u, v) - depth(u, v)], -1)
    a, b, c, d = p[:-1, :-1], p[1:, :-1], p[1:, 1:], p[:-1, 1:]
    return np.concatenate([np.stack([a, b, c], 2), np.stack([a, c, d], 2)]).reshape(-1, 3, 3)


LOW_BEAM, HIGH_BEAM = (0.041, 0.0), (-0.06, 0.0)


def bowls(u, v):
    """Two reflectors pressed in one chrome shell, both of upright scallops: a round dish outboard, a squarer one inboard."""
    r = np.hypot(u - LOW_BEAM[0], v - LOW_BEAM[1])
    dish = 0.004 + 0.066 * (1 - (r / 0.076) ** 2)
    p, q = np.abs(u - HIGH_BEAM[0]), np.abs(v)
    box_ = 0.006 + 0.056 * (1 - (p / 0.058) ** 2.4) * np.clip(1 - (q / 0.078) ** 3, 0, 1)
    scallop = 0.0021 * np.abs(np.sin((u - 0.0015) / 0.0145 * np.pi)) * np.clip(r / 0.03 - 0.6, 0, 1)
    return np.clip(smax(dish, box_, 0.012) - scallop, 0.004, 0.075)


def at_unit(u, v, w):
    return np.array([B.UNIT[0] + u, B.UNIT[1] + v, float(B.unit_z(u, v)) - w])


CORNER_X = 0.799  # the wall between the lamp unit and the corner lamp


def round_corner(t, y, back):
    """A point behind the lamp's cover: t = 0 at the wall .. 1 at the outer end on the wing, `back` = depth under the skin."""
    t, y, back = np.broadcast_arrays(*(np.asarray(q, float) for q in (t, y, back)))
    a = t * np.pi / 2
    x0, z0 = CORNER_X + 0.003, B.lamp_rear(y) + 0.013
    lo, hi = np.zeros(t.shape), np.full(t.shape, 0.3)
    for _ in range(26):
        r = (lo + hi) / 2
        out = B.front_face(Points(np.stack([x0 + r * np.sin(a), y, z0 + r * np.cos(a)], -1).reshape(-1, 3).astype(np.float32))).reshape(t.shape) > -back
        lo, hi = np.where(out, lo, r), np.where(out, r, hi)
    return np.stack([x0 + lo * np.sin(a), y, z0 + lo * np.cos(a)], -1)


def lamp_seal():
    """The black seal round the lamp's cover, over the edge of the opening behind it."""

    def at(u, y):  # u: across the front up to the wall, then 1 m = 90 degrees round the corner
        p = round_corner(np.maximum(u - CORNER_X, 0), y, 0.006)
        front = u < CORNER_X
        x = np.where(front, u, p[:, 0])
        lo, hi = np.full(len(u), 0.6), np.full(len(u), 0.9)
        for _ in range(24):
            z = (lo + hi) / 2
            out = B.front_face(Points(np.stack([x, y, z], 1).astype(np.float32))) > -0.006
            lo, hi = np.where(out, lo, z), np.where(out, z, hi)
        return np.stack([x, y, np.where(front, lo, p[:, 2])], 1)

    # the outline, found from the middle of the lamp outwards; u is squeezed so that all sides are about as far away
    a = np.linspace(0, 2 * np.pi, 720, endpoint=False)
    way = np.stack([np.cos(a) * 1.3, np.sin(a) * 0.3], 1)

    def flat(k):
        q = way * k[:, None]
        return CORNER_X + q[:, 0] * np.where(q[:, 0] < 0, 0.8, 1.0), 0.53 + q[:, 1]

    lo, hi = np.zeros(len(a)), np.full(len(a), 0.9)
    for _ in range(18):
        k = (lo + hi) / 2
        out = B.head_lamps(Points(at(*flat(k)).astype(np.float32)), B.LAMP_SEAL) > 0
        lo, hi = np.where(out, lo, k), np.where(out, k, hi)
    p = at(*flat(lo))
    # evenly spaced, 3 mm apart
    q = np.concatenate([p, p[:1]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
    even = np.linspace(0, s[-1], int(s[-1] / 0.003), endpoint=False)
    p = np.stack([np.interp(even, s, q[:, i]) for i in range(3)], 1)
    e = np.eye(3) * 0.002
    n = np.stack([B.front_face(Points((p + d).astype(np.float32))) - B.front_face(Points((p - d).astype(np.float32))) for d in e], 1)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    along = np.roll(p, -1, 0) - np.roll(p, 1, 0)
    b = np.cross(n, along)
    b /= np.linalg.norm(b, axis=1, keepdims=True)
    if (b * (p.mean(0) - p)).sum() < 0:
        b = -b
    section = [(-0.004, -0.003), (-0.004, 0.0006), (-0.0032, 0.0014), (0.0022, 0.0014), (0.003, 0.0006), (0.003, -0.012)]  # (inwards, up)
    rows = np.stack([p + b * i + n * h for i, h in section], 1)
    c = np.roll(rows, -1, 0)
    c1, rows1 = np.roll(c, -1, 1), np.roll(rows, -1, 1)
    out = np.concatenate([np.stack([rows, c, c1], 2), np.stack([rows, c1, rows1], 2)]).reshape(-1, 3, 3)
    volume = np.einsum('ij,ij->i', out[:, 0], np.cross(out[:, 1], out[:, 2])).sum()
    return out if volume > 0 else out[:, ::-1]


def corner_lamp():
    """The part of the lamp that runs round the corner: an upright-fluted reflector and the amber bulb in its cup."""
    flutes, rows = 15, 6
    t = np.linspace(0, 1, flutes * 6 + 1)
    y = np.linspace(B.LAMP_Y[0] + 0.0095, B.LAMP_Y[1] - 0.011, rows + 1)
    dish = 1 - (2 * (y - y[0]) / (y[-1] - y[0]) - 1) ** 2
    p = round_corner(t[:, None], y[None], (0.03 + 0.01 * dish[None]) * (1 - 0.6 * B.smooth((t - 0.55) / 0.45)[:, None]) + 0.0028 * np.abs(np.sin(np.pi * flutes * t))[:, None])
    a, b, c, d = p[:-1, :-1], p[1:, :-1], p[1:, 1:], p[:-1, 1:]
    sheet = np.concatenate([np.stack([a, b, c], 2), np.stack([a, c, d], 2)]).reshape(-1, 3, 3)
    # the wall beside the lamp unit
    ys = np.linspace(y[0] - 0.002, y[-1] + 0.006, 5)
    front, rear = round_corner(0.0, ys, 0.0095), round_corner(0.0, ys, 0.047)
    ring = [*front, *rear[::-1]]
    wall = loft([[(x, q[1], q[2]) for q in ring] for x in (CORNER_X, CORNER_X + 0.003)])
    # bulb, pointing out over the corner
    at, tip = round_corner(np.array([0.42, 0.42]), np.array([0.525, 0.525]), np.array([0.037, 0.01]))
    w = (tip - at) / np.linalg.norm(tip - at)
    cup = lathe(at, w, [(-0.006, 0.0165), (0.004, 0.0165), (0.0055, 0.015), (0.003, 0.0125)], sides=24)
    amber = lathe(at, w, [(0.0, 0.0105), (0.006, 0.0118), (0.011, 0.0112), (0.0155, 0.0088), (0.0182, 0.005), (0.019, 0.0)], sides=22)
    return sheet, wall, cup, amber


def head_lamp_units():
    fwd = (0, 0, 1.0)
    chrome = [unit_sheet(75, 32, bowls)]
    pane = unit_sheet(14, 10, lambda u, v: -0.006 * (1 - (u / 0.125) ** 2) * (1 - (v / 0.075) ** 2), 0.0005)
    # rim of the unit
    n = 72

    def ring(grow, w):
        return np.array([at_unit(p, q, w) for p, q in zip(*unit_edge(n, grow))])

    rings = [ring(-0.0015, 0.045), ring(-0.0015, 0.0005), ring(-0.0005, -0.001), ring(0.0015, -0.0005), ring(0.002, 0.002), ring(0.002, 0.045)]
    r = np.asarray(rings, np.float32)
    p, q = r[:-1], r[1:]
    rim = np.concatenate([np.stack([p, q, np.roll(q, -1, 1)], 2), np.stack([p, np.roll(q, -1, 1), np.roll(p, -1, 1)], 2)]).reshape(-1, 3, 3)
    mid = np.array([*B.UNIT, 0.7])
    k = rim.mean(1)
    face = np.cross(rim[:, 1] - rim[:, 0], rim[:, 2] - rim[:, 0])
    outer = np.arange(len(rim)) % (len(r[0]) * (len(r) - 1)) >= 2 * n  # the first two bands face inwards
    want = np.where(outer, 1, -1) * ((k - mid)[:, :2] * face[:, :2]).sum(1)
    rim[want < 0] = rim[want < 0][:, ::-1]

    metal, bulb = [], []
    c = at_unit(*LOW_BEAM, 0.0)
    # low beam: the bulb's round shield on its stem, the bulb glowing in the hole
    metal.append(lathe(c - (0, 0, 0.066), fwd, [(0, 0.012), (0.02, 0.016), (0.03, 0.026), (0.04, 0.0275), (0.043, 0.026), (0.0415, 0.0185), (0.037, 0.0165), (0.02, 0.015)], sides=36))
    bulb.append(ellipsoid(c - (0, 0, 0.034), (0.0125, 0.0125, 0.012), 10, 18))
    h = at_unit(*HIGH_BEAM, 0.0)
    metal.append(lathe(h - (0, 0, 0.064), fwd, [(0, 0.017), (0.012, 0.016), (0.014, 0.013), (0.013, 0.008)], sides=24))
    bulb.append(lathe(h - (0, 0, 0.055), fwd, [(0, 0.0065), (0.024, 0.0065), (0.028, 0.004)], sides=14))
    metal.append(lathe(h - (0, 0, 0.029), fwd, [(0, 0.0068), (0.007, 0.0066), (0.01, 0.003)], sides=14))
    reflector, wall, cup, amber = corner_lamp()
    return {
        'rubber': both(lamp_seal()),
        'headchrome': both(np.concatenate(chrome)),
        'lensclear': both(pane),
        'lamphousing': both(np.concatenate([rim, wall])),
        'chrome': both(np.concatenate([*metal, cup, reflector])),  # the corner's reflector stays dark at night
        'headbulb': both(np.concatenate(bulb)),
        'amber': both(amber),
    }


# --- tail lamps --------------------------------------------------------------------------------------------------
def tail_lamp_units():
    """What shows through the red covers: ribbed and plain red cells, bulbs, a ribbed clear cell for the reversing lamp."""
    red, deep, clear, bars, metal = [], [], [], [], []

    def cell(out, x0, x1, y0, y1, back, ribs=0.0):
        """A plate parallel to the tail; `ribs`: spacing of the half-round bars across it."""
        ys = [y0, y1]
        prof = [(y, 0.0) for y in ys]
        if ribs:
            m = max(int(round((y1 - y0) / ribs)), 1)
            t = np.linspace(0, 1, m * 6 + 1)
            prof = [(y0 + (y1 - y0) * q, 0.004 * abs(np.sin(np.pi * m * q))) for q in t]
        xs = np.linspace(x0, x1, 5)
        top = np.array([[(x, y, float(B.tail_z(np.array(x), np.array(y))) + back - d) for y, d in prof] for x in xs])
        t = panel(top, (0, 0, 0.004))
        vol = np.einsum('ij,ij->i', t[:, 0], np.cross(t[:, 1], t[:, 2])).sum()
        out.append(t if vol > 0 else t[:, ::-1])

    def bulb(x, y, r=0.02):
        z = float(B.tail_z(np.array(x), np.array(y)))
        metal.append(lathe((x, y, z + 0.021), (0, 0, -1.0), [(0, r), (0.005, r), (0.006, r * 0.95), (0.003, r * 0.8), (0.001, r * 0.4), (0.006, r * 0.36), (0.009, r * 0.2)], sides=24))

    (a, b), (c, d) = B.TAIL_UNITS
    y0, y1 = B.TAIL_Y
    m = 0.007
    # outer unit: a bright ribbed cell beside the boot, two plain ones over a dark reflector
    cell(red, c + m, c + 0.088, y0 + 0.052, y1 - m, 0.014, 0.0085)
    cell(red, c + 0.094, d - m, y0 + 0.082, y1 - m, 0.014, 0.0085)
    cell(deep, c + 0.094, d - m, y0 + m, y0 + 0.076, 0.014)
    cell(deep, c + m, c + 0.088, y0 + m, y0 + 0.046, 0.014)
    # inner unit: plain red with its bulb, and the reversing lamp's ribs beside the black panel
    cell(red, a + 0.108, b - m, y0 + m, y1 - m, 0.022)
    cell(deep, a + m, a + 0.102, y0 + 0.082, y1 - m, 0.014)
    cell(clear, a + m, a + 0.102, y0 + m, y0 + 0.076, 0.016, 0.0085)
    bulb(a + 0.165, 0.625, 0.03)
    lock = lathe((-0.345, 0.662, float(B.tail_z(np.array(0.345), np.array(0.662))) + 0.004), (0, 0.05, -1.0), [(0, 0.0165), (0.009, 0.0165), (0.011, 0.014), (0.0095, 0.011), (0.0115, 0.009), (0.0115, 0.003)], sides=24)
    return {
        'tailweave': both(np.concatenate(red)),
        'reflector': both(np.concatenate(deep)),
        'reverselamp': both(np.concatenate(clear)),
        'chrome': np.concatenate([both(np.concatenate(metal)), lock]),
    }


# --- cockpit -----------------------------------------------------------------------------------------------------
PANEL_AT = np.array([SEAT_X - 0.03, 0.735, -0.855])
PANEL_TILT = np.radians(14)


def on_panel(a, b, h=0.0):
    """a: to the driver's right, b: up the panel, h: toward the driver."""
    up = np.array([0, np.cos(PANEL_TILT), np.sin(PANEL_TILT)])
    out = np.array([0, np.sin(PANEL_TILT), -np.cos(PANEL_TILT)])
    return PANEL_AT + np.array([-a, 0, 0]) + up * b + out * h


def dash():
    """Black shelf under the screen, the separate instrument panel and what is on it, the tunnel, boxes and pipes."""
    out = {k: [] for k in ('carbonmatte', 'lamphousing', 'steel', 'interiorgrey', 'reflector', 'amber', 'gloss', 'cage', 'rubber')}
    shelf = [(-0.47, 0.6), (-0.47, 0.735), (-0.62, 0.77), (-0.74, 0.765), (-0.76, 0.74), (-0.76, 0.6)]
    out['carbonmatte'].append(prism(shelf, -0.68, 0.68, 'x'))
    # instrument panel: tall over the switches on the right, cut away over the wheel
    edge = [(-0.25, -0.085), (0.02, -0.055), (0.24, -0.09), (0.33, -0.06), (0.33, 0.045), (0.27, 0.1), (0.1, 0.085), (-0.25, 0.06)]
    edge = [tuple(p[:2]) for p in rounded([(*p, 0) for p in [((edge[0][0] + edge[-1][0]) / 2, 0), *edge, ((edge[0][0] + edge[-1][0]) / 2, 0)]], 0.022, 5)][:-1]
    out['lamphousing'].append(loft([[on_panel(a, b, h) for a, b in edge] for h in (-0.028, 0.0)]))
    axis = on_panel(0, 0, 1) - on_panel(0, 0, 0)

    def dial(a, b, r):
        out['steel'].append(lathe(on_panel(a, b), axis, [(0, r), (0.01, r), (0.012, r * 0.94), (0.01, r * 0.88), (0.003, r * 0.87)], sides=20))
        out['gloss'].append(lathe(on_panel(a, b), axis, [(0, r * 0.88), (0.0035, r * 0.88)], sides=20))
        for k in np.linspace(-0.75 * np.pi, 0.75 * np.pi, 11):
            d = on_panel(a + np.sin(k) * r, b + np.cos(k) * r) - on_panel(a, b)
            c = on_panel(a, b, 0.0042)
            out['interiorgrey'].append(tube([c + d * 0.68, c + d * 0.8], 0.0008, 0.0011, ref=axis, sides=4))
        d = on_panel(a - 0.8 * r, b - 0.55 * r) - on_panel(a, b)
        out['amber'].append(tube([on_panel(a, b, 0.006), on_panel(a, b, 0.006) + d * 0.72], 0.0008, 0.0013, ref=axis, sides=4))

    dial(-0.2, 0.022, 0.029)
    dial(-0.2, -0.045, 0.029)
    dial(-0.115, 0.0, 0.042)
    dial(0.115, 0.01, 0.036)
    dial(0.0, 0.035, 0.024)

    def knob(a, b, r, h=0.014, mat='carbonmatte'):
        out['steel'].append(lathe(on_panel(a, b), axis, [(0, r * 1.25), (0.002, r * 1.25), (0.0025, r)], sides=10))
        out[mat].append(lathe(on_panel(a, b, 0.002), axis, [(0, r), (h, r * 0.9), (h + 0.001, r * 0.6)], sides=10))

    for j, b in enumerate((0.03, -0.005, -0.04)):
        for a in (0.2, 0.226, 0.252):
            knob(a, b, 0.0055, 0.006, ('carbonmatte', 'interiorgrey', 'carbonmatte')[j])
    knob(0.175, 0.06, 0.013)
    knob(0.225, 0.07, 0.011)
    knob(0.285, 0.01, 0.007, 0.01, 'amber')
    knob(0.285, -0.03, 0.012, 0.006, 'reflector')
    knob(-0.045, -0.02, 0.006, 0.006, 'reflector')
    knob(0.045, -0.015, 0.008, 0.012)
    for a, b in ((-0.235, -0.07), (-0.235, 0.045), (0.31, -0.05), (0.31, 0.035), (0.09, 0.07), (0.0, -0.045)):
        out['steel'].append(lathe(on_panel(a, b), axis, [(0, 0.005), (0.0015, 0.005), (0.0025, 0.003)], sides=8))
    # tunnel with its fold, the gear lever in a round gaiter
    out['carbonmatte'].append(prism([(-0.6, 0.12), (-0.6, 0.5), (-0.8, 0.47), (-1.3, 0.39), (-2.3, 0.34), (-2.3, 0.12)], -0.13, 0.11, 'x'))
    out['steel'].append(lathe((0.03, 0.418, -1.08), (0, 1, 0.12), [(0, 0.062), (0.006, 0.062), (0.007, 0.047)], sides=20))
    out['carbonmatte'].append(lathe((0.03, 0.42, -1.08), (0, 1, 0.12), [(0, 0.047), (0.012, 0.046), (0.016, 0.041), (0.02, 0.043), (0.026, 0.037), (0.03, 0.039), (0.04, 0.026), (0.05, 0.012)], sides=24))
    out['steel'].append(tube([(0.03, 0.46, -1.08), (0.042, 0.6, -1.075)], 0.007, ref=(1, 0, 0), sides=10))
    out['steel'].append(ellipsoid((0.043, 0.618, -1.075), (0.022, 0.024, 0.022), 12, 18))
    # fluid pots on the far left, the ribbed fresh air hose under them
    for x, z in ((0.6, -0.8), (0.545, -0.745), (0.635, -0.72)):
        out['cage'].append(lathe((x, 0.755, z), (0, 1, 0), [(0, 0.024), (0.062, 0.024)], sides=16))
        out['rubber'].append(lathe((x, 0.755, z), (0, 1, 0), [(0.06, 0.0245), (0.061, 0.027), (0.078, 0.027), (0.081, 0.022)], sides=20))
    path = rounded([(0.62, 0.62, -0.6), (0.62, 0.66, -0.8), (0.6, 0.665, -0.93)], 0.08, 8)
    out['steel'].append(ribbed(path, 0.042, 0.0085))
    # electronics on the passenger's bulkhead and door side
    for x0, x1, y0, y1, z in ((-0.3, -0.15, 0.45, 0.62, -0.72), (-0.44, -0.33, 0.47, 0.6, -0.72), (-0.6, -0.47, 0.42, 0.62, -0.74)):
        out['carbonmatte'].append(box((x0, y0, z - 0.05), (x1, y1, z)))
        for x in np.arange(x0 + 0.008, x1 - 0.004, 0.012):
            out['carbonmatte'].append(box((x, y0 + 0.008, z - 0.056), (x + 0.004, y1 - 0.008, z - 0.05)))
        out['steel'].append(lathe(((x0 + x1) / 2, y0 + 0.002, z - 0.026), (0, -1, 0), [(0, 0.013), (0.03, 0.013), (0.032, 0.008)], sides=10))
    # pedals
    for x, w in ((0.27, 0.03), (0.36, 0.028), (0.45, 0.028)):
        out['steel'].append(prism([(-0.5, 0.17), (-0.51, 0.17), (-0.56, 0.27), (-0.55, 0.275)], x - w, x + w, 'x'))
        out['steel'].append(tube([(x, 0.22, -0.53), (x, 0.4, -0.5)], 0.008, ref=(1, 0, 0), sides=8))
    return {k: np.concatenate(v) for k, v in out.items() if v}


def ribbed(path, r, pitch, sides=22):
    """Corrugated hose along a path: open mouth at its last point."""
    path = np.asarray(path, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    m = int(s[-1] / pitch) * 2 + 1
    q = np.linspace(0, s[-1], m)
    c = np.column_stack([np.interp(q, s, path[:, i]) for i in range(3)])
    tang = np.gradient(c, axis=0)
    rings = []
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    for i, (p, w) in enumerate(zip(c, tang)):
        u, v, _ = frame(w, (1, 0, 0))
        rr = r - (0.0045 if i % 2 else 0)
        rings.append(p + rr * (np.outer(np.cos(a), u) + np.outer(np.sin(a), v)))
    u, v, w = frame(tang[-1], (1, 0, 0))
    for rr, back in ((r * 0.9, 0.0), (r * 0.86, -0.05)):
        rings.append(c[-1] + w * back + rr * (np.outer(np.cos(a), u) + np.outer(np.sin(a), v)))
    return loft(rings)


def steering_wheel():
    """Grey suede rim on a flat black three-spoke plate with a ring of bolts. Returns (rim, plate and column, bolts)."""
    t = np.radians(WHEEL_TILT)
    axis = np.array([0, -np.sin(t), np.cos(t)])
    c = np.array(WHEEL_AT)
    right, up = np.array([-1.0, 0, 0]), np.array([0, np.cos(t), np.sin(t)])

    def at(a, r, h):
        return c + (right * np.cos(a) + up * np.sin(a)) * r + axis * h

    rim = [torus(c, axis, WHEEL_R, 0.0155, 48, 12)]
    plate, bolts = [], []
    for a in np.radians([8, 172, 270]):
        rim.append(tube([at(a, WHEEL_R - 0.035, 0.004), at(a, WHEEL_R - 0.008, 0.001)], 0.014, 0.008, ref=axis, sides=12))
        d = np.array([(0.03, 0.55), (0.06, 0.3), (0.1, 0.17), (WHEEL_R - 0.012, 0.085)])
        q = [(r, a + w) for r, w in d] + [(r, a - w) for r, w in d[::-1]]
        plate.append(loft([[at(p, r, h) for r, p in q] for h in (0.004, 0.008)]))
    plate.append(lathe(c + axis * 0.002, axis, [(0, 0.03), (0, 0.044), (0.008, 0.044), (0.01, 0.036), (0.05, 0.034), (0.05, 0.02)], sides=28))
    plate.append(tube([c + axis * 0.05, c + axis * 0.3], 0.02, ref=(1, 0, 0)))
    for a in np.radians(np.arange(6) * 60 + 30):
        bolts.append(lathe(at(a, 0.036, 0.003), -axis, [(0, 0.0042), (0.003, 0.0038), (0.0035, 0.002)], sides=8))
    return np.concatenate(rim), np.concatenate(plate), np.concatenate(bolts)


def net():
    """
    Webbing across the driver's open window, and the stay bar across each front window. The net is cloth: it hangs from
    its upper edge, bellies out between its corners, and no strap runs quite straight.
    """
    out = []
    z0, z1, foot = -0.99, -1.462, 0.793

    def head(z):
        return np.minimum(1.118, 0.782 + (-0.67 - z) * 0.67)

    def at(u, v, over=0.0):  # u: front to rear, v: foot to head
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        belly = np.sin(np.pi * u) * np.sin(np.pi * np.clip(v, 0, 1) ** 0.8)
        z = z0 + (z1 - z0) * u
        y = foot + (head(z) - foot) * v
        # the free edges draw in, the cross straps sag between the uprights, and each strap wanders a little
        z = z + 0.022 * np.sin(np.pi * v) * (2 * u - 1) + 0.0028 * np.sin(5.3 * v + 9.1 * u)
        y = y - 0.014 * np.sin(np.pi * u) * np.sin(np.pi * np.clip(0.15 + 0.8 * v, 0, 1)) + 0.0018 * np.sin(8 * u + 5 * v)
        x = B.cabin_w(y, z) - 0.034 + 0.02 * belly - 0.006 * np.sin(6 * u + 4.4 * v) * np.sin(np.pi * v) + over
        return np.stack([x, y, z], -1)

    def strap(p, half):
        """A flat strap along the cloth."""
        out.append(tube(p, 0.0009, half, ref=np.array([0, 0, 1.0]) if abs(p[-1][1] - p[0][1]) > abs(p[-1][2] - p[0][2]) else np.array([0, 1.0, 0]), sides=6))

    ups, across = np.linspace(0, 1, 7), np.linspace(0, 1, 6)
    fine = np.linspace(0, 1, 19)
    for i, u in enumerate(ups):  # woven: over one, under the next
        strap(at(u, fine, 0.0012 * np.cos(np.pi * (5 * fine + i))), 0.0105 if i in (0, 6) else 0.0085)
    for j, v in enumerate(across):
        strap(at(fine, v, -0.0012 * np.cos(np.pi * (6 * fine + j))), 0.0115 if j in (0, 5) else 0.0085)
    # loops round the rod at its head, short ties down to the door
    rod = at(np.linspace(-0.03, 1.03, 12), 1.0) + (-0.004, 0.012, 0)
    out.append(tube(rod, 0.0055, ref=(1, 0, 0), sides=8))
    for u in ups:
        p = at(u, 1.0)
        out.append(tube([p + (0.001, -0.006, 0), p + (0.004, 0.012, 0), p + (-0.003, 0.0195, 0), p + (-0.011, 0.012, 0), p + (-0.004, -0.006, 0)], 0.0009, 0.0085, ref=(0, 0, 1), sides=6))
    for u in (0.02, 0.5, 0.98):
        p = at(u, 0.0)
        out.append(tube([p, p + (-0.004, -0.012, 0.002), p + (-0.003, -0.026, 0.001)], 0.0009, 0.0085, ref=(0, 0, 1), sides=6))

    def by_window(z, y, inset):
        return (float(B.cabin_w(np.array(y), np.array(z))) - inset, y, z)

    rods = [both(tube([by_window(-1.095, 1.075, 0.012), by_window(-1.44, 0.8, 0.012)], 0.0065, ref=(1, 0, 0), sides=10))]
    rods.append(both(tube([by_window(-0.94, 0.79, 0.008), by_window(-0.94, 0.985, 0.008)], 0.004, 0.006, ref=(1, 0, 0), sides=8)))
    return np.concatenate(out + rods)


def duct_mesh():
    """Woven wire at the back of the side intakes, facing forward: from the lip in to the end of the floor, in a thin frame."""
    _, lip, mid, half = B.DUCT
    out = float(B.side_w(mid, np.float32(lip)) + B.duct_rise(np.float32(lip))) - 0.005
    deep = float(B.side_w(mid, np.float32(lip))) - B.DUCT_FLOOR - 0.008

    def on(u, y):  # u: 0 at the lip, 1 at the floor
        u, y = np.broadcast_arrays(np.asarray(u, float), np.asarray(y, float))
        return np.stack([out + (deep - out) * u, y, lip + 0.003 + (B.DUCT_BACK - 0.003) * u], -1)

    step, top = 0.0088, half - 0.0035
    wire = [tube(on(u, np.array([mid - top, mid + top])), 0.0008, ref=(1, 0, 0), sides=4) for u in np.arange(step / 2, out - deep, step) / (out - deep)]
    wire += [tube(on(np.array([0, 1]), mid + k * step), 0.0008, ref=(0, 1, 0), sides=4) for k in range(-8, 9)]
    wire += [tube(on(u, np.array([mid - top, mid + top])), 0.0014, 0.0022, ref=(1, 0, 0), sides=6) for u in (0, 1)]
    wire += [tube(on(np.array([0, 1]), mid + side * top), 0.0014, 0.0022, ref=(0, 1, 0), sides=6) for side in (-1, 1)]
    return both(np.concatenate(wire))


def parts():
    pods, mirror_glass = mirrors()
    pipe, soot = exhaust()
    white, dark = vanes()
    studs, screws, slots = fasteners()
    catches = latches()
    clips, clip_screws = screen_clips()
    rim, spokes, wheel_bolts = steering_wheel()
    handles, gaskets, lock = door_handles()
    return [
        ('lamphousing', np.concatenate([radiators(), pipe])),
        ('body', louvres()),
        ('body', white),
        ('body', handles),
        ('bodychar', dark),
        *head_lamp_units().items(),
        *tail_lamp_units().items(),
        *dash().items(),
        ('rubber', np.concatenate([slots, clips, soot, gaskets])),
        ('steel', np.concatenate([catches, clip_screws, pins(), lock, wheel_bolts])),
        ('satin', np.concatenate([studs, screws])),
        ('flagred', tow_eye()),
        ('gloss', pods),
        ('mirror', mirror_glass),
        ('rubber', wiper()),
        ('rubber', aerials()),
        ('carbonmatte', floor()),
        ('cage', cage()),
        ('carbonmatte', seat()),
        ('interiorgrey', rim),
        ('rubber', spokes),
        ('rubber', net()),
        ('interiorgrey', duct_mesh()),
    ]
