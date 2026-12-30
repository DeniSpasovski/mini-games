"""
The insides and the glass of the Renault Clio's lamps, laid out after the photo of the real lamps that came with the shell:
head lamp (main reflector with its H4 bulb, indicator round the corner) and tail lamp (tail / stop, reflector and fog lamp in
red over the indicator and the reversing lamp in smoked glass). Everything is modelled at its real depth behind the shell's
own glass, with its shade (how open each point is to the outside) in the vertex colours: cars have no ambient occlusion.

    python3 -I scripts/car-model/renault-clio/lamps.py public/models/cars/renault_clio.glb     (after stl-to-glb.mjs)

Needs numpy, scipy, shapely. Appends to the built GLB, both sides in each part (cars/shared/part-materials.ts): `headbowl`,
`tailbowl` / `brakebowl` (attributes as in glb-tail-lamp.py), the red filter `tailred` and all the glass, `lampflutes`.
The method and the shading are those of the Subaru 22B's lamps.
"""

import importlib.util
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE]
import numpy as np  # noqa: E402
from scipy.interpolate import RegularGridInterpolator  # noqa: E402
from scipy.ndimage import distance_transform_edt  # noqa: E402
from scipy.spatial import Delaunay  # noqa: E402
from shapely import contains_xy, distance, points  # noqa: E402
from shapely.geometry import Polygon  # noqa: E402
from shapely.geometry import box as shapely_box  # noqa: E402
from shapely.ops import unary_union  # noqa: E402

import clio  # noqa: E402

spec = importlib.util.spec_from_file_location('tail_lamp', os.path.join(HERE, '..', 'glb-tail-lamp.py'))
shared = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)
unit = shared.unit

AXLE_F = 0.99  # as in build.py
TILE = 0.006  # pitch of the material's flutes (`lensRibs` in part-materials.ts), in metres of UV
CREASE = np.cos(np.radians(38))
SEAL, EDGE = 0.04, 0.5  # shades of the rubber round a lamp and of its glass's own edge

# Outlines on the car's left, x and y, off the photo as it lies on the shell.
MAIN = [(0.407, 0.547), (0.4075, 0.58), (0.4105, 0.605), (0.416, 0.622), (0.425, 0.6345), (0.441, 0.6415), (0.48, 0.6432), (0.56, 0.6468), (0.629, 0.6507), (0.6355, 0.62), (0.643, 0.584), (0.6485, 0.547)]
CORNER = [(0.6525, 0.546), (0.7165, 0.546), (0.7135, 0.575), (0.707, 0.603), (0.697, 0.63), (0.6855, 0.6535), (0.633, 0.6525), (0.6395, 0.617), (0.647, 0.58)]
TAIL = [(0.6705, 0.6165), (0.7415, 0.6165), (0.7355, 0.696), (0.671, 0.698)]
RETRO = [(0.5735, 0.6145), (0.6655, 0.6155), (0.6645, 0.6975), (0.577, 0.6972)]
FOG = [(0.482, 0.613), (0.568, 0.6142), (0.572, 0.6962), (0.553, 0.6962), (0.541, 0.6925), (0.521, 0.673), (0.501, 0.647), (0.489, 0.628)]
REVERSE = [(0.4785, 0.558), (0.567, 0.558), (0.5695, 0.6025), (0.4795, 0.6025)]
TURN = [(0.584, 0.558), (0.7455, 0.558), (0.743, 0.6025), (0.584, 0.6025)]
SIDE = [(0.7505, 0.54), (0.7385, 0.712)]  # outside this line the tail lamp runs forward along the car's side: a plain moulding (maxi_kit.lamp_side)


def grid(p):
    rows, cols = p.shape[:2]
    i = np.arange(rows * cols).reshape(rows, cols)
    a, b, c, d = i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()
    return p.reshape(-1, 3), np.vstack([np.c_[a, b, c], np.c_[a, c, d]])


def depth_map(tris, xs, ys, front):
    """z of the outermost surface over a grid of (x, y), seen from the nose (`front` 1) or the tail (-1)."""
    best = np.full((len(ys), len(xs)), np.nan)
    for t in tris:
        lo, hi = t.min(0), t.max(0)
        i, j = slice(np.searchsorted(xs, lo[0]), np.searchsorted(xs, hi[0], 'right')), slice(np.searchsorted(ys, lo[1]), np.searchsorted(ys, hi[1], 'right'))
        m = np.vstack([t[:, :2].T, [1, 1, 1]])
        if i.start >= i.stop or j.start >= j.stop or abs(np.linalg.det(m)) < 1e-12:
            continue
        x, y = np.meshgrid(xs[i], ys[j])
        w = np.linalg.solve(m, np.vstack([x.ravel(), y.ravel(), np.ones(x.size)]))
        z = (t[:, 2] @ w).reshape(x.shape)
        old = best[j, i]
        take = (w > -1e-9).all(0).reshape(x.shape) & (np.isnan(old) | ((z - old) * front > 0))
        old[take] = z[take]
    return best


class Lens:
    """A lamp's glass on the car's left: a smooth z over (x, y), never outside the glass itself, and its outline."""

    def __init__(self, tris, front):
        self.front = front
        n = unit(np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]))
        self.tris = tris[np.abs(n[:, 2]) > 0.3]
        lo, hi = tris.reshape(-1, 3).min(0), tris.reshape(-1, 3).max(0)
        xs, ys = np.linspace(lo[0], hi[0], 160), np.linspace(lo[1], hi[1], 90)
        z = depth_map(self.tris, xs, ys, front)
        self.outline = unary_union([Polygon(t[:, :2]).buffer(1e-4) for t in self.tris])
        if self.outline.geom_type != 'Polygon':
            self.outline = max(self.outline.geoms, key=lambda g: g.area)
        self.outline = Polygon(self.outline.exterior).simplify(2e-4).intersection(shapely_box(0, 0.541 if front > 0 else 0, 1, 1))  # (the kit's strip runs below)
        if front < 0:
            self.outline = self.outline.intersection(Polygon([(0, 0), (SIDE[0][0], 0), *SIDE, (SIDE[1][0], 1), (0, 1)]))
        gx, gy = np.meshgrid(xs, ys)
        self.mid, self.half = (lo + hi)[:2] / 2, (hi - lo)[:2] / 2
        inner = ~np.isnan(z) & contains_xy(self.outline.buffer(-0.006), gx, gy)
        self.fit = np.linalg.lstsq(self.terms(gx[inner], gy[inner]), z[inner], rcond=None)[0]
        near = distance_transform_edt(np.isnan(z), return_distances=False, return_indices=True)
        self.skin = RegularGridInterpolator((ys, xs), z[tuple(near)], bounds_error=False, fill_value=None)

    def terms(self, x, y):
        p, q = (x - self.mid[0]) / self.half[0], (y - self.mid[1]) / self.half[1]
        return np.stack([p**i * q**j for i in range(8) for j in range(4)], -1)

    def z(self, x, y):
        x, y = np.broadcast_arrays(x, y)
        z = self.terms(x, y) @ self.fit
        return z - self.front * np.maximum((z - self.skin(np.stack([y, x], -1)).reshape(z.shape)) * self.front - 0.0003, 0)


class Part:
    """Meshes of one lamp: points, faces, colour, share of the bulb's light, share of the reversing bulb's."""

    def __init__(self, front):
        self.front, self.meshes = front, []

    def add(self, name, v, f, color, glow=0.0, white=0.0, closed=False):
        wide = lambda a: np.broadcast_to(np.asarray(a, float), len(v)).copy()
        self.meshes.append((name, v, f, np.broadcast_to(np.asarray(color, float), (len(v), 3)).copy(), wide(glow), wide(white), closed))

    def openness(self, lens):
        """Share of the outside each point sees: the horizon round it over the lamp's own relief."""
        v = np.vstack([m[1] for m in self.meshes])
        lo, hi = v.min(0) - 0.03, v.max(0) + 0.03
        xs, ys = np.arange(lo[0], hi[0], 0.002), np.arange(lo[1], hi[1], 0.002)
        z = depth_map(np.concatenate([m[1][m[2]] for m in self.meshes]), xs, ys, self.front)
        z = np.where(np.isnan(z), lens.z(*np.meshgrid(xs, ys)), z)
        high = RegularGridInterpolator((ys, xs), z, bounds_error=False, fill_value=None)
        total = np.zeros(len(v))
        for a in np.linspace(0, 2 * np.pi, 16, endpoint=False):
            slope = np.zeros(len(v))
            for s in np.linspace(0.004, 0.08, 15):
                there = high(np.c_[v[:, 1] + s * np.sin(a), v[:, 0] + s * np.cos(a)])
                slope = np.maximum(slope, (there - v[:, 2]) * self.front / s)
            total += 1 / (1 + slope**2)
        return np.split(total / 16, np.cumsum([len(m[1]) for m in self.meshes])[:-1])

    def triangles(self, lens, dim, flutes):
        """{part: corner rows}, shaded; `dim` = the shade of a point that sees nothing outside, `flutes` = pitch of the glass's."""
        out = {}
        for (name, v, f, color, glow, white, closed), sky in zip(self.meshes, self.openness(lens)):
            n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
            keep = np.linalg.norm(n, axis=1) > 1e-12
            f, n = f[keep], n[keep]
            turned = (n * (v[f].mean(1) - v.mean(0))).sum(1) < 0 if closed else n[:, 2] * self.front < 0
            if closed:
                turned = np.full(len(f), turned.mean() > 0.5)
            f = np.where(turned[:, None], f[:, ::-1], f)
            n = np.where(turned[:, None], -n, n)
            # corner normals: smooth, with an edge where faces meet at more than CREASE
            key = np.unique(np.round(v, 6), axis=0, return_inverse=True)[1].ravel()
            near = {}
            for i, t in enumerate(f):
                for c in t:
                    near.setdefault(key[c], []).append(i)
            flat = unit(n)
            corner = np.zeros((len(f), 3, 3))
            for i, t in enumerate(f):
                for k, c in enumerate(t):
                    ring = near[key[c]]
                    corner[i, k] = n[ring][flat[ring] @ flat[i] > CREASE].sum(0)
            tint = color * (dim + (1 - dim) * sky**1.6)[:, None]
            r = shared.rows(v[f].reshape(-1, 3), unit(corner).reshape(-1, 3), tint[f].reshape(-1, 3), glow[f].ravel(), white[f].ravel())
            # what shows through the fluted glass is drawn out in strips; the frame (no light, no colour) is plain
            r[:, 6:8] = [TILE / 2, 0] if color.max() <= SEAL else v[f.ravel(), :2] * TILE / flutes
            out.setdefault(name, []).append(r.reshape(-1, 3, 13))
        return out


def loop(poly, step):
    """Points along an outline, anticlockwise from its lowest left."""
    line = Polygon(poly).exterior if not hasattr(poly, 'exterior') else poly.exterior
    n = max(12, int(line.length / step))
    p = np.array([line.interpolate(a).coords[0] for a in np.linspace(0, line.length, n, endpoint=False)])
    if Polygon(p).exterior.is_ccw is False:
        p = p[::-1]
    return np.roll(p, -int((p[:, 0] + p[:, 1]).argmin()), 0)


def stitch(a, b):
    """Faces between two closed loops of points a (0..) and b (after a)."""
    f, i, j = [], 0, 0
    n, m = len(a), len(b)
    while i < n or j < m:
        ahead = np.linalg.norm(a[(i + 1) % n] - b[j % m]) if i < n else np.inf
        beside = np.linalg.norm(a[i % n] - b[(j + 1) % m]) if j < m else np.inf
        if ahead <= beside:
            f.append((i % n, (i + 1) % n, n + j % m))
            i += 1
        else:
            f.append((i % n, n + (j + 1) % m, n + j % m))
            j += 1
    return np.array(f)


def soft(a, b, over):
    """The lower of two heights, rounded where they meet."""
    h = np.clip(0.5 + 0.5 * (b - a) / over, 0, 1)
    return b + (a - b) * h - over * h * (1 - h)


def near(x, y, at, reach):
    return np.minimum(1, 1.15 / (1 + ((x - at[0]) ** 2 + (y - at[1]) ** 2) / reach**2))


def filled(border, holes, step):
    """Triangles over an outline (dense points) less its holes (dense points)."""
    area = Polygon(border, holes)
    lo, hi = border.min(0), border.max(0)
    x, y = np.meshgrid(np.arange(lo[0], hi[0], step), np.arange(lo[1], hi[1], step))
    x = x + np.where(np.arange(len(x)) % 2, step / 2, 0)[:, None]
    q = np.c_[x.ravel(), y.ravel()]
    q = q[contains_xy(area, q[:, 0], q[:, 1])]
    q = q[distance(points(q), area.boundary) > 0.45 * step]
    p = np.vstack([border, *holes, q])
    f = Delaunay(p).simplices
    c = p[f].mean(1)
    return p, f[contains_xy(area, c[:, 0], c[:, 1])]


def chamber(part, name, lens, poly, rim, floor, paint, step=0.004):
    """A room behind the glass: its edge `rim` = [(metres in from the outline, metres behind the glass, shade)], walls down to
    `floor(x, y)` (z) and the floor. `paint(x, y)` -> colour, share of the bulb, share of the reversing bulb inside."""
    r = 0.0045
    shape = Polygon(poly).buffer(-r).buffer(r)
    f = lens.front
    lines, shades = [], []
    for off, deep, shade in rim:
        q = loop(shape.buffer(-off), 0.003)
        lines.append(np.c_[q, lens.z(q[:, 0], q[:, 1]) - f * deep])
        shades.append(np.c_[np.full((len(q), 3), shade), np.zeros((len(q), 2))])
    last, deep, _ = rim[-1]
    for share in (0.3, 0.65, 1):
        q = loop(shape.buffer(-last - 0.0012 * share), 0.003)
        top = lens.z(q[:, 0], q[:, 1]) - f * deep
        z = top + share * (floor(q[:, 0], q[:, 1]) - top)
        lines.append(np.c_[q, z])
        c, g, w = paint(q[:, 0], q[:, 1])
        shades.append(np.c_[c, g, w])
    for a, b, s, t in zip(lines, lines[1:], shades, shades[1:]):
        m = np.vstack([s, t])
        part.add(name, np.vstack([a, b]), stitch(a, b), m[:, :3], m[:, 3], m[:, 4])
    p, tri = filled(lines[-1][:, :2], [], step)
    c, g, w = paint(p[:, 0], p[:, 1])
    z = floor(p[:, 0], p[:, 1])
    part.add(name, np.c_[p, z], tri, c, g, w)
    return loop(shape, 0.003)


def frame(part, name, lens, holes, deep=0.0004):
    """The lamp's own body between its chambers and round them, up to the glass's edge."""
    border = loop(lens.outline.buffer(-0.0004), 0.003)
    p, f = filled(border, holes, 0.004)
    part.add(name, np.c_[p, lens.z(p[:, 0], p[:, 1]) - lens.front * deep], f, [SEAL] * 3)
    # its edge back into the car
    z = lens.z(border[:, 0], border[:, 1])
    a, b = np.c_[border, z - lens.front * 0.0004], np.c_[border, z - lens.front * 0.03]
    part.add(name, np.vstack([a, b]), stitch(a, b), [SEAL] * 3, closed=True)


def turned(at, front, profile, n=20):
    """A turned piece on an axis straight ahead: `profile` = [(radius, metres ahead, shade)]."""
    a = np.linspace(0, 2 * np.pi, n + 1)
    p = np.array([np.stack([at[0] + r * np.cos(a), at[1] + r * np.sin(a), np.full_like(a, at[2] + front * z)], -1) for r, z, _ in profile])
    v, f = grid(p)
    return v, f, np.array([np.broadcast_to(np.asarray(c, float), (n + 1, 3)) for _, _, c in profile]).reshape(-1, 3)


def bulb(part, name, at, r, length, bend, glass=(1.2, 1.2, 1.2), glow=1.0, white=0.0, tip=True):
    """A halogen bulb out of its hole in the reflector: a dark collar, the metal foot, the glass and its blacked-out tip.
    `bend` = the reflector's own curve (z = bend r^2), which the collar stands clear of."""
    f, up = part.front, bend * (2.1 * r) ** 2
    lit = lambda share: (share * glow, min(1, 4 * share) * white)  # the metal round it is lit too
    ring = [(2.1 * r, up - 0.001, [0.8] * 3), (1.9 * r, up + 0.0016, [0.8] * 3), (1.7 * r, up + 0.0014, [0.06] * 3), (1.3 * r, 0.001, [0.02] * 3)]
    part.add(name, *turned(at, f, ring), *lit(0.12))
    foot = [(1.3 * r, 0, [0.35] * 3), (1.3 * r, 0.22 * length, [0.75] * 3), (1.2 * r, 0.25 * length, [0.8] * 3), (r, 0.25 * length, [0.3] * 3)]
    part.add(name, *turned(at, f, foot), *lit(0.35), closed=True)
    end = 0.74 if tip else 0.86
    dome = [] if tip else [(0.94 * r, 0.9 * length, glass), (0.76 * r, 0.95 * length, glass), (0.42 * r, 0.985 * length, glass), (0, length, glass)]
    body = [(r, 0.25 * length, np.array(glass) * 0.6), (r, 0.4 * length, glass), (r, end * length, glass)]
    part.add(name, *turned(at, f, body + dome), glow, white, closed=True)
    if tip:
        cap = [(1.04 * r, end * length, [0.3] * 3), (1.04 * r, 0.93 * length, [0.22] * 3), (0.75 * r, 0.99 * length, [0.3] * 3), (0, length, [0.35] * 3)]
        part.add(name, *turned(at, f, cap), *lit(0.6), closed=True)


def dish(lens, at, kx, ky, deep, least=0.01):
    """A reflector facing straight ahead, `deep` behind the glass at its bulb, flattening out `least` behind the glass."""
    f = lens.front
    apex = float(lens.z(np.array(at[0]), np.array(at[1]))) - f * deep
    bowl = lambda x, y: apex * f + kx * (x - at[0]) ** 2 + ky * (y - at[1]) ** 2
    return apex, lambda x, y: f * soft(bowl(x, y), f * lens.z(x, y) - least, 0.01)


def glass(lens, outlines, pitch):
    """Rows of the glass over the chambers, on the shell's own lamp surface, its moulded flutes upright and `pitch` apart, round the corner too."""
    out = []
    xs = np.linspace(lens.mid[0] - lens.half[0], lens.mid[0] + lens.half[0], 60)
    along = np.r_[0, np.cumsum(np.hypot(np.diff(xs), np.diff(lens.z(xs, np.full(60, lens.mid[1])))))]
    for poly in outlines:
        q, f = filled(loop(Polygon(poly).buffer(-0.0045).buffer(0.005), 0.003), [], 0.007)
        x, y, e = q[:, 0], q[:, 1], 1e-3
        p = np.c_[q, lens.z(x, y) + lens.front * 0.0002]
        slope = np.c_[lens.z(x - e, y) - lens.z(x + e, y), lens.z(x, y - e) - lens.z(x, y + e), np.full(len(q), 2 * e)]
        r = shared.rows(p, unit(slope * [1, 1, 1]) * lens.front, [1, 1, 1])
        r[:, 6] = np.interp(x, xs, along) * TILE / pitch
        r[:, 7] = y * TILE / pitch
        out.append(r[f])
    return np.concatenate(out)


def head(tris):
    lens, part = Lens(tris, 1), Part(1)
    rim = [(0, 0.0004, SEAL), (0.0004, 0.0022, 0.2), (0.0009, 0.0014, EDGE + 0.2), (0.0022, 0.0014, EDGE + 0.2), (0.003, 0.0035, 0.35), (0.0034, 0.008, 0.2)]
    grey = lambda x, y, c, g=0.0: (np.full((len(x), 3), c), np.broadcast_to(g, len(x)), np.zeros(len(x)))
    at = (0.527, 0.597)
    apex, floor = dish(lens, at, 5.6, 5.6, 0.078)
    holes = [chamber(part, 'headbowl', lens, MAIN, rim, floor, lambda x, y: grey(x, y, 0.8, 0.17 * near(x, y, at, 0.032)))]
    bulb(part, 'headbowl', (*at, apex + 0.0005), 0.0095, 0.05, 5.6)
    print('headBulbs', [at[0], at[1], round(apex + 0.025 + AXLE_F, 3)])
    turn = (0.6755, 0.603)
    apex, floor = dish(lens, turn, 13, 13, 0.05)

    def amber(x, y):
        w = near(x, y, (turn[0], turn[1] + 0.008), 0.026)[:, None] * 0.9
        return 0.75 * ((1 - w) + w * np.array([1.5, 0.55, 0.12])), np.zeros(len(x)), np.zeros(len(x))

    holes.append(chamber(part, 'headbowl', lens, CORNER, rim, floor, amber, 0.003))
    bulb(part, 'headbowl', (*turn, apex + 0.0005), 0.0085, 0.03, 13, glass=(1.6, 0.6, 0.1), glow=0, tip=False)

    frame(part, 'headbowl', lens, holes)
    out = part.triangles(lens, 0.16, 0.0046)
    out['lampflutes'] = [glass(lens, (MAIN, CORNER), 0.0046)]
    return out


def tail(tris):
    lens, part = Lens(tris, -1), Part(-1)
    rim = [(0, 0.0004, SEAL), (0.0004, 0.0022, 0.1), (0.0009, 0.0016, 0.4), (0.0018, 0.0016, 0.4), (0.0026, 0.004, 0.3), (0.003, 0.008, 0.2)]
    smoked = [(a, b, c * 0.45) for a, b, c in rim]
    holes = []

    def room(name, poly, at, kx, ky, deep, tint, glow=0.0, white=0.0, reach=0.03, color=None, edge=rim):
        apex, floor = dish(lens, at, kx, ky, deep)

        def paint(x, y):
            fall = near(x, y, at, reach)
            c = np.full((len(x), 3), tint)
            if color:
                w = near(x, y, at, 0.02)[:, None] ** 1.5 * 0.8
                c = c * (1 - w) + tint * w * np.array(color)
            return c, glow * fall, white * fall

        holes.append(chamber(part, name, lens, poly, edge, floor, paint))
        return apex

    # the tail and stop light share a bulb with two filaments
    at = (0.709, 0.655)
    apex = room('brakebowl', TAIL, at, 9, 9, 0.046, 0.55, glow=0.6, reach=0.034)
    bulb(part, 'brakebowl', (*at, apex - 0.0005), 0.009, 0.034, 9, tip=False)
    at = (0.532, 0.65)
    apex = room('brakebowl', FOG, at, 7, 9, 0.048, 0.55, glow=0.07, reach=0.05)
    bulb(part, 'brakebowl', (*at, apex - 0.0005), 0.009, 0.034, 9, glow=0.07, tip=False)

    # the reflector: rows of small prisms close under the glass
    cell = 0.0042

    def prisms(x, y):
        i, j = np.floor(x / cell), np.floor(y / cell)
        return lens.z(x, y) + 0.0035 + 0.0012 * ((i + j) % 2)

    shallow = rim[:4] + [(0.0024, 0.0028, 0.3)]
    speck = lambda x, y: ((0.42 + 0.22 * ((np.floor(x / cell) + np.floor(y / cell)) % 2))[:, None] * [1, 1, 1], np.full(len(x), 0.05), np.zeros(len(x)))
    holes.append(chamber(part, 'brakebowl', lens, RETRO, shallow, prisms, speck, cell / 2))

    at = (0.526, 0.58)
    apex = room('tailbowl', REVERSE, at, 7, 16, 0.042, 0.24, white=1, reach=0.03, edge=smoked)
    bulb(part, 'tailbowl', (*at, apex - 0.0005), 0.008, 0.028, 16, glass=(0.7, 0.7, 0.7), glow=0, white=1, tip=False)
    at = (0.676, 0.58)
    apex = room('tailbowl', TURN, at, 5, 16, 0.042, 0.17, color=(2.2, 0.75, 0.15), edge=smoked)
    bulb(part, 'tailbowl', (*at, apex - 0.0005), 0.008, 0.028, 16, glass=(0.8, 0.28, 0.05), glow=0, tip=False)

    frame(part, 'tailbowl', lens, holes)
    out = part.triangles(lens, 0.14, 0.0034)
    out['lampflutes'] = [glass(lens, (TAIL, RETRO, FOG, REVERSE, TURN), 0.0034)]
    out['tailred'] = [glass(lens, (TAIL, RETRO, FOG), 0.0034)]
    return out


def cleared(tris, src, fine):
    """`tris` (x, y, z; drawing frame) without what reaches into a lamp's chambers, hidden there while the glass was a picture;
    `fine` = cut close along the glass (paint), in one straight cut, else a centimetre wide of it."""
    share = np.array([(a, b, 1 - a - b) for a in np.linspace(0, 1, 13) for b in np.linspace(0, 1, 13) if a + b <= 1.0001])
    for name, front, rooms, deep in (('lens', 1, (MAIN, CORNER), 0.082), ('tail_lens', -1, (TAIL, RETRO, FOG, REVERSE, TURN), 0.052)):
        t = np.asarray(src[name], float)
        lens = Lens(t[t[..., 0].mean(1) > 0], front)
        area = unary_union([Polygon(q).buffer(0.001) for q in rooms])
        (x0, y0, x1, y1), end = area.bounds, float(lens.z(*lens.mid))

        def inside(p):
            behind = (lens.z(np.abs(p[..., 0]), p[..., 1]) - p[..., 2]) * front
            return contains_xy(area, np.abs(p[..., 0]), p[..., 1]) & (behind > 0.0005) & (behind < deep)

        def touching(t):
            x = np.abs(t[..., 0])
            hit = (x.max(1) > x0) & (x.min(1) < x1) & (t[..., 1].max(1) > y0) & (t[..., 1].min(1) < y1) & (np.abs(t[..., 2] - end).min(1) < 0.4)
            hit[hit] = inside(np.einsum('gk,tkc->tgc', share, t[hit])).any(1)
            return hit

        if fine:
            hit = touching(tris)
            t = tris[hit]
            before, behind = shared.split(t, (lens.z(np.abs(t[..., 0]), t[..., 1]) - t[..., 2]) * front - 0.0005)
            tris = np.concatenate([tris[~hit], before, behind[~inside(behind.mean(1))]])
            continue
        # only what reaches in is cut, in ever smaller pieces round the chamber
        todo, kept = tris, []
        for _ in range(8):
            hit = touching(todo)
            kept.append(todo[~hit])
            a, b, c = np.moveaxis(todo[hit], 1, 0)
            ab, bc, ca = (a + b) / 2, (b + c) / 2, (c + a) / 2
            todo = np.concatenate([np.stack(q, 1) for q in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca))])
            todo = todo[~inside(np.einsum('gk,tkc->tgc', share, todo)).all(1)]
            if not len(todo) or np.linalg.norm(todo - np.roll(todo, 1, 1), axis=2).max() < 0.012:
                break
        kept.append(todo[~touching(todo)])
        tris = np.concatenate(kept)
    return tris


def main(glb):
    src = clio.shell()
    parts = {}
    for make, name in ((head, 'lens'), (tail, 'tail_lens')):
        t = np.asarray(src[name], float)
        for part, tris in make(t[t[..., 0].mean(1) > 0]).items():
            parts.setdefault(part, []).extend(tris)
    parts = {name: shared.facing(tris) for name, tris in parts.items()}
    for t in parts.values():
        t[:, :, 2] += AXLE_F
    shared.append(glb, parts)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'public/models/cars/renault_clio.glb')
