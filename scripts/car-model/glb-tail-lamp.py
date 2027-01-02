"""Tail lamp built in its real layers, between the model's own cover and the model's own lamp dish.

    python scripts/car-model/glb-tail-lamp.py <car>/model.source.json <source.glb>

Run after glb-src-parts.py (and bake-lamp-ao.py), before park-lods.mjs. For source models whose lamp is an empty dish with its
colours painted on, under a clear cover: painted red it reads as a sticker, however it glows. The cover and the dish keep the
model's shape; the parts of the real lamp go in the 10 to 50 mm between them. Writes three parts (cars/shared/part-materials.ts),
both lamps in each:

- `tailbowl`: everything inside: the dish as the dark tray, a silver frame with a rounded rim round every opening, chambers
  with faceted reflector bowls and their bulbs.
  COLOR_0 = colour and shade (the game has no ambient occlusion on cars), TEXCOORD_1 = (how much of the red bulbs it
  shows, of the reversing bulb).
- `brakebowl`: the same for the part of a chamber that lights with the brake alone (its `stop` bulbs).
- `tailred`: the cover over the red part, a filter that lets only red through.
- `tailgloss`: the whole cover, its reflections only.

Config (x > 0 lamp, mirrored; outlines are convex, in metres (right, up) from `origin`, looking at the lamp; depths are metres
behind the cover):

    "tailLamp": {
      "bowl": {"node": "<primitive>", "z": [-3, 0]},
      "cover": {"node": "<primitive>", "poly": [[x, y], ...]},   # model space, triangles centred in this outline from behind
      "view": [0.55, 0.45, -0.75],         # from the lamp to the viewer
      "origin": [x, y, z],
      "frame": [[u, v], ...],              # the silver frame; the tray shows round it
      "bars": {"chamber": 2, "v": [v0, v1], "count": 6, "width": 0.003},   # level ribs in the cover, over that chamber
      "chambers": [{
        "outline": [[u, v], ...],
        "clear": true,                     # a clear window in the red cover
        "side": [[u, v], ...],             # with it: a second opening of the frame into the same chamber, under the red
        "tint": [r, g, b],                 # shade of its reflector (a smoked one is darker)
        "depth": 0.034, "facet": 0.008,    # of its bowls at the bulb; size of the reflector's facets
        "bulbs": [{"at": [u, v], "color": [r, g, b], "tail": 1}]   # share of the `tail`, `stop` or `reverse` light it gives
      }]
    }
"""
import importlib.util
import json
import os
import struct
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, file))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


g2s = load('g2s', 'glb-to-parts-stl.py')
FRAME = 0.006  # metres behind the cover
BACK = np.array([0, 0, -1.0])  # the way the lamps shine
DEEPEST = 0.06  # metres: the longest way from the frame to a reflector
RIM = 0.005  # width of the rounded rim round an opening
SKIRT = 0.012  # from an opening outside the frame down to the tray
BULB = 0.0075  # radius


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


def source(path, node, scale, offset):
    """One source primitive in model space: corner positions and corner normals, (n, 3, 3) each."""
    g, bins = g2s.load_glb(path)
    found = []

    def walk(i, m):
        n = g['nodes'][i]
        m = m @ g2s.node_matrix(n)
        if 'mesh' in n and n.get('name') == node:
            for p in g['meshes'][n['mesh']]['primitives']:
                a = p['attributes']
                pos = (m[:3, :3] @ g2s.accessor(g, bins, a['POSITION']).T).T + m[:3, 3]
                nrm = unit(g2s.accessor(g, bins, a['NORMAL']) @ np.linalg.inv(m[:3, :3]))
                idx = g2s.accessor(g, bins, p['indices']).astype(int).reshape(-1, 3)
                found.append((pos[idx] * scale + offset, nrm[idx]))
        for c in n.get('children', []):
            walk(c, m)

    for r in g['scenes'][g.get('scene', 0)]['nodes']:
        walk(r, np.eye(4))
    if len(found) != 1:
        raise SystemExit(f'{len(found)} primitives named {node}')
    return found[0]


def split(tris, dist):
    """Cut corner arrays (n, 3, k) by the plane where `dist` (n, 3) is 0: (the part below, the part above)."""
    below, above = [], []
    for t, d in zip(tris, np.where(np.abs(dist) < 1e-7, 0, dist)):
        if (d <= 0).all():
            below.append(t)
            continue
        if (d >= 0).all():
            above.append(t)
            continue
        for side, out in ((-1, below), (1, above)):
            ring = []
            for i in range(3):
                j = (i + 1) % 3
                if d[i] * side >= 0:
                    ring.append(t[i])
                if d[i] * d[j] < 0:
                    ring.append(t[i] + (t[j] - t[i]) * (d[i] / (d[i] - d[j])))
            for k in range(1, len(ring) - 1):
                out.append(np.array([ring[0], ring[k], ring[k + 1]]))
    shape = (0, 3, tris.shape[2])
    return (np.array(below) if below else np.zeros(shape)), (np.array(above) if above else np.zeros(shape))


def cut(tris, poly, origin, right, up):
    """Cut by a convex outline seen from behind: (what lies outside it, what lies in it)."""
    poly = np.array(poly, float)
    if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, np.roll(poly, -1, 0))) < 0:
        poly = poly[::-1]
    kept = [tris[:0]]
    for a, b in zip(poly, np.roll(poly, -1, 0)):  # off the outline one side at a time, what is left lies in it
        rel = tris[:, :, :3] - np.array(origin, float)
        u, v = rel @ right, rel @ up
        outside, tris = split(tris, ((b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0])) / np.hypot(*(b - a)))
        kept.append(outside)
    return np.concatenate(kept), tris


def refine(tris, edge):
    """Split the longest edge of every triangle until none is over `edge` (an edge is halved from both sides alike: no cracks)."""
    while True:
        e = np.linalg.norm(tris[:, [1, 2, 0], :3] - tris[:, :, :3], axis=2)
        long = e.max(1) > edge
        if not long.any():
            return tris
        k = np.round(e[long], 7).argmax(1)
        t = tris[long]
        n = np.arange(len(t))
        a, b, c = t[n, k], t[n, (k + 1) % 3], t[n, (k + 2) % 3]
        m = (a + b) / 2
        tris = np.concatenate([tris[~long], np.stack([a, m, c], 1), np.stack([m, b, c], 1)])


def edges_of(tris, folds=True):
    """Border edges (and folds over 50 degrees) of a triangle set: segments (n, 2, 3)."""
    face = unit(np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]))
    seen = {}
    for i, t in enumerate(tris):
        for a, b in ((0, 1), (1, 2), (2, 0)):
            key = tuple(sorted((tuple(np.round(t[a] / 2e-4).astype(int)), tuple(np.round(t[b] / 2e-4).astype(int)))))
            seen.setdefault(key, []).append((i, t[a], t[b]))
    out = [(l[0][1], l[0][2]) for l in seen.values() if len(l) == 1 or folds and face[l[0][0]] @ face[l[1][0]] < 0.64]
    return np.array(out)


def distance(points, segs):
    best = np.full(len(points), 9.0)
    for a, b in segs:
        d = b - a
        t = np.clip((points - a) @ d / (d @ d + 1e-12), 0, 1)
        best = np.minimum(best, np.linalg.norm(points - a - t[:, None] * d, axis=1))
    return best


class Lamp:
    """The lamp seen from outside: how deep the cover and the dish lie at (u, v), and points a depth behind the cover."""

    def __init__(self, cfg, cover, dish):
        out = unit(np.array(cfg['view'], float))
        self.right = unit(np.cross([0, 1.0, 0], out))
        self.up = np.cross(out, self.right)
        self.view = -out
        self.origin = np.array(cfg['origin'], float)
        self.axes = np.stack([self.right, self.up, self.view], 1)
        self.cover, self.dish = self.local(cover[:, :, :3]), self.local(dish[:, :, :3])

    def local(self, p):
        return (p - self.origin) @ self.axes

    @staticmethod
    def depth(tris, uv):
        """Depth of the nearest triangle under each point; off the edge that of the nearest corner."""
        a, b, c = tris[:, 0], tris[:, 1], tris[:, 2]
        d = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
        ok = np.abs(d) > 1e-10
        a, b, c, d = a[ok], b[ok], c[ok], d[ok]
        u, v = uv[:, :1], uv[:, 1:2]
        w0 = ((b[:, 1] - c[:, 1]) * (u - c[:, 0]) + (c[:, 0] - b[:, 0]) * (v - c[:, 1])) / d
        w1 = ((c[:, 1] - a[:, 1]) * (u - c[:, 0]) + (a[:, 0] - c[:, 0]) * (v - c[:, 1])) / d
        z = w0 * a[:, 2] + w1 * b[:, 2] + (1 - w0 - w1) * c[:, 2]
        z = np.where((w0 > -1e-5) & (w1 > -1e-5) & (w0 + w1 < 1 + 1e-5), z, np.inf).min(1)
        flat = tris.reshape(-1, 3)
        near = np.linalg.norm(uv[:, None] - flat[None, :, :2], axis=2).argmin(1)
        return np.where(np.isinf(z), flat[near, 2], z)

    def room(self, uv):
        return np.maximum(self.depth(self.dish, uv) - self.depth(self.cover, uv), 0.002)

    def at(self, uv, deep):
        """Model space points `deep` behind the cover."""
        w = self.depth(self.cover, uv) + deep
        return self.origin + np.column_stack([uv, w]) @ self.axes.T

    def into(self, uv, deep):
        """The same, but past the frame straight forward into the car: the chambers face back, not the way the cover leans."""
        p = self.at(uv, np.minimum(deep, FRAME))
        return p - BACK * np.maximum(deep - FRAME, 0)[:, None]

    def frame(self, uv, deep=FRAME):
        """The frame's depth: it closes up to the cover where the dish does."""
        return np.minimum(deep, 0.45 * self.room(uv))


def anticlockwise(poly):
    poly = np.array(poly, float)
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, np.roll(poly, -1, 0)))
    return poly if area > 0 else poly[::-1]


def hull(points):
    """Convex outline round `points`, anticlockwise."""
    turn = lambda a, b, c: (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    pts, out = sorted(map(tuple, points)), []
    for run in (pts, pts[::-1]):
        half = []
        for p in run:
            while len(half) > 1 and turn(half[-2], half[-1], p) <= 0:
                half.pop()
            half.append(p)
        out += half[:-1]
    return np.array(out, float)


def rounded(poly, r):
    """A convex outline with its corners rounded over `r`, anticlockwise."""
    poly = anticlockwise(poly)
    out = []
    for a, b, c in zip(np.roll(poly, 1, 0), poly, np.roll(poly, -1, 0)):
        if unit(b - a) @ unit(c - b) > 0.94:
            out.append(b)
            continue
        p = b + unit(a - b) * min(r, np.linalg.norm(a - b) * 0.4)
        q = b + unit(c - b) * min(r, np.linalg.norm(c - b) * 0.4)
        for t in (0, 0.5, 1):
            out.append((1 - t) ** 2 * p + 2 * t * (1 - t) * b + t * t * q)
    return np.array(out)


def grown(poly, by):
    """An anticlockwise convex outline moved outwards, corner for corner."""
    e0 = unit(poly - np.roll(poly, 1, 0))
    e1 = unit(np.roll(poly, -1, 0) - poly)
    n0, n1 = np.stack([e0[:, 1], -e0[:, 0]], 1), np.stack([e1[:, 1], -e1[:, 0]], 1)
    m = unit(n0 + n1)
    return poly + m * (by / np.maximum((m * n1).sum(1), 0.5))[:, None]


def rows(p, n, color, stop=0.0, white=0.0):
    """Corner rows: xyz, normal, uv (unused), colour, share of the red and of the reversing bulbs."""
    k = len(p)
    wide = lambda x: np.broadcast_to(np.asarray(x, float).reshape(-1, 1), (k, 1))
    color = np.broadcast_to(np.asarray(color, float), (k, 3))
    return np.hstack([p, n, np.zeros((k, 2)), color, wide(stop), wide(white)])


def moulding(lamp, poly, profile, place, flutes=False):
    """Sweep `profile` = [(metres outside the outline, depth(uv), colour), ...] round `poly`, at `place(uv, depth)`; smooth along and across.

    `flutes` = the ribbed walls of a chamber."""
    step = 0.005 if flutes else 0.012
    # Points along the outline, the same share of every side on each row of the profile.
    nxt = np.roll(poly, -1, 0)
    steps = [max(1, int(np.ceil(np.linalg.norm(b - a) / step))) for a, b in zip(poly, nxt)]
    lines, colors = [], []
    for by, deep, color in profile:
        ring = grown(poly, by)
        far = np.roll(ring, -1, 0)
        uv = np.concatenate([a + (b - a) * (np.arange(k) / k)[:, None] for a, b, k in zip(ring, far, steps)])
        lines.append(place(uv, deep(uv)))
        colors.append(np.asarray(color, float))
    grid = np.array(lines)
    along = np.roll(grid, -1, 1) - np.roll(grid, 1, 1)
    across = np.gradient(grid, axis=0)
    n = unit(np.cross(along, across))
    if (n @ -lamp.view).mean() < 0:
        n = -n
    # Deep walls are dim: turned to the viewer they mirror no bright sky at a flat angle.
    for i, (by, _, _) in enumerate(profile):
        if by < 0 or flutes:
            n[i] = unit(n[i] + 1.5 * BACK)
            if flutes:
                side = np.where(np.arange(len(n[i])) % 2, 1, -1)[:, None]
                n[i] = unit(n[i] + 0.5 * side * unit(along[i]))
                colors[i] = colors[i] * (1 + 0.4 * side)
    out = []
    for i in range(len(grid) - 1):
        a = rows(grid[i], n[i], colors[i])
        b = rows(grid[i + 1], n[i + 1], colors[i + 1])
        a1, b1 = np.roll(a, -1, 0), np.roll(b, -1, 0)
        out += [np.stack([a, a1, b1], 1), np.stack([a, b1, b], 1)]
    return np.concatenate(out)


def gasket(lamp, cover, width=0.005):
    """A black strip along the edge of the cover, from the edge inwards and back."""
    segs = edges_of(cover[:, :, :3], folds=False)
    q = lamp.local(segs)[:, :, :2]
    mid = lamp.local(cover[:, :, :3])[:, :, :2].mean(1)
    side = q[:, 1] - q[:, 0]
    n = unit(np.stack([-side[:, 1], side[:, 0]], 1))
    owner = np.linalg.norm(q.mean(1)[:, None] - mid, axis=2).argmin(1)
    n *= np.sign(((mid[owner] - q.mean(1)) * n).sum(1))[:, None]
    lean = {}
    key = lambda x: tuple(np.round(x / 2e-4).astype(int))
    for (a, b), m in zip(q, n):
        for x in (a, b):
            lean[key(x)] = lean.get(key(x), 0) + m
    out = []
    for a, b in q:
        inner = [x + unit(lean[key(x)]) * width for x in (a, b)]
        uv = np.array([a, b, inner[1], inner[0]])
        p = lamp.at(uv, np.array([0.0006, 0.0006, 0.0025, 0.0025]))
        c = rows(p, np.broadcast_to(-lamp.view, (4, 3)), [0.03] * 3)
        out += [c[[0, 1, 2]], c[[0, 2, 3]]]
    return np.array(out)


def falloff(off, reach=0.024):
    """Share of a bulb's light a reflector shows `off` (uv) from it."""
    return np.minimum(1, 1.15 / (1 + (np.linalg.norm(off, axis=1) / reach) ** 2))


def bars(lamp, spec, chamber):
    """The level ribs moulded in the back of the cover: half-round bars, light on top and dark underneath."""
    v0, v1 = spec['v']
    out = []
    for v in np.linspace(v0, v1, spec['count']):
        poly = grown(chamber['poly'], 0.002)
        ends = [a + (b - a) * (v - a[1]) / (b[1] - a[1]) for a, b in zip(poly, np.roll(poly, -1, 0)) if (a[1] < v) != (b[1] < v)]
        u = np.linspace(min(ends, key=lambda e: e[0])[0], max(ends, key=lambda e: e[0])[0], 24)
        line = np.stack([u, np.full(len(u), v)], 1)
        grid, colors = [], (0.8, 0.85, 0.75, 0.5, 0.3)
        for t in np.linspace(-1, 1, 5):
            grid.append(lamp.at(line - [0, t * spec['width'] / 2], np.full(len(line), 0.0035 - 0.0012 * (1 - t * t))))
        mid = (line[:-1] + line[1:]) / 2
        red, _, brake = light(chamber, mid)
        grid = np.array(grid)
        n = unit(np.cross(np.gradient(grid, axis=1), np.gradient(grid, axis=0)))
        n = n if (n @ -lamp.view).mean() > 0 else -n
        for i in range(4):
            a, b = (rows(grid[k], n[k], [colors[k]] * 3, 0) for k in (i, i + 1))
            for t in (np.stack([a[:-1], a[1:], b[1:]], 1), np.stack([a[:-1], b[1:], b[:-1]], 1)):
                t[:, :, 11] = 0.12 * red[:, None]
                out.append((t[~brake], t[brake]))
    return [np.concatenate(o) for o in zip(*out)]


def bowls(chamber, lamp, uv):
    """Depth of the chamber's reflector: a bowl round every bulb, open to the back, the deepest counts."""
    deep, r = chamber['depth'], chamber.get('reach', 0.045)
    p = lamp.at(uv, np.full(len(uv), FRAME))
    best = np.full(len(uv), 0.004)
    for b in chamber['bulbs']:
        o = lamp.at(np.array([b['at']], float), np.array([FRAME]))[0]
        off = np.linalg.norm(p[:, :2] - o[:2], axis=1) / r
        best = np.maximum(best, o[2] + deep * (1 - 0.62 * off**2) - p[:, 2])
    return FRAME + np.minimum(best, DEEPEST)


def light(chamber, uv):
    """At each point the share of the red and of the reversing light, and whether it is the brake's: that of the nearest bulb's kind."""
    off = np.array([np.linalg.norm(uv - b['at'], axis=1) for b in chamber['bulbs']])
    brake = np.array(['stop' in b for b in chamber['bulbs']])[off.argmin(0)]
    red, white = np.zeros(len(uv)), np.zeros(len(uv))
    for b in chamber['bulbs']:
        share = falloff(uv - b['at'], 0.036 if 'reverse' not in b else 0.024)
        red = np.maximum(red, share * np.where(brake, b.get('stop', 0), b.get('tail', 0)))
        white = np.maximum(white, share * b.get('reverse', 0))
    return red, white, brake


def reflector(chamber, lamp, poly):
    """The faceted floor of a chamber: flat squares on its bowls, each with its own glint."""
    size = chamber['facet']
    lo, hi = poly.min(0) - size, poly.max(0) + size
    us, vs = np.arange(lo[0], hi[0], size), np.arange(lo[1], hi[1], size)
    rng = np.random.default_rng(4)
    u, v = [x.ravel() for x in np.meshgrid(us, vs)]
    corner = np.stack([np.stack([u + a * size, v + b * size], 1) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))], 1)
    flat = corner.reshape(-1, 2)
    p = lamp.into(flat, bowls(chamber, lamp, flat)).reshape(-1, 4, 3)
    n = unit(np.cross(p[:, 2] - p[:, 0], p[:, 3] - p[:, 1]))
    n = np.where((n @ BACK)[:, None] < 0, -n, n)
    n = unit(n + rng.uniform(-0.05, 0.05, n.shape))
    glint, spark = rng.uniform(0.72, 1, len(n)), rng.uniform(0.7, 1, len(n))
    red, white, brake = light(chamber, corner.mean(1))
    # A facet bulges: its corners lean apart.
    centre = p.mean(1)
    color = np.array(chamber['tint'])[None] * glint[:, None]
    c = [np.hstack([rows(p[:, i], unit(n + 0.3 * unit(p[:, i] - centre)), color, red * spark * (1, 1, 0.4, 0.4)[i], white * spark), corner[:, i]]) for i in range(4)]
    out = [np.stack([c[0], c[1], c[2]], 1), np.stack([c[0], c[2], c[3]], 1)]
    return [cut(np.concatenate([t[brake == b] for t in out]), poly, lamp)[1][:, :, :13] for b in (False, True)]


def cut(tris, poly, lamp):
    """Cut by an anticlockwise convex outline: (what lies outside it, what lies in it). Rows may bring their own (u, v) in two last columns."""
    kept = [tris[:0]]
    for a, b in zip(poly, np.roll(poly, -1, 0)):  # off the outline one side at a time, what is left lies in it
        if not len(tris):
            break
        q = tris[:, :, 13:] if tris.shape[2] > 13 else lamp.local(tris[:, :, :3])
        dist = ((b[0] - a[0]) * (q[:, :, 1] - a[1]) - (b[1] - a[1]) * (q[:, :, 0] - a[0])) / np.hypot(*(b - a))
        outside, tris = split(tris, dist)
        kept.append(outside)
    return np.concatenate(kept), tris


def dome(at, axis, r):
    """A bulb: a round-ended glass 2.4 radii long, on `at` along `axis`."""
    side = unit(np.cross(axis, [0, 1.0, 0]))
    other = np.cross(axis, side)
    rings = [(1, 0, 0), (1, 1.4, 0), (0.92, 1.8, 0.35), (0.7, 2.13, 0.7), (0.38, 2.33, 0.92), (0, 2.4, 1)]
    turn = np.arange(13) * 2 * np.pi / 12
    grid = []
    for w, l, tip in rings:
        round_ = np.cos(turn)[:, None] * side + np.sin(turn)[:, None] * other
        grid.append(np.hstack([at + r * (w * round_ + l * axis), unit(round_ * max(1 - tip, 0.05) + axis * tip)]))
    out = []
    for a, b in zip(grid, grid[1:]):
        for i in range(12):
            out += [[a[i], a[i + 1], b[i + 1]], [a[i], b[i + 1], b[i]]]
    out = np.array(out)
    face = np.cross(out[:, 1, :3] - out[:, 0, :3], out[:, 2, :3] - out[:, 0, :3])
    out = out[np.linalg.norm(face, axis=1) > 1e-10]
    face = np.cross(out[:, 1, :3] - out[:, 0, :3], out[:, 2, :3] - out[:, 0, :3])
    turned = (face * out[:, :, 3:].mean(1)).sum(1) < 0
    out[turned] = out[turned][:, [0, 2, 1]]
    return out


def inside(x, y, poly):
    hit = False
    for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) / (y1 - y0) * (x1 - x0):
            hit = not hit
    return hit


def append(path, parts, fit=None):
    """Append {name: (tris, attributes per corner)} to the GLB, mirrored to the other side too; `fit` may move the mirrored
    corner rows (in place) where the body's two sides differ."""
    d = open(path, 'rb').read()
    size = struct.unpack_from('<I', d, 12)[0]
    j = json.loads(d[20:20 + size])
    data = bytearray(d[28 + size:28 + size + struct.unpack_from('<I', d, 20 + size)[0]])
    mesh = j['meshes'][j['nodes'][0]['mesh']]
    if any(j['materials'][p['material']]['name'] in parts for p in mesh['primitives']):
        raise SystemExit(f'{path} already has a tail lamp - re-run stl-to-glb.mjs first')

    def accessor(values, kind, component, target):
        while len(data) % 4:
            data.append(0)
        j['bufferViews'].append(
            {'buffer': 0, 'byteOffset': len(data), 'byteLength': values.nbytes, 'target': target}
        )
        data.extend(values.tobytes())
        a = {'bufferView': len(j['bufferViews']) - 1, 'componentType': component, 'count': len(values), 'type': kind}
        if kind == 'VEC3':
            a['min'], a['max'] = values.min(0).tolist(), values.max(0).tolist()
        j['accessors'].append(a)
        return len(j['accessors']) - 1

    for name, corners in parts.items():
        # x, y, z, nx, ny, nz [, u, v, red, green, blue, bulb, reverse]
        flat = corners.reshape(-1, corners.shape[2])
        other = corners[:, ::-1].reshape(-1, corners.shape[2]).copy()
        other[:, [0, 3]] *= -1
        if fit:
            fit(other)
        flat = np.vstack([flat, other])
        flat[:, 8:11] = np.round(flat[:, 8:11], 2)
        flat[:, 11:] = np.round(flat[:, 11:], 3)  # finer: coarse steps show as rings in a dim glow
        rows, idx = np.unique(np.round(flat, 5), axis=0, return_inverse=True)
        rows = rows.astype(np.float32)
        nrm = unit(rows[:, 3:6]).astype(np.float32)
        attributes = {
            'POSITION': accessor(rows[:, :3], 'VEC3', 5126, 34962),
            'NORMAL': accessor(nrm, 'VEC3', 5126, 34962),
        }
        uv = rows[:, 6:8] if rows.shape[1] > 6 else np.zeros((len(rows), 2), np.float32)
        attributes['TEXCOORD_0'] = accessor(np.ascontiguousarray(uv), 'VEC2', 5126, 34962)
        if rows.shape[1] > 6:
            attributes['TEXCOORD_1'] = accessor(np.ascontiguousarray(rows[:, 11:13]), 'VEC2', 5126, 34962)
            attributes['COLOR_0'] = accessor(np.ascontiguousarray(rows[:, 8:11]), 'VEC3', 5126, 34962)
        j['materials'].append({'name': name, 'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1]}})
        mesh['primitives'].append({
            'attributes': attributes,
            'indices': accessor(idx.ravel().astype(np.uint32), 'SCALAR', 5125, 34963),
            'material': len(j['materials']) - 1,
        })
        print(f'{name}: {len(idx.ravel()) // 3} triangles, {len(rows)} vertices')
    while len(data) % 4:
        data.append(0)
    j['buffers'][0]['byteLength'] = len(data)
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(data)))
        f.write(struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(data), b'BIN\0') + bytes(data))


def facing(parts):
    """One part of all, no empty triangles, each wound the way its normals point."""
    tris = np.concatenate(parts)
    face = np.cross(tris[:, 1, :3] - tris[:, 0, :3], tris[:, 2, :3] - tris[:, 0, :3])
    keep = np.linalg.norm(face, axis=1) > 1e-10
    tris, face = tris[keep], face[keep]
    turned = (face * tris[:, :, 3:6].mean(1)).sum(1) < 0
    tris[turned] = tris[turned][:, [0, 2, 1]]
    return tris


def main():
    cfg = json.load(open(sys.argv[1], encoding='utf-8'))
    spec = cfg['tailLamp']
    scale, offset = cfg.get('scale', 1.0), np.array(cfg.get('offset', [0, 0, 0]), float)
    pos, nrm = source(sys.argv[2], spec['bowl']['node'], scale, offset)
    mid = pos.mean(1)
    z0, z1 = spec['bowl']['z']
    dish = np.concatenate([pos, nrm], 2)[(mid[:, 0] > 0) & (mid[:, 2] >= z0) & (mid[:, 2] <= z1)]
    pos, nrm = source(sys.argv[2], spec['cover']['node'], scale, offset)
    mid = pos.mean(1)
    near = dish[:, :, 2].min() - 0.05, dish[:, :, 2].max() + 0.02
    keep = [bool(near[0] < z < near[1]) and inside(x, y, spec['cover']['poly']) for x, y, z in mid]
    cover = np.concatenate([pos, nrm], 2)[keep]
    cover[:, :, 3:] *= np.sign((cover[:, :, 3:] @ unit(np.array(spec['view'], float))).mean(1))[:, None, None]
    lamp = Lamp(spec, cover, dish)

    chambers = [dict(c, poly=rounded(c['outline'], 0.006)) for c in spec['chambers']]
    sides = [rounded(c['side'], 0.003) for c in chambers if 'side' in c]
    for c in chambers:  # what lies behind its openings
        c['room'] = rounded(hull(c['outline'] + c['side']), 0.006) if 'side' in c else c['poly']
    frame = rounded(spec['frame'], 0.012)
    parts, stop = [], []

    # The dish: the tray, dark along the cover's edge, open where a chamber goes through it.
    tray = cut(dish, frame, lamp)[0]
    for c in chambers:
        tray = cut(tray, grown(c['room'], SKIRT), lamp)[0]
    tray = refine(tray, 0.03)
    p, n = tray.reshape(-1, 6)[:, :3], unit(tray.reshape(-1, 6)[:, 3:])
    n = np.where((n @ -lamp.view)[:, None] < 0, -n, n)
    edge = distance(p, edges_of(cover[:, :, :3], folds=False))
    parts.append(rows(p, n, np.outer(np.clip(edge / 0.012, 0.05, 1), [0.75] * 3)).reshape(-1, 3, 13))
    parts.append(gasket(lamp, cover))
    ribs = bars(lamp, spec['bars'], chambers[spec['bars']['chamber']])
    parts.append(ribs[0])
    stop.append(ribs[1])

    # The frame: the cover's own shape a little deeper, open at the chambers.
    sheet = refine(cut(cover, frame, lamp)[1], 0.04)
    for poly in [grown(c['poly'], RIM) for c in chambers] + [grown(p, 0.0015) for p in sides]:
        sheet = cut(sheet, poly, lamp)[0]
    flat = sheet.reshape(-1, 6)
    uv = lamp.local(flat[:, :3])[:, :2]
    parts.append(rows(lamp.at(uv, lamp.frame(uv)), unit(flat[:, 3:]), [0.8] * 3).reshape(-1, 3, 13))
    # Its outer edge rolls down to the tray.
    sill = [(0, 0, 0.8), (0.003, 0.06, 0.95), (0.006, 0.25, 0.9), (0.009, 0.6, 0.6), (0.01, 1, 0.25)]
    parts.append(moulding(lamp, frame, [
        (by, lambda uv, t=t: lamp.frame(uv) * (1 - t) + lamp.room(uv) * t, [c] * 3) for by, t, c in sill
    ], lamp.at))
    for poly in sides:
        lip = lambda t: lambda uv: lamp.frame(uv) + t
        parts.append(moulding(lamp, poly, [
            (0.0015, lamp.frame, [0.8] * 3), (0.0004, lip(0.0006), [0.75] * 3), (0, lip(0.002), [0.6] * 3), (-0.0002, lip(0.003), [0.3] * 3),
        ], lamp.at))

    red = cover
    for c in chambers:
        floor = lambda uv, c=c: bowls(c, lamp, uv)
        part = lambda t, c=c: lambda uv: lamp.frame(uv) * (1 - t) + bowls(c, lamp, uv) * t
        lift = lambda t: lambda uv: lamp.frame(uv, FRAME - t)
        lining = [0.6, 0.03, 0.03] if c.get('clear') else [0.6] * 3
        if not c.get('clear'):  # outside the frame: its rim stands on the tray
            parts.append(moulding(lamp, c['poly'], [
                (RIM, lamp.frame, [0.8] * 3), (RIM + 0.002, lambda uv: 0.6 * lamp.frame(uv) + 0.4 * lamp.room(uv), [0.6] * 3),
                (SKIRT, lambda uv: lamp.room(uv) + 0.001, [0.6] * 3),
            ], lamp.at))
        rim = [
            (RIM, lamp.frame, [0.8] * 3), (0.8 * RIM, lift(0.002), [0.95] * 3), (0.5 * RIM, lift(0.003), [1] * 3),
            (0.2 * RIM, lift(0.0022), [1] * 3), (0, lift(0), lining), (-0.0003, part(0.12), np.array(lining) * 0.8),
        ]
        parts.append(moulding(lamp, c['poly'], rim, lamp.into))
        walls = moulding(lamp, c['room'], [
            (0.0006, part(0), np.array(c['tint']) * 0.8), (-0.001, floor, np.array(c['tint']) * 0.5),
        ], lamp.into, flutes=True)
        share, _, brake = light(c, lamp.local(walls[:, :, :3])[:, :, :2].mean(1))
        walls[:, :, 11] = 0.5 * share[:, None]
        parts.append(walls[~brake])
        stop.append(walls[brake])
        floors = reflector(c, lamp, grown(c['room'], -0.0008))
        parts.append(floors[0])
        stop.append(floors[1])
        for b in c['bulbs']:
            at = np.array([b['at']], float)
            foot = lamp.into(at, bowls(c, lamp, at))[0]
            axis = BACK
            shine = b.get('stop', b.get('tail', 0))
            for r, base, color, shares in (
                (BULB, foot + axis * 0.004, b['color'], (shine, b.get('reverse', 0))),
                (1.6 * BULB, foot - axis * 2.4 * 1.6 * BULB + axis * 0.0055, [0.03] * 3, (0.3 * shine, 0)),
            ):
                q = dome(base, axis, r).reshape(-1, 6)
                (stop if 'stop' in b else parts).append(rows(q[:, :3], q[:, 3:], color, *shares).reshape(-1, 3, 13))
        if c.get('clear'):
            red = cut(red, c['poly'], lamp)[0]
    append(cfg['output'], {'tailbowl': facing(parts), 'brakebowl': facing(stop), 'tailred': red, 'tailgloss': cover})


if __name__ == '__main__':
    main()
