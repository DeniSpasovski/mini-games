"""
The rally kit of the Abarth 500, laid on the road car's body (source.py) in the game's axes (metres, z = 0 at the centre
of mass): lamp pod, fender outlets, sills, splitter, intakes and intercooler, the two-deck rear wing, mud flaps, roof and bonnet vents,
bonnet pins, sump guard, tow straps, aerial, a tail lamp for reverse,
and the stripped cabin (roll cage, harnesses, floor, extinguisher, levers). `build(skin)` -> {part material: [triangles]}.
The meshing helpers are the Yugo kit's.
"""

import numpy as np
from shapely.geometry import LineString, Polygon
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


# --- the wide fenders (their shape is source.py `widen`) -------------------------------------------------------


def fender_outlets(k):
    """The slatted outlet in the step where each front fender ends at the door, and the bolts that hold the fenders on."""
    y = np.linspace(0.36, 0.66, 31)
    z = door_line(y)
    lip = k.skin.x(z + 0.02, y) - 0.004
    door = k.skin.x(z - 0.03, y) - 0.012
    for s in (1, -1):
        side = V([s, 1, 1])
        k.add('trim', strip([np.column_stack([v, y, z + 0.016]) * side for v in (door, lip)], (0, 0, -1)))
        # its floor, so the gap at the door is not a hole into the cabin
        k.add('trim', strip([np.column_stack([door + 0.002, y, z + v]) * side for v in (0.018, -0.02)], (s, 0, 0)))
        for h in np.arange(0.385, 0.645, 0.03):
            a, b = float(np.interp(h, y, door)), float(np.interp(h, y, lip))
            if b - a > 0.02:
                at = float(door_line(h)) + 0.01
                k.add('gloss', tube(V([(a, h, at), (b - 0.016, h + 0.004, at)]) * side, 0.005, 0.0025, ref=(0, 1, 0), sides=6))
        # behind the door's lower rear corner, where its gap looked through to the cage
        k.add('trim', strip([[(s * 0.7, y0, -0.56), (s * 0.7, y0, -0.8)] for y0 in (0.36, 0.72)], (s, 0, 0)))
        bolts = [(1.27, 0.56), (1.24, 0.62), (0.56, 0.64), (0.545, 0.44), (-0.98, 0.42), (-1.0, 0.54), (-1.78, 0.6), (-1.8, 0.48)]
        for bz, by in bolts:
            d = 0.01
            n = V([1, -(float(k.skin.x(bz, by + d)) - float(k.skin.x(bz, by - d))) / (2 * d), -(float(k.skin.x(bz + d, by)) - float(k.skin.x(bz - d, by))) / (2 * d)])
            k.rivets([(s * float(k.skin.x(bz, by)), by, bz)], [n * side], r=0.007, two=False)


def door_line(y):
    """z of the front fender's rear edge at height `y`."""
    return np.interp(y, [0.37, 0.42, 0.47, 0.52, 0.57, 0.62, 0.7], [0.456, 0.468, 0.478, 0.485, 0.49, 0.493, 0.494])


def sills(k):
    """A deep squared skirt under each door, from flare to flare, on a thin carbon edge."""
    z = np.linspace(AXLE_R + 0.43, AXLE_F - 0.43, 40)
    n = len(z)
    skin = k.skin.x(z, np.full(n, 0.34))
    for s in (1, -1):
        def row(x, y):
            return np.column_stack([s * np.broadcast_to(x, n), np.full(n, y), z])

        top = [row(skin - 0.03, 0.34), row(0.838, 0.33), row(0.862, 0.308), row(0.866, 0.256)]
        k.add('body', strip(top, lambda c, s=s: (c - V([s * 0.75, 0.28, 0])) * (1, 1, 0)))
        lo, hi = 0.234, 0.256
        k.add('carbonmatte', strip([row(skin - 0.05, hi), row(0.874, hi)], (0, 1, 0)))
        k.add('carbonmatte', strip([row(skin - 0.05, lo), row(0.874, lo)], (0, -1, 0)))
        k.add('carbonmatte', strip([row(0.874, lo), row(0.874, hi)], (s, 0, 0)))
        pts = [(s * 0.868, 0.3, v) for v in (z[0] + 0.14, z[-1] - 0.14)]
        k.rivets(pts, [(s, 0, 0)] * 2, r=0.011, two=False)


# --- the front bumper -----------------------------------------------------------------------------------------


def nose_line(k, x, y=0.3):
    """z of the nose at `x`, smoothed."""
    d = np.linspace(-0.025, 0.025, 11)
    return np.array([float(np.mean(k.skin.front(np.abs(v + d), np.full(len(d), y)))) for v in np.atleast_1d(x)])


def splitter(k):
    """A flat carbon splitter proud of the nose, with a low fence at each end."""
    x = np.linspace(-0.845, 0.845, 87)
    nose = nose_line(k, np.clip(x, -0.8, 0.8))
    front = nose + 0.075 - 0.045 * np.clip((np.abs(x) - 0.74) / 0.12, 0, 1)
    rear = np.minimum(nose - 0.13, 1.5 - 0.6 * np.clip(np.abs(x) - 0.55, 0, 1))
    lo, hi = 0.21, 0.234

    def row(z, y):
        return np.column_stack([x, np.full(len(x), y), z])

    k.add('carbonmatte', strip([row(rear, hi), row(front, hi)], (0, 1, 0)))
    k.add('carbonmatte', strip([row(rear, lo), row(front - 0.008, lo)], (0, -1, 0)))
    k.add('carbonmatte', strip([row(front - 0.008, lo), row(front, lo + 0.008), row(front, hi)], (0, 0, 1)))
    k.add('carbonmatte', strip([row(rear, lo), row(rear, hi)], (0, 0, -1)))
    # the skirt of the bumper down onto the blade
    lip = nose_line(k, np.clip(x, -0.8, 0.8), 0.29)
    mid = np.abs(x) < 0.79
    k.add('body', strip([np.column_stack([x, np.full(len(x), 0.29), lip - 0.004])[mid], row(np.minimum(lip + 0.012, front - 0.025), hi)[mid]], (0, 0.4, 1)))
    k.rivets([(v, hi + 0.001, float(np.interp(v, x, front)) - 0.018) for v in (-0.6, -0.36, -0.12, 0.12, 0.36, 0.6)], [(0, 1, 0)] * 6, r=0.007, two=False)
    for s in (1, -1):
        end = -1 if s > 0 else 0
        outline = [(rear[end], lo), (front[end], lo), (front[end] - 0.01, lo + 0.036), (rear[end], lo + 0.046)]
        for dx, face in ((0.008, s), (-0.004, -s)):
            k.add('carbonmatte', sheet(outline, lambda q, dx=dx, s=s: np.column_stack([np.full(len(q), s * (0.845 + dx)), q[:, 1], q[:, 0]]), (face, 0, 0), 0.025))
        r = dense(outline, 0.03, True)
        edge = [np.column_stack([np.full(len(r), s * (0.845 + dx)), r[:, 1], r[:, 0]]) for dx in (0.008, -0.004)]
        mid = V([s * 0.845, r[:, 1].mean(), r[:, 0].mean()])
        k.add('carbonmatte', strip(edge, lambda c, mid=mid: (c - mid) * (0, 1, 1), True))


def side_intakes(k):
    """Where the fog lamps were: a meshed intake at each corner of the mouth."""
    zin, zout = float(k.skin.front(0.34, 0.42)) + 0.004, float(k.skin.front(0.57, 0.42)) + 0.01
    for s in (1, -1):
        corners = [(s * 0.385, 0.362), (s * 0.515, 0.368), (s * 0.545, 0.47), (s * 0.375, 0.478)]
        ring = round_poly(corners, 0.022)
        hole = round_poly(inset(corners, 0.013), 0.016)

        def on(dz):
            return lambda q, dz=dz: np.column_stack([q, np.interp(np.abs(q[:, 0]), [0.34, 0.57], [zin, zout]) + dz])

        k.add('trim', sheet(ring, on(0.0), (0, 0, 1), 0.02, [hole]))
        r, h = dense(ring, 0.012, True), dense(hole, 0.012, True)
        mid = np.array(corners).mean(0)
        k.add('trim', strip([on(0.0)(r), on(-0.08)(r)], lambda c, m=mid: np.column_stack([c[:, :2] - m, np.zeros(len(c))]), True))
        k.add('trim', strip([on(0.0)(h), on(-0.05)(h)], lambda c, m=mid: np.column_stack([m - c[:, :2], np.zeros(len(c))]), True))
        k.add('interior', sheet(hole, on(-0.05), (0, 0, 1), 0.02))
        # honeycomb: three sets of fine bars clipped to the opening
        poly = Polygon(hole)
        for a in (0, 60, 120):
            d = V([np.cos(np.radians(a)), np.sin(np.radians(a))])
            n = V([-d[1], d[0]])
            for off in np.arange(-0.11, 0.111, 0.019):
                cut = poly.intersection(LineString([mid + n * off - d * 0.2, mid + n * off + d * 0.2]))
                if cut.geom_type == 'LineString' and cut.length > 0.008:
                    k.add('gloss', tube(on(-0.012)(np.array(cut.coords)), 0.0014, ref=(0, 0, 1), sides=4))


def intercooler(k):
    """The core behind the middle of the mouth: fine fins between two tanks."""
    half, lo, hi, z = 0.235, 0.305, 0.425, 1.618
    k.add('interior', box((-half, lo, z - 0.012), (half, hi, z)))
    for y in np.arange(lo + 0.006, hi - 0.003, 0.0085):
        k.add('satin', box((-half + 0.004, y - 0.0012, z), (half - 0.004, y + 0.0012, z + 0.006)))
    for s in (1, -1):
        k.add('gloss', box((min(s * half, s * (half + 0.018)), lo - 0.006, z - 0.014), (max(s * half, s * (half + 0.018)), hi + 0.006, z + 0.01)))


def badge(k):
    """The blank black shield and its two whiskers under the lamps, with the slot below them (no maker's mark)."""
    def on(h):
        return lambda q: np.column_stack([q[:, 0], q[:, 1], k.skin.front(q[:, 0], q[:, 1]) + h])

    def plate(part, ring, h, depth):
        k.add(part, sheet(ring, on(h), (0, 0, 1), 0.01))
        r = dense(ring, 0.008, True)
        mid = np.array(ring).mean(0)
        k.add(part, strip([on(h)(r), on(h - depth)(r)], lambda c, m=mid: np.column_stack([c[:, :2] - m, np.zeros(len(c))]), True))

    shield = [(-0.043, 0.618), (0.0, 0.624), (0.043, 0.618), (0.038, 0.564), (0.0, 0.541), (-0.038, 0.564)]
    plate('gloss', round_poly(shield, 0.008), 0.016, 0.02)
    for s in (1, -1):
        wing = [(s * 0.04, 0.593), (s * 0.19, 0.59), (s * 0.245, 0.584), (s * 0.19, 0.576), (s * 0.04, 0.568)]
        plate('gloss', wing, 0.009, 0.012)
    plate('trim', round_rect(-0.17, 0.17, 0.507, 0.529, 0.01, 4), 0.002, 0.004)


def mud_flaps(k):
    """A rubber flap behind each wheel, hung on an aluminium strip."""
    for z, top, low, x0, x1 in ((AXLE_F - 0.4, 0.315, 0.1, 0.59, 0.855), (AXLE_R - 0.39, 0.38, 0.1, 0.59, 0.855)):
        for s in (1, -1):
            def place(q, dz=0.0, s=s, z=z, top=top, low=low):
                sag = ((top - q[:, 1]) / (top - low)) ** 2  # it trails back towards its foot
                return np.column_stack([q[:, 0] * s, q[:, 1], z - 0.035 * sag + dz])

            ring = round_rect(x0, x1, low, top, 0.018, 4)
            k.add('redrubber', sheet(ring, lambda q: place(q, 0.004), (0, 0, 1), 0.025))
            k.add('redrubber', sheet(ring, lambda q: place(q, -0.004), (0, 0, -1), 0.025))
            r = dense(ring, 0.02, True)
            mid = V([s * (x0 + x1) / 2, (top + low) / 2])
            k.add('redrubber', strip([place(r, 0.004), place(r, -0.004)], lambda c, m=mid: np.column_stack([c[:, :2] - m, np.zeros(len(c))]), True))
            a, b = sorted((s * (x0 + 0.01), s * (x1 - 0.01)))
            k.add('satin', box((a, top - 0.035, z - 0.012), (b, top - 0.012, z + 0.009)))
            pts = [(s * x, top - 0.0235, z + 0.009) for x in np.linspace(x0 + 0.03, x1 - 0.03, 4)]
            k.rivets(pts, [(0, 0, 1)] * 4, two=False)


def roof_vent(k):
    """The roof scoop of a gravel car: a low hood with its mouth facing forward, meshed."""
    z0, z1 = 0.02, -0.4  # mouth, tail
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


# (z, y) along the edge line of the bonnet
EDGE = V([(0.8, 0.97), (0.85, 0.937), (0.9, 0.911), (0.95, 0.895), (1.0, 0.884), (1.05, 0.874), (1.1, 0.867), (1.15, 0.861)])


def bonnet_vents(k):
    """Five louvres in each flank of the bonnet, over its edge line and following it: a dark slot under a painted lip."""
    lean, tall, gap = 0.045, 0.062, 0.02  # how far back the head is; height; clear of the edge line

    def on(s, h):
        return lambda q: np.column_stack([s * (k.skin.x(q[:, 0], q[:, 1]) + h), q[:, 1] + h * 0.6, q[:, 0]])

    for s in (1, -1):
        for z in np.linspace(0.905, 1.075, 5):
            foot = float(np.interp(z, EDGE[:, 0], EDGE[:, 1])) + gap

            def slat(a, b, foot=foot, z=z):
                return [(z + a, foot), (z + b, foot), (z + b - lean, foot + tall), (z + a - lean, foot + tall)]

            k.add('trim', sheet(slat(-0.013, 0.006), on(s, 0.002), (s, 0.7, 0), 0.01))
            lip = slat(-0.003, 0.012)
            k.add('body', sheet(lip, on(s, 0.007), (s, 0.7, 0), 0.01))
            r = dense(lip, 0.01, True)
            k.add('body', strip([on(s, 0.007)(r), on(s, 0.0)(r)], lambda c: c - c.mean(0), True))


def bonnet_pins(k):
    for s in (1, -1):
        x, z = s * 0.4, 1.36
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
    k.rivets(pts, [(0, -1, 0)] * len(pts), r=0.009, two=False)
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
    y = float(k.skin.y(0.0, -1.12))
    k.add('trim', tube([(0, y - 0.004, -1.12), (0, y + 0.022, -1.13)], 0.012, ref=(1, 0, 0), sides=10))
    k.add('trim', tube([(0, y + 0.02, -1.129), (0, y + 0.24, -1.2)], 0.0024, ref=(1, 0, 0), sides=6))


def plate_x(k, part, outline, x, thick):
    """A flat plate in a plane along the car, standing at `x`: its outline in (z, y)."""
    for dx, face in ((thick / 2, 1), (-thick / 2, -1)):
        k.add(part, sheet(outline, lambda q, dx=dx: np.column_stack([np.full(len(q), x + dx), q[:, 1], q[:, 0]]), (face, 0, 0), 0.02))
    r = dense(outline, 0.02, True)
    mid = r.mean(0)
    edge = [np.column_stack([np.full(len(r), x + dx), r[:, 1], r[:, 0]]) for dx in (thick / 2, -thick / 2)]
    k.add(part, strip(edge, lambda c, m=mid: np.column_stack([np.zeros(len(c)), c[:, 1] - m[1], c[:, 2] - m[0]]), True))


def plane(k, lead, trail, thick, half, droop=0.0):
    """A wing element across the car: an aerofoil from `lead` to `trail` (z, y), its tips `droop` lower."""
    lead, trail = V(lead, float), V(trail, float)
    chord = trail - lead
    up = V([chord[1], -chord[0]]) / np.linalg.norm(chord)
    up *= np.sign(up[1])
    u = (1 - np.cos(np.linspace(0, np.pi, 12))) / 2
    shape = thick * 2.6 * np.sqrt(u) * (1 - u) ** 1.1
    over = lead + chord * u[:, None] + up * (shape + 0.002)[:, None]
    under = lead + chord * u[:, None] - up * (shape * 0.35 + 0.002)[:, None]
    ring = np.concatenate([over, under[::-1]])
    x = np.linspace(-half, half, 41)
    fall = droop * (np.abs(x) / half) ** 4
    rows = [np.column_stack([np.full(len(ring), v), ring[:, 1] - d, ring[:, 0]]) for v, d in zip(x, fall)]
    mid = (lead + trail) / 2

    def out(c):
        return np.column_stack([np.zeros(len(c)), c[:, 1] - mid[1] + droop * (np.abs(c[:, 0]) / half) ** 4, (c[:, 2] - mid[0]) * 0.2])

    k.add('carbonmatte', strip(rows, out, True))
    for row, s in ((rows[0], -1), (rows[-1], 1)):
        c = row.mean(0)
        k.add('carbonmatte', np.array([[c, row[i], row[(i + 1) % len(row)]] for i in range(len(row))]))


def rear_wing(k):
    """The two-deck wing of a top gravel car: a slim blade close under the roof spoiler, its tips curving down into
    small fins on the pillars, and the main plane behind the roof edge between two end plates. The rear window stays
    clear below both."""
    plane(k, (-1.4, 1.432), (-1.645, 1.45), 0.03, 0.572, 0.05)
    plane(k, (-1.53, 1.515), (-1.78, 1.565), 0.034, 0.625, 0.012)
    for s in (1, -1):
        plate_x(k, 'carbonmatte', [(-1.5, 1.49), (-1.56, 1.575), (-1.8, 1.595), (-1.8, 1.51), (-1.72, 1.455), (-1.57, 1.455)], s * 0.63, 0.014)
        plate_x(k, 'carbonmatte', [(-1.34, 1.4), (-1.5, 1.412), (-1.655, 1.408), (-1.665, 1.37), (-1.57, 1.31), (-1.46, 1.3)], s * 0.574, 0.016)
        plate_x(k, 'carbonmatte', [(-1.5, 1.44), (-1.6, 1.445), (-1.68, 1.538), (-1.6, 1.528)], s * 0.3, 0.01)
        k.rivets([(s * 0.638, 1.53, -1.6), (s * 0.638, 1.53, -1.73)], [(s, 0, 0)] * 2, r=0.007, two=False)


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
            rows[i].append((v, float(k.skin.y(v, at)) + 0.0048, at + 0.0012))
    k.add('body', strip([V(r) for r in rows], (0, 0.7, 0.7)))


# --- cabin ----------------------------------------------------------------------------------------------------

FLOOR = 0.3
SEAT_X = 0.35


def tubes(k, *runs, r=0.019):
    for pts in runs:
        k.add('flagred', tube(rounded(pts, 0.05, 5) if len(pts) > 2 else V(pts), r, ref=(0.31, 0.17, 0.93), sides=10))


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


def door_seals(k):
    """Dark strips behind the door gaps: the cage's red tubes stand right behind them."""
    for (z0, z1), y0, y1 in (((-0.86, -0.66), 0.45, 1.078), ((0.46, 0.72), 0.72, 1.03)):
        for s in (1, -1):
            rows = [[(s * (float(k.skin.x(z, y)) - 0.014), y, z) for z in np.linspace(z0, z1, 7)] for y in np.linspace(y0, y1, 16)]
            k.add('interior', strip(rows, (s, 0, 0)))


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
    for f in (lamp_pod, fender_outlets, sills, splitter, side_intakes, intercooler, badge, rear_wing, mud_flaps, roof_vent, bonnet_vents, bonnet_pins, sump_guard, tow_straps, aerials, reverse_lamp, sun_strip, cage, door_seals, harnesses, cabin):
        f(k)
    return k.out

