"""
Plain triangle solids for the hard parts of the car (plates, tubes, lamps): each returns a closed triangle soup
[n, 3, 3] in x, y, z, wound outwards. Used by parts.py.
"""

import mapbox_earcut as earcut
import numpy as np


def outward(tris):
    """Closed soup wound outwards (positive volume)."""
    tris = np.asarray(tris, np.float32)
    vol = np.einsum('ij,ij->i', tris[:, 0], np.cross(tris[:, 1], tris[:, 2])).sum()
    return tris if vol > 0 else tris[:, ::-1]


AXES = {
    # which model axes a prism's (u, v, w) are: the outline is drawn in (u, v) and pushed along w
    'x': (2, 1, 0),  # outline in (z, y), across the car
    'y': (0, 2, 1),  # outline in (x, z), up
    'z': (0, 1, 2),  # outline in (x, y), along the car
}


def _ring(points, ccw):
    p = np.asarray(points, np.float32)
    x, y = p[:, 0].astype(np.float64), p[:, 1].astype(np.float64)
    area = (x * np.roll(y, -1) - np.roll(x, -1) * y).sum()
    return p if (area > 0) == ccw else p[::-1]


def prism(outline, w0, w1, axis='x', holes=()):
    """A flat outline [(u, v), ...] (may be concave, drawn either way round) pushed from w0 to w1 along `axis`;
    `holes`: outlines of openings cut through it."""
    rings = [_ring(outline, True)] + [_ring(h, False) for h in holes]
    p = np.concatenate(rings)
    ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
    cap = earcut.triangulate_float32(p, ends).reshape(-1, 3)
    lo = np.column_stack([p, np.full(len(p), w0, np.float32)])
    hi = np.column_stack([p, np.full(len(p), w1, np.float32)])
    i = np.arange(len(p))
    j = i + 1
    j[ends - 1] = np.concatenate([[0], ends[:-1]])  # each ring closes on its own first point
    tris = np.concatenate(
        [
            lo[cap][:, ::-1],
            hi[cap],
            np.stack([lo[i], lo[j], hi[j]], 1),
            np.stack([lo[i], hi[j], hi[i]], 1),
        ]
    )
    out = np.zeros_like(tris)
    for k, a in enumerate(AXES[axis]):
        out[:, :, a] = tris[:, :, k]
    return outward(out)


def mirror(tris):
    """The same solid on the other side of the car."""
    m = tris.copy()
    m[:, :, 0] *= -1
    return m[:, ::-1]


def both(tris):
    return np.concatenate([tris, mirror(tris)])


def rounded(points, radius, steps=8):
    """A polyline with its inner corners rounded (arc of `radius`); points [(a, b, c), ...]."""
    p = [np.asarray(q, np.float64) for q in points]
    out = [p[0]]
    for a, b, c in zip(p[:-2], p[1:-1], p[2:]):
        u, v = a - b, c - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        u, v = u / lu, v / lv
        half = np.arccos(np.clip(u @ v, -1, 1)) / 2
        t = min(radius / np.tan(half), lu * 0.49, lv * 0.49)
        p0, p1 = b + u * t, b + v * t
        for s in np.linspace(0, 1, steps + 1):
            # quadratic Bezier through the corner: close to an arc for these angles
            out.append((1 - s) ** 2 * p0 + 2 * s * (1 - s) * b + s**2 * p1)
    out.append(p[-1])
    return np.array(out)


def tube(path, ru, rv=None, ref=(0, 0, 1), sides=14, taper=None):
    """
    A tube along a polyline with an oval section: radius ru across `ref` x tangent, rv along the other section axis.
    `taper`: radius factor per path point. Closed with flat caps.
    """
    path = np.asarray(path, np.float64)
    rv = ru if rv is None else rv
    ref = np.asarray(ref, np.float64)
    n = len(path)
    tan = np.gradient(path, axis=0)
    tan /= np.linalg.norm(tan, axis=1, keepdims=True)
    a1 = np.cross(tan, ref)
    a1 /= np.linalg.norm(a1, axis=1, keepdims=True)
    a2 = np.cross(tan, a1)
    ang = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    f = np.ones(n) if taper is None else np.asarray(taper, np.float64)
    ring = (
        path[:, None, :]
        + (f[:, None] * ru * np.cos(ang))[:, :, None] * a1[:, None, :]
        + (f[:, None] * rv * np.sin(ang))[:, :, None] * a2[:, None, :]
    )
    tris = []
    i = np.arange(sides)
    j = (i + 1) % sides
    for k in range(n - 1):
        a, b = ring[k], ring[k + 1]
        tris.append(np.stack([a[i], a[j], b[j]], 1))
        tris.append(np.stack([a[i], b[j], b[i]], 1))
    c0, c1 = np.broadcast_to(path[0], (sides, 3)), np.broadcast_to(path[-1], (sides, 3))
    tris.append(np.stack([c0, ring[0][j], ring[0][i]], 1))
    tris.append(np.stack([c1, ring[-1][i], ring[-1][j]], 1))
    return outward(np.concatenate(tris))


def ellipsoid(centre, radii, rings=10, sides=16, square=1.0):
    """`square` < 1 squares it off toward a rounded box."""
    th = np.linspace(0, np.pi, rings + 1)
    ph = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    p = np.stack(
        [
            np.outer(np.sin(th), np.cos(ph)),
            np.outer(np.cos(th), np.ones(sides)),
            np.outer(np.sin(th), np.sin(ph)),
        ],
        -1,
    )
    p = np.sign(p) * np.abs(p) ** square * np.asarray(radii) + np.asarray(centre)
    i = np.arange(sides)
    j = (i + 1) % sides
    tris = []
    for k in range(rings):
        a, b = p[k], p[k + 1]
        if k > 0:
            tris.append(np.stack([a[i], a[j], b[j]], 1))
        if k < rings - 1:
            tris.append(np.stack([a[i], b[j], b[i]], 1))
    return outward(np.concatenate(tris))


def frame(axis, up=(0, 1, 0)):
    """Two unit vectors square to `axis` (and the unit axis)."""
    w = np.asarray(axis, np.float64)
    w /= np.linalg.norm(w)
    u = np.cross(up if abs(w @ np.asarray(up, float)) < 0.999 else (0, 0, 1), w)
    u /= np.linalg.norm(u)
    return u, np.cross(w, u), w


def lathe(centre, axis, profile, sides=24):
    """A turned solid: profile [(along the axis, radius), ...] from one end to the other, closed at both ends."""
    u, v, w = frame(axis)
    c = np.asarray(centre, np.float64)
    ang = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    rings = [
        c + w * a + r * (np.outer(np.cos(ang), u) + np.outer(np.sin(ang), v)) for a, r in profile
    ]
    i = np.arange(sides)
    j = (i + 1) % sides
    tris = []
    for a, b in zip(rings[:-1], rings[1:]):
        tris.append(np.stack([a[i], a[j], b[j]], 1))
        tris.append(np.stack([a[i], b[j], b[i]], 1))
    m0 = np.broadcast_to(c + w * profile[0][0], (sides, 3))
    m1 = np.broadcast_to(c + w * profile[-1][0], (sides, 3))
    tris.append(np.stack([m0, rings[0][j], rings[0][i]], 1))
    tris.append(np.stack([m1, rings[-1][i], rings[-1][j]], 1))
    return outward(np.concatenate(tris))


def torus(centre, axis, big, small, sides=28, section=10):
    """A ring (steering wheel rim) round `axis`."""
    u, v, w = frame(axis)
    c = np.asarray(centre, np.float64)
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    b = np.linspace(0, 2 * np.pi, section, endpoint=False)
    radial = np.outer(np.cos(a), u) + np.outer(np.sin(a), v)
    p = (
        c
        + big * radial[:, None, :]
        + small * (np.cos(b)[None, :, None] * radial[:, None, :] + np.sin(b)[None, :, None] * w)
    )
    i = np.arange(section)
    j = (i + 1) % section
    tris = []
    for k in range(sides):
        r0, r1 = p[k], p[(k + 1) % sides]
        tris.append(np.stack([r0[i], r0[j], r1[j]], 1))
        tris.append(np.stack([r0[i], r1[j], r1[i]], 1))
    return outward(np.concatenate(tris))


def box(lo, hi):
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    return prism([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, z1, 'z')


def sheet(top, offset):
    """A thin sheet over a grid of points top[i, j] (top face and underside, open edge); the underside is top + offset."""
    top = np.asarray(top, np.float32)
    bot = top + np.asarray(offset, np.float32)

    def quads(g, flip):
        a, b, c, d = g[:-1, :-1], g[1:, :-1], g[1:, 1:], g[:-1, 1:]
        q = np.concatenate([np.stack([a, b, c], 2), np.stack([a, c, d], 2)]).reshape(-1, 3, 3)
        return q[:, ::-1] if flip else q

    return outward(np.concatenate([quads(top, False), quads(bot, True)]))


def panel(top, offset):
    """A closed thin panel over a grid of points top[i, j]: top face, underside (top + offset) and the edge between."""
    top = np.asarray(top, np.float32)
    bot = top + np.asarray(offset, np.float32)

    def quads(g, flip):
        a, b, c, d = g[:-1, :-1], g[1:, :-1], g[1:, 1:], g[:-1, 1:]
        q = np.concatenate([np.stack([a, b, c], 2), np.stack([a, c, d], 2)]).reshape(-1, 3, 3)
        return q[:, ::-1] if flip else q

    def loop(g):
        return np.concatenate([g[:-1, 0], g[-1, :-1], g[:0:-1, -1], g[0, :0:-1]])

    p, q = loop(top), loop(bot)
    pn, qn = np.roll(p, -1, 0), np.roll(q, -1, 0)
    edge = np.concatenate([np.stack([pn, p, q], 1), np.stack([pn, q, qn], 1)])
    return outward(np.concatenate([quads(top, False), quads(bot, True), edge]))
