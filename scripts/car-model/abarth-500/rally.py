"""
The rally kit of the Abarth 500, laid on the road car's body (source.py) in the game's axes (metres, z = 0 at the centre
of mass): lamp pod, mud flaps, roof vent, bonnet vents and pins, sump guard, tow straps, aerials, a tail lamp for reverse,
and the stripped cabin (roll cage, harnesses, floor, extinguisher, levers). `build(skin)` -> {part material: [triangles]}.
The meshing helpers are the Yugo kit's.
"""

import numpy as np
from kit import Kit, dense, inset, round_poly, round_rect, sheet, strip  # yugo-rally/kit.py
from solids import box, ellipsoid, prism, rounded, tube  # norma-m20-fc/solids.py
from source import AXLE_F, AXLE_R

V = np.array

# the four lamps of the pod: (x, y) of the middle and z of the rim's front face
POD = [(0.092, 0.718, 1.662), (0.262, 0.708, 1.652)]
POD = [(s * x, y, z) for x, y, z in POD for s in (1, -1)]
LAMP_R = 0.073
BULB_BACK = 0.052  # the bulb behind the rim's face


def turned(c, rows, ref, sides=40):
    """A surface of revolution about the car's long axis through `c`: rows of (radius, z from the face)."""
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    rings = [np.column_stack([c[0] + r * np.cos(a), c[1] + r * np.sin(a), np.full(sides, c[2] + z)]) for r, z in rows]
    return strip(rings, ref, True)


def lamp(k, c):
    xy, z = V(c[:2]), c[2]
    out = lambda q: np.column_stack([q[:, :2] - xy, np.zeros(len(q))])  # noqa: E731
    inw = lambda q: np.column_stack([xy - q[:, :2], np.full(len(q), 0.04)])  # noqa: E731
    fwd = (0, 0, 1)
    k.add('gloss', turned(c, [(0.028, -0.088), (0.052, -0.08), (0.066, -0.062), (LAMP_R + 0.002, -0.038), (LAMP_R + 0.002, -0.008)], lambda q: out(q) - (0, 0, 0.02)))
    k.add('gloss', turned(c, [(0.0001, -0.089), (0.028, -0.088)], (0, 0, -1)))
    # bright rim
    k.add('gloss', turned(c, [(LAMP_R + 0.002, -0.008), (LAMP_R + 0.006, -0.006), (LAMP_R + 0.006, 0.004)], out))
    k.add('gloss', turned(c, [(LAMP_R + 0.006, 0.004), (LAMP_R + 0.004, 0.007), (LAMP_R, 0.007)], fwd))
    k.add('satin', turned(c, [(LAMP_R, 0.007), (LAMP_R - 0.004, 0.0075)], fwd))
    k.add('gloss', turned(c, [(LAMP_R - 0.004, 0.0075), (LAMP_R - 0.009, -0.002)], inw))
    # reflector: a paraboloid down to the bulb
    r = np.linspace(LAMP_R - 0.009, 0.012, 9)
    k.add('headchrome', turned(c, [(v, -0.002 - 0.05 * (1 - (v / (LAMP_R - 0.009)) ** 2)) for v in r], inw))
    k.add('gloss', turned(c, [(0.012, -0.051), (0.0001, -0.051)], fwd))
    t = np.linspace(0, np.pi / 2, 6)
    k.add('headbulb', turned(c, [(0.011 * np.cos(v), -BULB_BACK + 0.014 * np.sin(v)) for v in t[:-1]] + [(0.0001, -BULB_BACK + 0.014)], lambda q: np.column_stack([q[:, :2] - xy, np.full(len(q), 0.01)]), 24))
    # the cap in front of the bulb, on its strut
    k.add('satin', turned(c, [(0.0001, -0.018), (0.012, -0.02), (0.016, -0.025)], fwd, 24))
    k.add('satin', box((c[0] - 0.003, c[1] - LAMP_R + 0.008, z - 0.027), (c[0] + 0.003, c[1] - 0.012, z - 0.023)))
    # the glass, slightly domed
    dome = lambda v: 0.004 + 0.011 * (1 - (v / (LAMP_R - 0.006)) ** 2)  # noqa: E731
    k.add('lensclear', turned(c, [(v, dome(v)) for v in np.linspace(LAMP_R - 0.006, 0.0001, 8)], fwd))
    for dx in np.linspace(-0.045, 0.045, 7):
        h = np.sqrt((LAMP_R - 0.012) ** 2 - dx**2)
        pts = [(c[0] + dx, c[1] + v, z + dome(np.hypot(dx, v)) + 0.0004) for v in np.linspace(-h, h, 9)]
        k.add('lensclear', tube(pts, 0.0022, 0.001, ref=(1, 0, 0), sides=6))


def lamp_pod(k):
    """Four lamps on a carbon plate that follows the nose between the head lamps."""
    ring = round_poly([(-0.33, 0.652), (0.33, 0.652), (0.352, 0.7), (0.31, 0.775), (0.12, 0.805), (-0.12, 0.805), (-0.31, 0.775), (-0.352, 0.7)], 0.03)

    def on(h):
        return lambda q: np.column_stack([q[:, 0], q[:, 1], k.skin.front(q[:, 0], q[:, 1]) + h])

    k.add('carbonmatte', sheet(ring, on(0.016), (0, 0, 1), 0.02))
    r = dense(ring, 0.015, True)
    mid = V([0, 0.72, 1.45])
    k.add('carbonmatte', strip([on(0.016)(r), on(-0.004)(r)], lambda c: (c - mid) * (1, 1, 0.1), True))
    for c in POD:
        lamp(k, c)
        back = float(k.skin.front(c[0], c[1]))
        k.add('gloss', tube([(c[0], c[1], back), (c[0], c[1], c[2] - 0.08)], 0.02, ref=(0, 1, 0), sides=10))
    # the bar they are bolted to, with a foot at each end
    y = 0.632
    bar = [(x, y, float(k.skin.front(x, y)) + 0.045) for x in np.linspace(-0.34, 0.34, 15)]
    k.add('gloss', tube(bar, 0.011, ref=(0, 1, 0), sides=10))
    for x in (-0.34, -0.092, 0.092, 0.34):
        k.add('gloss', tube([(x, y, float(k.skin.front(x, y)) - 0.01), (x, y, float(k.skin.front(x, y)) + 0.045)], 0.009, ref=(0, 1, 0), sides=8))
    for c in POD:
        k.add('gloss', tube([(c[0], y, float(k.skin.front(c[0], y)) + 0.045), (c[0], c[1] - LAMP_R + 0.004, c[2] - 0.045)], 0.007, ref=(1, 0, 0), sides=8))


def mud_flaps(k):
    """A rubber flap behind each wheel, hung on an aluminium strip."""
    for z, top, low, x0, x1 in ((AXLE_F - 0.352, 0.34, 0.115, 0.575, 0.805), (AXLE_R - 0.36, 0.385, 0.12, 0.575, 0.805)):
        for s in (1, -1):
            def place(q, dz=0.0, s=s, z=z, top=top, low=low):
                sag = ((top - q[:, 1]) / (top - low)) ** 2  # it trails back towards its foot
                return np.column_stack([q[:, 0] * s, q[:, 1], z - 0.035 * sag + dz])

            ring = round_rect(x0, x1, low, top, 0.018, 4)
            k.add('flagred', sheet(ring, lambda q: place(q, 0.004), (0, 0, 1), 0.025))
            k.add('flagred', sheet(ring, lambda q: place(q, -0.004), (0, 0, -1), 0.025))
            r = dense(ring, 0.02, True)
            mid = V([s * (x0 + x1) / 2, (top + low) / 2])
            k.add('flagred', strip([place(r, 0.004), place(r, -0.004)], lambda c, m=mid: np.column_stack([c[:, :2] - m, np.zeros(len(c))]), True))
            a, b = sorted((s * (x0 + 0.01), s * (x1 - 0.01)))
            k.add('satin', box((a, top - 0.035, z - 0.012), (b, top - 0.012, z + 0.009)))
            pts = [(s * x, top - 0.0235, z + 0.009) for x in np.linspace(x0 + 0.03, x1 - 0.03, 4)]
            k.rivets(pts, [(0, 0, 1)] * 4)


def roof_vent(k):
    """The roof scoop of a gravel car: a low hood with its mouth facing forward, meshed."""
    z0, z1 = -0.1, -0.52  # mouth, tail
    half, high = 0.175, 0.07

    def section(t, grow=0.0):
        """Across the scoop at t = 0 (mouth) .. 1 (tail): a flat-topped arch on the roof."""
        z = z0 + (z1 - z0) * t
        w = half - 0.035 * t + grow
        h = high * (1 - t**1.6) + grow
        x = np.linspace(-w, w, 25)
        u = np.abs(x) / w
        y = k.skin.y(x, np.full(25, z)) - 0.004 + h * np.clip((1 - u) / 0.28, 0, 1) ** 0.6
        return np.column_stack([x, y, np.full(25, z)])

    rows = [section(t) for t in np.linspace(0, 1, 13)]
    k.add('body', strip(rows, (0, 1, 0.1)))
    mouth = rows[0]
    lip = mouth + (0, 0.006, 0.008)
    k.add('body', strip([mouth, lip], (0, 1, 0.3)))
    k.add('trim', strip([lip, mouth - (0, 0.006, -0.002)], (0, 0, 1)))
    # inside: dark floor and back wall behind a woven mesh
    deep = mouth - (0, 0, 0.09)
    foot = np.column_stack([mouth[:, 0], k.skin.y(mouth[:, 0], mouth[:, 2]) - 0.002, mouth[:, 2]])
    k.add('interior', strip([mouth, deep], (0, -1, 0)))
    k.add('interior', strip([deep, foot - (0, 0, 0.09)], (0, 0, 1)))
    k.add('interior', strip([foot, foot - (0, 0, 0.09)], (0, 1, 0)))
    for x in np.arange(-half + 0.02, half - 0.01, 0.013):
        y0 = float(np.interp(x, foot[:, 0], foot[:, 1]))
        y1 = float(np.interp(x, mouth[:, 0], mouth[:, 1]))
        if y1 - y0 > 0.006:
            k.add('satin', tube([(x, y0, z0 - 0.012), (x, y1 - 0.003, z0 - 0.012)], 0.0011, ref=(1, 0, 0), sides=4))
    for h in np.arange(0.012, high - 0.006, 0.013):
        w = half - 0.05
        x = np.linspace(-w, w, 9)
        k.add('satin', tube(np.column_stack([x, k.skin.y(x, np.full(9, z0)) + h, np.full(9, z0 - 0.0105)]), 0.0011, ref=(0, 1, 0), sides=4))


def bonnet_vents(k):
    """A louvred outlet on each side of the bonnet."""
    for s in (1, -1):
        corners = [(s * 0.17, 1.27), (s * 0.155, 1.06), (s * 0.31, 1.045), (s * 0.3, 1.245)]
        ring = round_poly(corners, 0.018)
        hole = round_poly(inset(corners, 0.015), 0.01)

        def on(h):
            return lambda q: np.column_stack([q[:, 0], k.skin.y(q[:, 0], q[:, 1]) + h, q[:, 1]])

        k.add('carbonmatte', sheet(ring, on(0.0075), (0, 1, 0), 0.02, [hole]))
        r, h = dense(ring, 0.012, True), dense(hole, 0.012, True)
        mid = on(0.0075)(r).mean(0)
        k.add('carbonmatte', strip([on(0.0075)(r), on(-0.002)(r)], lambda c: (c - mid) * (1, 0.1, 1), True))
        k.add('trim', strip([on(0.0075)(h), on(0.001)(h)], lambda c: mid - c, True))
        k.add('trim', sheet(hole, on(0.0012), (0, 1, 0), 0.02))
        x = np.linspace(s * 0.174, s * 0.293, 7)
        for z0 in np.linspace(1.08, 1.225, 6):
            z = np.full(7, z0) - 0.09 * (np.abs(x) - 0.17) * 0.4
            rows = [np.column_stack([x, k.skin.y(x, z + dz) + dy, z + dz]) for dz, dy in ((0.012, 0.0025), (0.002, 0.0065), (-0.012, 0.011))]
            k.add('gloss', np.concatenate([strip(rows, (0, 1, 0.3)), strip([rows[-1], rows[-1] - (0, 0.0016, 0)], (0, 0, -1))]))


def bonnet_pins(k):
    for s in (1, -1):
        x, z = s * 0.33, 1.36
        y = float(k.skin.y(x, z))
        n = V([0.08 * s, 1, 0.45])
        n /= np.linalg.norm(n)
        c = V([x, y, z])
        a = np.linspace(0, 2 * np.pi, 20, endpoint=False)
        u = np.cross(n, (1, 0, 0))
        u /= np.linalg.norm(u)
        w = np.cross(n, u)

        def disc(r, h):
            return c + n * h + np.outer(r * np.cos(a), u) + np.outer(r * np.sin(a), w)

        k.add('satin', strip([disc(0.015, -0.001), disc(0.015, 0.003), disc(0.011, 0.004), disc(0.0001, 0.004)], n + (0, 0.2, 0), True))
        k.add('steel', tube([c, c + n * 0.016], 0.004, ref=(1, 0, 0), sides=8))
        loop = V([c + n * 0.011 + u * 0.019 * np.cos(t) + w * 0.004 * np.sin(t) for t in np.linspace(0.35, 2 * np.pi - 0.35, 18)])
        k.add('steel', tube(loop, 0.0014, ref=n, sides=6))


def sump_guard(k):
    """An aluminium plate under the nose, its front edge turned up to the splitter."""
    z = V([0.6, 1.25, 1.42, 1.52, 1.58])
    y = V([0.2, 0.2, 0.206, 0.222, 0.248])
    half = V([0.34, 0.42, 0.42, 0.38, 0.32])
    rows = [np.column_stack([np.linspace(-w, w, 7), np.full(7, h), np.full(7, v)]) for v, h, w in zip(z, y, half)]
    k.add('satin', strip(rows, (0, -1, 0.3)))
    k.add('satin', strip([r + (0, 0.006, 0) for r in rows], (0, 1, -0.3)))
    k.add('satin', strip([rows[-1], rows[-1] + (0, 0.006, 0)], (0, 0, 1)))
    for i in (0, -1):
        edge = V([r[i] for r in rows])
        k.add('satin', strip([edge, edge + (0, 0.006, 0)], (1 if i else -1, 0, 0)))
    pts = [(s * x, 0.199, v) for s in (1, -1) for x, v in ((0.36, 1.2), (0.3, 0.8))]
    k.rivets(pts, [(0, -1, 0)] * len(pts), r=0.009)
    # two ribs pressed into it
    for x in (-0.16, 0.16):
        k.add('satin', tube([(x, 0.199, 0.72), (x, 0.199, 1.34)], 0.014, 0.006, ref=(1, 0, 0), sides=8))


def tow_straps(k):
    """A red loop of webbing out of each bumper."""
    for x, y, z, way in ((-0.44, 0.3, float(k.skin.front(-0.44, 0.3)), 1), (0.44, 0.3, float(k.skin.front(0.44, 0.3)), 1), (-0.3, 0.4, float(k.skin.back(-0.3, 0.4)), -1)):
        pts = [(x, y, z - way * 0.02), (x, y, z + way * 0.035), (x, y - 0.014, z + way * 0.058), (x, y - 0.04, z + way * 0.055), (x, y - 0.05, z + way * 0.03), (x, y - 0.036, z - way * 0.012)]
        k.add('flagred', tube(rounded(pts, 0.012, 4), 0.022, 0.0045, ref=(1, 0, 0), sides=10))
        k.add('satin', box((x - 0.026, y - 0.008, z - 0.012 + way * 0.01), (x + 0.026, y + 0.01, z + 0.006 + way * 0.01)))


def aerials(k):
    for x, z, h in ((0.16, -0.9, 0.3), (-0.16, -0.98, 0.22)):
        y = float(k.skin.y(x, z))
        k.add('trim', tube([(x, y - 0.004, z), (x, y + 0.022, z - 0.01)], 0.012, ref=(1, 0, 0), sides=10))
        k.add('trim', tube([(x, y + 0.02, z - 0.009), (x, y + h, z - 0.009 - h * 0.45)], 0.0022, ref=(1, 0, 0), sides=6))


def reverse_lamp(k):
    """A white lamp in the diffuser, beside the middle grille."""
    z = float(k.skin.back(0.19, 0.34))
    k.add('gloss', box((0.155, 0.312, z - 0.004), (0.235, 0.368, z + 0.09)))
    k.add('reverselamp', sheet(round_rect(0.163, 0.227, 0.319, 0.361, 0.012), lambda q: np.column_stack([q, np.full(len(q), z - 0.0055)]), (0, 0, -1), 0.012))


def sun_strip(k):
    """The banner across the top of the windscreen (the livery writes it on the front chart)."""
    z = np.linspace(0.02, 0.4, 381)
    rows = [[] for _ in range(6)]
    for x in np.linspace(-1, 1, 41):
        half = np.linspace(0.515, 0.55, 6)
        for i, t in enumerate(np.linspace(0, 1, 6)):
            v = x * half[i]
            y = k.skin.y(np.full(len(z), v), z)
            # from the glass's top edge (tucked just under the roof's), a band's height down the screen
            top = k.skin.glass_top(float(np.clip(v, -0.5, 0.5))) - 0.004
            at = float(np.interp(-(float(k.skin.y(v, top)) - 0.095 * t), -y, z))
            rows[i].append((v, float(k.skin.y(v, at)) + 0.0025, at + 0.0012))
    k.add('body', strip([V(r) for r in rows], (0, 0.7, 0.7)))


# --- cabin ----------------------------------------------------------------------------------------------------

FLOOR = 0.3
SEAT_X = 0.35


def tubes(k, *runs, r=0.019):
    for pts in runs:
        k.add('cage', tube(rounded(pts, 0.05, 5) if len(pts) > 2 else V(pts), r, ref=(0.31, 0.17, 0.93), sides=10))


def cage(k):
    for s in (1, -1):
        tubes(
            k,
            # A-pillar leg and roof bar
            [(s * 0.6, FLOOR, 0.54), (s * 0.63, 0.98, 0.6), (s * 0.52, 1.42, 0.02), (s * 0.5, 1.45, -0.74)],
            # rear stay down to the wheel house
            [(s * 0.5, 1.44, -0.8), (s * 0.5, 0.82, -1.45)],
            # door bars, crossed
            [(s * 0.65, 0.78, 0.62), (s * 0.64, 0.45, -0.72)],
            [(s * 0.62, 0.44, 0.55), (s * 0.65, 0.8, -0.74)],
        )
    tubes(
        k,
        [(0.62, FLOOR, -0.76), (0.64, 0.95, -0.76), (0.5, 1.45, -0.78), (-0.5, 1.45, -0.78), (-0.64, 0.95, -0.76), (-0.62, FLOOR, -0.76)],
        [(0.52, 1.425, 0.01), (-0.52, 1.425, 0.01)],
        [(0.49, 1.44, -0.82), (-0.48, 0.83, -1.43)],
        [(-0.49, 1.44, -0.82), (0.48, 0.83, -1.43)],
        [(0.63, 0.86, -0.77), (-0.63, 0.86, -0.77)],
        [(0.49, 1.43, -0.02), (-0.46, 1.45, -0.74)],
    )


def harnesses(k):
    """Red belts down the front seats and a sub strap, in front of the source's seat backs."""
    for x in (SEAT_X, -SEAT_X):
        for e in (0.065, -0.065):
            pts = [(x + e, y, z) for y, z in ((0.62, -0.5), (0.76, -0.565), (0.92, -0.6), (1.08, -0.65))]
            k.add('flagred', tube(V(pts), 0.022, 0.0025, ref=(0, 0.25, 1), sides=6))
            k.add('satin', box((x + e - 0.016, 0.93, -0.603), (x + e + 0.016, 0.955, -0.593)))
        # the source's seats are a back and its bolsters: the cushion, its thigh supports and the mounts
        k.add('interior', ellipsoid((x, 0.475, -0.33), (0.19, 0.055, 0.19), 12, 24, 0.45))
        for s in (0.165, -0.165):
            k.add('interior', ellipsoid((x + s, 0.51, -0.34), (0.045, 0.06, 0.18), 10, 16, 0.6))
        for s in (0.15, -0.15):
            k.add('steel', box((x + s - 0.018, FLOOR, -0.46), (x + s + 0.018, 0.45, -0.2)))


def cabin(k):
    """Stripped floor, bulkheads, levers and the extinguisher."""
    # (narrow between the wheels, so nothing shows in the arches)
    k.add('interior', box((-0.7, FLOOR - 0.025, -1.05), (0.7, FLOOR, 0.54)))
    k.add('interior', box((-0.56, FLOOR - 0.025, 0.54), (0.56, FLOOR, 0.9)))
    k.add('interior', box((-0.56, FLOOR, 0.88), (0.56, 0.9, 0.9)))  # bulkhead
    k.add('interior', box((-0.56, FLOOR - 0.025, -1.12), (0.56, 0.66, -1.05)))  # ahead of the rear wheels
    k.add('interior', box((-0.54, 0.66, -1.75), (0.54, 0.685, -1.1)))  # boot floor
    k.add('interior', prism([(-0.09, FLOOR), (0.09, FLOOR), (0.055, FLOOR + 0.1), (-0.055, FLOOR + 0.1)], -1.1, 0.8, 'z'))
    # sequential gear lever and the upright handbrake beside it
    k.add('satin', tube([(0.09, FLOOR + 0.09, -0.02), (0.12, 0.72, -0.06), (0.14, 0.84, -0.1)], 0.01, ref=(1, 0, 0), sides=8))
    k.add('rubber', ellipsoid((0.14, 0.86, -0.102), (0.024, 0.03, 0.024)))
    k.add('satin', tube([(0.02, FLOOR + 0.09, -0.14), (0.02, 0.74, -0.12)], 0.009, ref=(1, 0, 0), sides=8))
    k.add('flagred', tube([(0.02, 0.66, -0.123), (0.02, 0.76, -0.118)], 0.015, ref=(1, 0, 0), sides=10))
    # extinguisher between the seats
    k.add('flagred', tube([(-0.05, FLOOR + 0.155, -0.62), (-0.05, FLOOR + 0.155, -0.3)], 0.055, ref=(0, 1, 0), sides=16))
    k.add('satin', tube([(-0.05, FLOOR + 0.155, -0.3), (-0.05, FLOOR + 0.155, -0.26)], 0.018, ref=(0, 1, 0), sides=10))
    for z in (-0.55, -0.38):
        k.add('satin', tube(V([(-0.05 + 0.058 * np.cos(t), FLOOR + 0.155 + 0.058 * np.sin(t), z) for t in np.linspace(0, 2 * np.pi, 17)]), 0.006, 0.002, ref=(0, 0, 1), sides=6))
    # co-driver's footrest
    k.add('satin', prism([(0.62, FLOOR), (0.64, FLOOR), (0.74, FLOOR + 0.16), (0.72, FLOOR + 0.16)], -0.55, -0.2, 'x'))


def build(skin):
    k = Kit(skin)
    for f in (lamp_pod, mud_flaps, roof_vent, bonnet_vents, bonnet_pins, sump_guard, tow_straps, aerials, reverse_lamp, sun_strip, cage, harnesses, cabin):
        f(k)
    return k.out

