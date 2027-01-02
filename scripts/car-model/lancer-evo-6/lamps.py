"""Lancer EVO VI: the lamps, built in their real layers behind the source model's own lenses, after photos of the car.

    python scripts/car-model/lancer-evo-6/lamps.py <model.source.json> <oriented.glb>   (after glb-source-normals.py, before park-lods.mjs)

Appends to the built GLB, both sides in each part (cars/shared/part-materials.ts):

- `headbowl`: the head lamp behind its glass: rubber seal, ribbed silver frame, oval dish in upright facets, capped bulb, side light
- `tailbowl` / `brakebowl`: the insides of the tail lamps (and of the front indicator) / of the chambers that light with the brake
- `lampfilter`: the coloured glass, red, amber and near-clear (COLOR_0), a filter over what lies behind it
- `lampflutes` / `lampgloss`: the ribbed / the smooth glass, its reflections alone

Attributes as in glb-tail-lamp.py: COLOR_0 = colour and shade (how open a point is to the outside: the game has no ambient
occlusion on cars), TEXCOORD_1 = share of the red or head lamp bulb, of the reversing bulb. In the car's own axes, x > 0, mirrored.
"""
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter, minimum_filter
from scipy.interpolate import RegularGridInterpolator

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from gltfio import load_glb, primitives  # noqa: E402

spec = importlib.util.spec_from_file_location('tail_lamp', HERE.parent / 'glb-tail-lamp.py')
shared = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)
unit = shared.unit

CREASE = np.cos(np.radians(38))
CELL = 0.001  # metres: raster of the depth maps
SEAL, EDGE = 0.03, 0.6  # shades of the rubber round a lamp and of its glass's own edge
RED, BORDER, AMBER, CLEAR = (0.8, 0.004, 0.007), (0.75, 0.003, 0.007), (0.9, 0.145, 0.003), (0.84, 0.88, 0.9)
FLAT = type('Flat', (), {'local': staticmethod(lambda p: p[..., :2])})  # for `shared.cut`: outlines in the car's own (x, y)


def raster(tris, box, front):
    """Outermost z over (y, x) of a triangle set, seen from the nose (`front` 1) or the tail (-1); NaN = nothing there."""
    (x0, x1), (y0, y1) = box
    xs, ys = np.arange(x0, x1, CELL), np.arange(y0, y1, CELL)
    best = np.full((len(ys), len(xs)), -np.inf)
    for t in tris:
        lo, hi = t.min(0), t.max(0)
        i0, i1 = np.searchsorted(xs, lo[0]), np.searchsorted(xs, hi[0], 'right')
        j0, j1 = np.searchsorted(ys, lo[1]), np.searchsorted(ys, hi[1], 'right')
        a, b, c = t
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if i0 >= i1 or j0 >= j1 or abs(d) < 1e-13:
            continue
        x, y = np.meshgrid(xs[i0:i1], ys[j0:j1])
        u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d
        w = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d
        z = np.where((u >= -1e-6) & (w >= -1e-6) & (u + w <= 1 + 1e-6), (u * a[2] + w * b[2] + (1 - u - w) * c[2]) * front, -np.inf)
        best[j0:j1, i0:i1] = np.maximum(best[j0:j1, i0:i1], z)
    return xs, ys, np.where(np.isinf(best), np.nan, best * front)


class Lens:
    """The lamp's glass as a smooth surface z(x, y), just under its rolled edge and carried on level past it."""

    def __init__(self, tris, front):
        self.front = front
        lo, hi = tris.reshape(-1, 3).min(0) - 0.02, tris.reshape(-1, 3).max(0) + 0.02
        self.box = (lo[0], hi[0]), (lo[1], hi[1])
        xs, ys, z = raster(tris, self.box, front)
        inside = distance_transform_edt(~np.isnan(z))
        fill = lambda ok: z[tuple(distance_transform_edt(~ok, return_indices=True)[1])] * front
        high = gaussian_filter(fill(inside > 5), 3)
        edge = np.minimum(high, minimum_filter(fill(inside > 0), 5))
        high = gaussian_filter(np.where(inside > 7, high, edge), 1)
        self.at = RegularGridInterpolator((ys, xs), high * front, bounds_error=False, fill_value=None)

    def z(self, x, y):
        x, y = np.broadcast_arrays(x, y)
        return self.at(np.stack([y, x], -1)).reshape(x.shape)

    def behind(self, x, y, deep):
        return self.z(x, y) - self.front * deep


def signed(p, poly):
    """Distance to an outline, positive inside."""
    a, b = poly, np.roll(poly, -1, 0)
    d = b - a
    rel = p[..., None, :] - a
    t = np.clip((rel * d).sum(-1) / (d * d).sum(-1), 0, 1)
    dist = np.linalg.norm(rel - t[..., None] * d, axis=-1).min(-1)
    y = p[..., None, 1]
    cross = (a[:, 1] > y) != (b[:, 1] > y)
    x = a[:, 0] + (y - a[:, 1]) / np.where(b[:, 1] == a[:, 1], 1, b[:, 1] - a[:, 1]) * d[:, 0]
    return np.where((cross & (p[..., None, 0] < x)).sum(-1) % 2, dist, -dist)


def around(poly, step):
    """Points along an outline, its corners kept."""
    out = []
    for a, b in zip(poly, np.roll(poly, -1, 0)):
        n = max(1, int(np.ceil(np.linalg.norm(b - a) / step)))
        out.append(a + (b - a) * (np.arange(n) / n)[:, None])
    return np.concatenate(out)


def inset(ring, centre, poly, off):
    """Where the rays from `centre` through `ring` lie `off` inside the outline (outside it: off < 0)."""
    s = np.linspace(0, 1.25, 500)
    p = centre + s[:, None, None] * (ring - centre)
    out = signed(p, poly) < off
    k = np.where(out.any(0), out.argmax(0), len(s) - 1)
    return centre + s[k][:, None] * (ring - centre)


def oval(at, a, b, power, n=64):
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)
    c, s = np.cos(t), np.sin(t)
    return np.array(at) + np.stack([a * np.sign(c) * abs(c) ** (2 / power), b * np.sign(s) * abs(s) ** (2 / power)], 1)


class Insides:
    """Everything behind one glass: triangles with normals, colour and shares of the bulbs."""

    def __init__(self, lens):
        self.lens, self.sets = lens, []

    def add(self, part, tris, normals, color, glow=0.0, white=0.0, open=False):
        n = len(tris)
        wide = lambda a: np.broadcast_to(np.asarray(a, float), (n, 3))
        color = np.asarray(color, float)
        color = np.broadcast_to(color[..., None] if color.ndim == 2 else color, (n, 3, 3)) if color.ndim else np.full((n, 3, 3), color)
        self.sets.append((part, tris, normals, color, wide(glow), wide(white), open))

    def grid(self, part, points, shade, glow=None, white=None, closed=True, axis=None, matt=False, open=False):
        """A (rows, columns, 3) grid, `closed` round its columns; smooth, with an edge at more than 38 degrees; `matt` = no gleam along it."""
        extra = np.stack([np.broadcast_to(np.asarray(0.0 if v is None else v, float), points.shape[:2]) for v in (shade, glow, white)], -1)
        g = np.concatenate([points, extra], 2)
        if closed:
            g = np.concatenate([g, g[:, :1]], 1)
        a, b, c, d = g[:-1, :-1], g[1:, :-1], g[1:, 1:], g[:-1, 1:]
        t = np.concatenate([np.stack([a, b, c], 2), np.stack([a, c, d], 2)]).reshape(-1, 3, 6)
        n = np.cross(t[:, 1, :3] - t[:, 0, :3], t[:, 2, :3] - t[:, 0, :3])
        ok = np.linalg.norm(n, axis=1) > 1e-12
        t, n = t[ok], n[ok]
        out = (t[:, :, :3].mean(1) - axis if axis is not None else np.array([0, 0, self.lens.front])) * n
        if out.sum() < 0:
            t, n = t[:, ::-1], -n
        normals = np.broadcast_to([0.0, 0.0, self.lens.front], t[:, :, :3].shape) if matt else smooth(t[:, :, :3], n)
        self.add(part, t[:, :, :3], normals, t[:, :, 3], t[:, :, 4], t[:, :, 5], open)

    def speck(self, x, y, deep):
        """A lit speck right behind the glass, out of sight: the night glow starts at the rearmost lit point, and a dish alone lies so deep that the body cuts it."""
        z = self.lens.z(x, y) - self.lens.front * deep
        self.grid('brakebowl', np.array([[(x + i * 0.0015, y + j * 0.001, z) for i in (0, 1)] for j in (0, 1)]), SEAL, 0.7, closed=False)

    def turned(self, part, at, profile, glow=0.0, white=0.0, n=18):
        """A turned piece on an axis straight ahead: `profile` = [(radius, metres ahead, shade)]."""
        a = np.linspace(0, 2 * np.pi, n, endpoint=False)
        p = np.array([np.stack([at[0] + r * np.cos(a), at[1] + r * np.sin(a), np.full_like(a, at[2] + self.lens.front * z)], -1) for r, z, _ in profile])
        self.grid(part, p, np.array([[s] * n for _, _, s in profile]), glow, white, axis=p.reshape(-1, 3).mean(0) - [0, 0, self.lens.front * 0.02])

    def rim(self, part, outline, centre, profile, step=0.008, glow=0.0, matt=False):
        """Rings inwards from an outline: `profile` = [(metres inside it, metres behind the glass or a floor(x, y), shade)]."""
        ring = around(outline, step)
        rows, shades = [], []
        for off, deep, shade in profile:
            q = inset(ring, np.array(centre), outline, off) if off else ring
            z = deep(q[:, 0], q[:, 1]) if callable(deep) else self.lens.behind(q[:, 0], q[:, 1], deep)
            rows.append(np.column_stack([q, z]))
            shades.append(np.full(len(q), shade))
        self.grid(part, np.array(rows), np.array(shades), glow, matt=matt, open=matt)
        return rows[-1][:, :2]

    def facets(self, part, outline, floor, size, tint, light=None, share=0.0, white=0.0, bulge=0.3, seed=4, spread=(0.6, 1), dim=1.0, tilt=0.09):
        """A reflector: flat tiles on `floor`, each with its own glint, cut along the (convex) outline."""
        lo, hi = outline.min(0) - size, outline.max(0) + size
        x, y = [v.ravel() for v in np.meshgrid(np.arange(lo[0], hi[0], size[0]), np.arange(lo[1], hi[1], size[1]))]
        q = np.stack([np.stack([x + a * size[0], y + b * size[1]], 1) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))], 1)
        p = np.concatenate([q, floor(q[..., 0], q[..., 1])[..., None]], 2)
        n = unit(np.cross(p[:, 2] - p[:, 0], p[:, 3] - p[:, 1]))
        n *= np.sign(n[:, 2] * self.lens.front)[:, None]
        rng = np.random.default_rng(seed)
        n = unit(n + rng.uniform(-tilt, tilt, n.shape))
        fall = near(q[..., 0], q[..., 1], *light) if light else np.zeros(q.shape[:2])
        glint = rng.uniform(*spread, len(n))[:, None] * tint * (dim + (1 - dim) * fall)
        corner = [np.concatenate([p[:, i], unit(n + bulge * unit(p[:, i] - p.mean(1))), glint[:, i : i + 1], fall[:, i : i + 1]], 1) for i in range(4)]
        t = np.concatenate([np.stack([corner[0], corner[1], corner[2]], 1), np.stack([corner[0], corner[2], corner[3]], 1)])
        t = shared.cut(t, shared.anticlockwise(outline), FLAT)[1]
        self.add(part, t[:, :, :3], t[:, :, 3:6], t[:, :, 6], share * t[:, :, 7] ** 1.5, white * t[:, :, 7] ** 1.5)

    def bowl(self, part, ring, floor, at, reach, dim, glow=0.0, spill=0.12):
        """A smooth reflector, bright round its bulb at `at` (`reach` = across, up) and `dim` away from it, as seen through ribbed glass."""
        at = np.array(at)
        q = at + np.linspace(1, 0, 18)[:, None, None] * (ring - at)  # from the inner edge of its rim
        spot = np.exp(-((((q - at) / reach) ** 2).sum(-1) ** 0.8))
        self.grid(part, np.concatenate([q, floor(q[..., 0], q[..., 1])[..., None]], 2), dim + (1 - dim) * spot, glow * (spill + (1 - spill) * spot), matt=True, open=True)

    def rows(self, dim=0.2):
        """{part: corner rows}, shaded by how open each point is: the horizon round it over the lamp's own relief."""
        tris = np.concatenate([s[1] for s in self.sets])
        f = self.lens.front
        xs, ys, z = raster(tris, self.lens.box, f)
        gx, gy = np.meshgrid(xs, ys)
        z = np.where(np.isnan(z), self.lens.z(gx, gy), z)
        high = RegularGridInterpolator((ys, xs), z, bounds_error=False, fill_value=None)
        out = {}
        for part, t, n, color, glow, white, open in self.sets:
            v = t.reshape(-1, 3)
            sky = np.zeros(len(v))
            for a in np.linspace(0, 2 * np.pi, 12, endpoint=False):
                slope = np.zeros(len(v))
                for s in np.linspace(0.004, 0.07, 12):
                    slope = np.maximum(slope, (high(np.c_[v[:, 1] + s * np.sin(a), v[:, 0] + s * np.cos(a)]) - v[:, 2]) * f / s)
                sky += 1 / (1 + slope**2) / 12
            sky = 1 if open else sky[:, None]  # its shade is given
            tint = np.clip(color.reshape(-1, 3) * (dim + (1 - dim) * sky), 0, 1)
            r = shared.rows(v, n.reshape(-1, 3), tint, glow.ravel(), white.ravel())
            r[:, 6:8] = 0.003  # the back of a rib in `headbowl`'s relief: it lies behind plain glass here
            out.setdefault(part, []).append(r.reshape(-1, 3, 13))
        return out


def smooth(t, n):
    """Corner normals of triangles with area normals `n`: shared where the faces meet at under 38 degrees."""
    key = np.unique(np.round(t.reshape(-1, 3), 6), axis=0, return_inverse=True)[1].reshape(-1, 3)
    faces = {}
    for i, tri in enumerate(key):
        for c in tri:
            faces.setdefault(c, []).append(i)
    flat, out = unit(n), np.zeros_like(t)
    for i, tri in enumerate(key):
        for k, c in enumerate(tri):
            ring = np.array(faces[c])
            out[i, k] = n[ring][flat[ring] @ flat[i] > CREASE].sum(0)
    return unit(out)


def near(x, y, at, reach):
    return np.minimum(1, 1.15 / (1 + ((x - at[0]) ** 2 + (y - at[1]) ** 2) / reach**2))


def dish(lens, at, deep, bend, least, most):
    """A reflector facing straight ahead: its lowest point `deep` behind the glass at `at`, between `least` and `most` behind it."""
    apex = lens.behind(*at, deep)
    f = lens.front

    def floor(x, y):
        z = apex + f * (bend[0] * (x - at[0]) ** 2 + bend[1] * (y - at[1]) ** 2)
        glass = lens.z(x, y)
        return np.clip(z, glass - most, glass - least) if f > 0 else np.clip(z, glass + least, glass + most)

    return floor


def bulb(lamp, part, at, floor, r, length, glow=1.0, white=0.0, glass=1.0, hole=0.35):
    """A plain bulb out of its hole in the reflector."""
    z = float(floor(np.array(at[0]), np.array(at[1])))
    foot = (*at, z)
    lamp.turned(part, foot, [(2 * r, -0.001, 0.9), (1.8 * r, 0.002, 0.9), (1.7 * r, 0.0024, hole), (1.2 * r, 0.001, hole)], 0.6 * glow, 0.6 * white)
    lamp.turned(part, foot, [(1.2 * r, 0, hole), (1.2 * r, 0.25 * length, 0.75), (r, 0.27 * length, hole)], 0.6 * glow, 0.6 * white)
    lamp.turned(part, foot, [(r, 0.27 * length, glass), (r, 0.8 * length, glass), (0.72 * r, 0.95 * length, glass), (0, length, glass)], glow, white)


def glass(tris, normals, pitch, level=False):
    """Rows of a lens whose moulded ribs lie `pitch` apart, upright or `level` (6 mm in the materials' own UVs)."""
    p = tris.reshape(-1, 3)
    r = shared.rows(p, normals.reshape(-1, 3), [1, 1, 1])
    r[:, 6], r[:, 7] = (p[:, 1], p[:, 0]) if level else (p[:, 0], p[:, 1])  # straight across the car: they stay even over big triangles
    r[:, 6:8] *= 0.006 / pitch
    return r.reshape(-1, 3, 13)


def tinted(rows, color):
    out = rows.copy()
    out[:, :, 8:11] = color
    return out


def shown(rows):
    """Without the glass's own rolled edge, down in the seal: a mirror there would draw a white line round the lamp."""
    return rows[abs(rows[:, :, 5]).mean(1) > 0.1]


def split(rows, outline):
    """[outside, inside] an outline; only the triangles it crosses are cut."""
    outline = shared.anticlockwise(np.array(outline, float))
    mid = rows[:, :, :2].mean(1)
    size = np.linalg.norm(rows[:, :, :2] - mid[:, None], axis=2).max(1)
    d = signed(mid, outline)
    out, within = shared.cut(rows[abs(d) <= size], outline, FLAT)
    return np.concatenate([rows[d < -size], out]), np.concatenate([rows[d > size], within])


def cover(source, front, *names):
    """The outer skin of the source's lenses (left side), welded smooth."""
    t = np.concatenate([t for n, m, t in source if m in names])
    t = t[(t[:, :, 0].min(1) > 0.3)]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    ok = np.linalg.norm(n, axis=1) > 1e-13
    t, n = t[ok], n[ok]
    lo, hi = t.reshape(-1, 3).min(0) - 0.01, t.reshape(-1, 3).max(0) + 0.01
    xs, ys, z = raster(t, ((lo[0], hi[0]), (lo[1], hi[1])), front)
    mid = t.mean(1)
    seen = z[np.clip(np.searchsorted(ys, mid[:, 1]), 0, len(ys) - 1), np.clip(np.searchsorted(xs, mid[:, 0]), 0, len(xs) - 1)]
    slope = np.linalg.norm(n[:, :2], axis=1) / np.maximum(abs(n[:, 2]), 1e-12)
    keep = ~((seen - mid[:, 2]) * front > 0.003 + 2 * CELL * slope)  # not the inner skin
    t, n = t[keep], n[keep]
    n *= np.sign(n[:, 2] * front + 1e-15)[:, None]
    return t, smooth(t, n)


# ---- front ----------------------------------------------------------------------------------------------------------

HEAD = np.array([[0.323, 0.543], [0.336, 0.5285], [0.36, 0.5265], [0.6, 0.535], [0.675, 0.5435], [0.6825, 0.6705], [0.655, 0.671], [0.36, 0.669], [0.341, 0.667], [0.3365, 0.655]])
CORNER = np.array([[0.677, 0.545], [0.7, 0.5495], [0.73, 0.556], [0.77, 0.561], [0.806, 0.5665], [0.7955, 0.6], [0.782, 0.632], [0.771, 0.649], [0.757, 0.659], [0.73, 0.6645], [0.6845, 0.6695]])


def head(source):
    t, n = cover(source, 1, 'Glass.004')
    lens = Lens(t, 1)
    lamp = Insides(lens)
    mid, bowl = (0.497, 0.6), oval((0.494, 0.6), 0.117, 0.0445, 2.9)

    # From the rubber seal over the glass's edge and the ribbed frame down to the silver surround and the oval's lip.
    window = [(-0.004, 0.012, SEAL), (0, 0.004, SEAL), (0.004, 0.0025, SEAL), (0.0046, 0.0015, EDGE), (0.0075, 0.0015, 0.7), (0.009, 0.005, 0.45), (0.0165, 0.0065, 0.65), (0.018, 0.0105, 0.4)]
    lamp.rim('headbowl', HEAD, mid, window)
    ring = around(HEAD, 0.008)
    outer = inset(ring, np.array(mid), HEAD, 0.018)
    inner = inset(ring, np.array(mid), bowl, 0.0)
    apart = np.linalg.norm(outer - inner, axis=1)[:, None]
    rows, shades = [], []
    for s, deep, shade in ((0, 0.0105, 0.55), (0.25, 0.017, 0.6), (0.55, 0.021, 0.65), (0.85, 0.019, 0.75), (0.95, 0.0165, 1), (1, 0.0165, 1)):
        q = outer + (inner - outer) * s
        rows.append(np.column_stack([q, lens.behind(q[:, 0], q[:, 1], 0.0105 + (deep - 0.0105) * np.minimum(1, apart[:, 0] / 0.02))]))
        shades.append(np.full(len(q), shade))
    lamp.grid('headbowl', np.array(rows), np.array(shades))

    floor = dish(lens, (0.5, 0.602), 0.08, (3.4, 13), 0.024, 0.098)
    light = (0.503, 0.602), 0.045
    lip = lambda x, y: rows[-1][np.linalg.norm(rows[-1][:, None, :2] - np.stack([x, y], -1), axis=2).argmin(0), 2]
    lamp.rim('headbowl', inner, mid, [(0, lip, 1), (0.0008, lambda x, y: lip(x, y) - 0.003, 0.5), (0.0015, floor, 0.5)], glow=0.04)
    lamp.facets('headbowl', oval((0.494, 0.6), 0.1155, 0.043, 2.9), floor, np.array([0.0108, 0.043]), 0.6, light, 0.5, spread=(0.25, 1), dim=0.6, tilt=0.12)
    # The bulb in its round glare cap, and the side light low beside it.
    foot = (0.506, 0.603, float(floor(np.array(0.506), np.array(0.603))))
    lamp.turned('headbowl', foot, [(0.017, -0.001, 0.8), (0.0155, 0.004, 0.9), (0.012, 0.0045, 0.05), (0.0075, 0.002, 0.03)])
    lamp.turned('headbowl', foot, [(0.0065, 0, 0.6), (0.0065, 0.036, 1)], 1)
    lamp.turned('headbowl', foot, [(0.0145, 0.032, 0.3), (0.0165, 0.034, 0.9), (0.0165, 0.044, 1), (0.0145, 0.0475, 1), (0.008, 0.0495, 1), (0, 0.05, 1)], 0.12, n=24)
    side = (0.462, 0.5725)
    base = float(lens.behind(np.array(side[0]), np.array(side[1]), 0.05))
    lamp.turned('headbowl', (*side, base), [(0.0095, -0.03, 0.5), (0.0095, 0.006, 0.9), (0.0085, 0.0075, 1), (0.007, 0.006, 0.3), (0.0055, -0.004, 0.05)])
    lamp.turned('headbowl', (*side, base), [(0.0045, -0.004, 0.8), (0.0045, 0.002, 1), (0, 0.005, 1)], 0.6)
    # Lines moulded in the glass: round its clear middle, and two level ones across.
    pane = inset(around(HEAD, 0.012), np.array(mid), HEAD, 0.017)
    lamp.rim('headbowl', pane, mid, [(-0.0007, 0.0022, 0.7), (0.0002, 0.001, 1), (0.0011, 0.0022, 0.6)])
    for y in (0.622, 0.578):
        x = np.linspace(*[f(pane[abs(pane[:, 1] - y) < 0.012][:, 0]) for f in (np.min, np.max)], 40)
        q = np.array([np.column_stack([x, np.full(40, y + d), lens.behind(x, np.full(40, y + d), b)]) for d, b in ((0.0005, 0.002), (0, 0.001), (-0.0005, 0.002))])
        lamp.grid('headbowl', q, 0.8, closed=False)
    out = lamp.rows()

    # The indicator: a dish of its own behind amber glass.
    lamp = Insides(lens)
    mid = (0.735, 0.606)
    floor = dish(lens, (0.728, 0.604), 0.034, (6, 10), 0.007, 0.05)
    profile = [(-0.004, 0.012, SEAL), (0, 0.004, SEAL), (0.0022, 0.0025, SEAL), (0.0028, 0.0015, EDGE), (0.0065, 0.0018, 0.8), (0.0078, 0.005, 0.5), (0.0084, floor, 0.4)]
    ring = lamp.rim('tailbowl', CORNER, mid, profile)
    lamp.rim('tailbowl', ring, mid, [(0, floor, 0.9)] + [(o, floor, 1) for o in (0.008, 0.016, 0.024, 0.032)] + [(0.04, floor, 1)])
    bulb(lamp, 'tailbowl', (0.728, 0.604), floor, 0.0085, 0.024, 0)
    for k, v in lamp.rows(0.3).items():
        out.setdefault(k, []).extend(v)

    whole = glass(t, n, 0.0036)
    rest, amber = split(whole, [[0.676, 0.5], [0.85, 0.5], [0.85, 0.7], [0.6845, 0.7]])
    ribbed, clear = split(rest, inset(around(HEAD, 0.012), np.array((0.497, 0.6)), HEAD, 0.017))
    clear[:, :, 6] = 0.003  # the middle of the glass is plain: all on the back of one rib
    out['lampfilter'] = [tinted(amber, AMBER), tinted(ribbed, CLEAR), tinted(clear, CLEAR)]
    out['lampflutes'] = [shown(r) for r in (ribbed, clear, amber)]
    return out


# ---- rear -----------------------------------------------------------------------------------------------------------

RED_ROOM = np.array([[0.4615, 0.7595], [0.55, 0.763], [0.702, 0.7685], [0.7245, 0.7718], [0.7245, 0.802], [0.71, 0.8745], [0.528, 0.8745]])
CLEAR_ROOM = np.array([[0.53, 0.8785], [0.63, 0.8785], [0.6245, 0.9], [0.611, 0.9245], [0.5965, 0.9335], [0.5615, 0.9335]])
AMBER_ROOM = np.array([[0.5625, 0.937], [0.5975, 0.937], [0.614, 0.927], [0.628, 0.902], [0.634, 0.8785], [0.694, 0.8785], [0.671, 0.93], [0.653, 0.969], [0.629, 0.996], [0.602, 1.004]])
FLUTE = np.array([0.0052, 0.0185])
PRISMS = np.array([[0.487, 0.775], [0.534, 0.776], [0.568, 0.863], [0.52, 0.863]])


def frame(shade):
    """The edge of a room behind the glass: no black line, the photos show it a little lighter than the room."""
    return [(-0.0015, 0.014, 0.4 * shade), (0, 0.005, 0.6 * shade), (0.0014, 0.003, shade), (0.0034, 0.003, shade), (0.0044, 0.006, 0.4 * shade)]


def tail(source):
    t, n = cover(source, -1, 'Glass.002', 'Glass.005', 'Glass.006')
    lens = Lens(t, -1)
    lamp = Insides(lens)

    # Red: the tail and stop light in a wide dish that runs on into the wing, and the reflector's prisms close under the glass inboard.
    at, mid = (0.652, 0.81), np.array((0.612, 0.806))
    floor = dish(lens, at, 0.04, (2.2, 7), 0.01, 0.045)
    lamp.rim('brakebowl', RED_ROOM, mid, frame(0.17), glow=0.03)
    ring = lamp.rim('brakebowl', RED_ROOM, mid, [(0.0044, 0.006, 0.16), (0.005, floor, 0.16)], glow=0.03, matt=True)
    lamp.bowl('brakebowl', ring, floor, at, (0.045, 0.026), 0.18, 0.85, 0.03)
    lamp.speck(0.585, 0.772, 0.0045)
    a, b = np.meshgrid(np.linspace(0, 1, 11), np.linspace(0, 1, 21))
    q = (PRISMS[0] * (1 - a[..., None]) + PRISMS[1] * a[..., None]) * (1 - b[..., None]) + (PRISMS[3] * (1 - a[..., None]) + PRISMS[2] * a[..., None]) * b[..., None]
    i, j = np.meshgrid(np.arange(11), np.arange(21))
    edge = (i == 0) | (i == 10) | (j == 0) | (j == 20)
    prism = (i + j) % 2
    z = lens.behind(q[..., 0], q[..., 1], np.where(edge, 0.008, 0.004 + 0.0004 * prism))
    lamp.grid('brakebowl', np.concatenate([q, z[..., None]], 2), np.where(edge, 0.25, 0.68 - 0.08 * prism), 0.02, closed=False)

    # Clear: the reversing light, upright flutes, darker inboard; amber above it round to the red border: the indicator.
    mid, at = (0.592, 0.905), (0.597, 0.904)
    floor = dish(lens, at, 0.034, (7, 14), 0.01, 0.045)
    lamp.rim('tailbowl', CLEAR_ROOM, mid, frame(0.45) + [(0.005, floor, 0.3)])
    lamp.facets('tailbowl', inset(around(CLEAR_ROOM, 0.02), np.array(mid), CLEAR_ROOM, 0.003), floor, FLUTE, 0.95, (at, 0.03), 0, 1, spread=(0.12, 1), dim=0.45, tilt=0.12)
    mid, at = (0.637, 0.935), (0.638, 0.925)
    floor = dish(lens, at, 0.028, (4, 4), 0.01, 0.032)
    lamp.rim('tailbowl', AMBER_ROOM, mid, frame(0.9))
    ring = lamp.rim('tailbowl', AMBER_ROOM, mid, [(0.0044, 0.006, 0.4), (0.005, floor, 0.4)], matt=True)
    lamp.bowl('tailbowl', ring, floor, at, (0.04, 0.022), 0.4)

    # The smooth red border round the top and the side, over a shallow step.
    outer = np.array([[0.603, 1.0085], [0.6165, 1.0285], [0.63, 1.026], [0.654, 1.016], [0.672, 0.996], [0.694, 0.962], [0.716, 0.925], [0.736, 0.888], [0.75, 0.853], [0.7575, 0.82], [0.758, 0.803], [0.753, 0.789], [0.743, 0.779], [0.726, 0.7722]])
    inner = np.array([[0.603, 1.0065], [0.609, 1.004], [0.631, 0.998], [0.655, 0.971], [0.673, 0.932], [0.6965, 0.8785], [0.71, 0.8745], [0.7175, 0.84], [0.7245, 0.802], [0.7245, 0.7725]])
    even = lambda path, k: np.stack([np.interp(np.linspace(0, 1, k), np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))] / np.linalg.norm(np.diff(path, axis=0), axis=1).sum(), path[:, c]) for c in (0, 1)], 1)
    a, b = even(outer, 56), even(inner, 56)
    rows, shades = [], []
    for s, deep, shade in ((-0.045, 0.006, SEAL), (-0.02, 0.003, 0.12), (0.0, 0.002, 0.18), (0.1, 0.007, 0.19), (0.4, 0.0115, 0.22), (0.8, 0.0115, 0.19), (1, 0.005, 0.17)):
        q = a + (b - a) * s
        rows.append(np.column_stack([q, lens.behind(q[:, 0], q[:, 1], deep)]))
        shades.append(np.full(56, shade))
    lamp.grid('brakebowl', np.array(rows), np.array(shades), 0.012, closed=False)
    out = lamp.rows(0.3)

    whole = glass(t, n, 0.0055, level=True)
    rest, red = split(whole, [[0.40, 0.70], [0.7245, 0.70], [0.7245, 0.802], [0.71, 0.8765], [0.5, 0.8765]])  # the ribs end where the glass turns
    rest, clear = split(rest, CLEAR_ROOM + [[-0.02, -0.002], [0.003, -0.002], [0.003, 0], [0.002, 0.001], [0.001, 0.002], [-0.02, 0.002]])
    border, amber = split(rest, [[0.62, 0.8765], [0.6955, 0.8765], [0.672, 0.931], [0.654, 0.97], [0.63, 0.997], [0.6075, 1.0035], [0.5675, 0.9335]])  # a red strip is left along the boot lid
    plain = border.copy()
    plain[:, :, 6] = 0.003
    out['lampfilter'] = [tinted(red, RED), tinted(amber, AMBER), tinted(plain, BORDER)]
    out['lampflutes'] = [shown(r) for r in (red, clear, amber)]
    out['lampgloss'] = [shown(plain)]
    return out


def boot(source):
    """The lamp on the boot lid beside it: plain glass, dark red over one dish with a clear strip across the top; a black housing down to the lid."""
    t, n = cover(source, -1, 'boot_lamp')
    lens = Lens(t, -1)
    lamp = Insides(lens)
    mid = BOOT.mean(0)
    k = (0.8785 - BOOT[0, 1]) / (BOOT[3, 1] - BOOT[0, 1])  # level with the main lamp's
    low = np.array([BOOT[0], BOOT[1], BOOT[1] + (BOOT[2] - BOOT[1]) * k, BOOT[0] + (BOOT[3] - BOOT[0]) * k])
    top = np.array([low[3], low[2], BOOT[2], BOOT[3]])
    lamp.rim('brakebowl', BOOT, mid, [(0, 0.048, SEAL), (0.0003, 0.007, SEAL)])
    y = np.linspace(0, 1, 12)[:, None]
    side = BOOT[1] + (BOOT[2] - BOOT[1]) * y  # black over the gap to the main lamp
    q = np.array([np.column_stack([side[:, 0] + d, side[:, 1], lens.z(side[:, 0] - 0.004, side[:, 1]) + deep]) for d, deep in ((-0.001, 0.007), (0.012, 0.009))])
    lamp.grid('brakebowl', q, SEAL, closed=False)
    lamp.speck(q[1, 0, 0] - 0.007, q[1, 0, 1] + 0.006, 0.0105)
    # Red: the tail and stop light. Clear over it, in upright flutes: no light of its own here.
    mid = low.mean(0)
    room, at = mid + (low - mid) * 0.985, mid + (-0.004, 0.006)
    floor = dish(lens, at, 0.027, (3, 3), 0.01, 0.03)
    lamp.rim('brakebowl', room, mid, frame(0.2), glow=0.05)
    ring = lamp.rim('brakebowl', room, mid, [(0.0044, 0.006, 0.17), (0.0085, 0.007, 0.17), (0.0095, floor, 0.17)], glow=0.08, matt=True)
    lamp.bowl('brakebowl', ring, floor, at, (0.03, 0.022), 0.19, 0.85, 0.1)
    mid = top.mean(0)
    room = mid + (top - mid) * 0.985
    floor = dish(lens, mid, 0.013, (1, 4), 0.009, 0.018)
    lamp.rim('tailbowl', room, mid, frame(0.45) + [(0.005, floor, 0.3)])
    lamp.facets('tailbowl', mid + (room - mid) * 0.95, floor, FLUTE, 0.9, (mid, 0.04), 0, 0, seed=7, spread=(0.2, 1), dim=0.6, tilt=0.12)
    out = lamp.rows(0.3)
    whole = glass(t, n, 0.0055, level=True)
    whole[:, :, 6] = 0.003
    clear, red = split(whole, [[0.2, 0.7], [0.7, 0.7], [0.7, 0.8785], [0.2, 0.8785]])
    out['lampfilter'], out['lampgloss'] = [tinted(red, RED), tinted(clear, CLEAR)], [shown(whole)]
    return out


def right_front(rows):
    """The source's right front wing lies up to 4.5 mm inside the left one: the mirrored indicator would poke through it."""
    front = rows[:, 2] > 1.3
    rows[front, 0] += 0.0045 * np.clip((-rows[front, 0] - 0.62) / 0.1, 0, 1)


def main(settings, path):
    global BOOT
    g, binary = load_glb(path)
    names = {'Glass.002', 'Glass.004', 'Glass.005', 'Glass.006', 'boot_lamp'}
    source = [p for p in primitives(g, binary) if p[1] in names]
    BOOT = np.array(json.load(open(settings, encoding='utf-8'))['bootLamp'], float)
    parts = {}
    for lamp in (head(source), tail(source), boot(source)):
        for name, sets in lamp.items():
            parts.setdefault(name, []).extend(sets)
    order = ('headbowl', 'tailbowl', 'brakebowl', 'lampfilter', 'lampflutes', 'lampgloss')  # the reflections last: they are added on top
    shared.append(json.load(open(settings, encoding='utf-8'))['output'], {k: shared.facing(parts[k]) for k in order}, right_front)


if __name__ == '__main__':
    main(*sys.argv[1:3])
