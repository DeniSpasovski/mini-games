"""
The insides and the glass of the Subaru 22B's lamps, after photos of the real car: head lamps (main and corner unit), round
fog lamps in the front bumper and tail lamps. Everything is modelled at its real depth behind the glass, with its shade
(how open each point is to the outside) in the vertex colours, because the game has no ambient occlusion on cars.

    python scripts/car-model/subie-22b/lamps.py <model.source.json> <oriented.glb>     (after cabin.mjs, which keeps no colours; before park-lods.mjs)

Needs numpy, scipy. Appends to the built GLB, both sides in each part (cars/shared/part-materials.ts): `headbowl` / `fogbowl`,
`tailbowl` / `brakebowl` (attributes as in glb-tail-lamp.py), the red filter `tailred` and all the glass, `lampflutes`.
"""
import importlib.util
import json
import os
import struct
import sys

import numpy as np
from scipy.interpolate import RegularGridInterpolator

import kit

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('tail_lamp', os.path.join(HERE, '..', 'glb-tail-lamp.py'))
shared = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)
unit = shared.unit

TILE = 0.006  # pitch of the material's flutes (`lensRibs` in part-materials.ts), in metres of UV
CREASE = np.cos(np.radians(38))
FAR_CLEAR, FAR_RED = [0.58, 0.6, 0.63], [0.35, 0.01, 0.01]  # COLOR_0 of the glass: how the lamp looks from afar, for park-lods.mjs
SEAL, EDGE = 0.045, 0.5  # shades of the rubber round a lamp and of its glass's own edge


class Part:
    """Grids of one lamp: points, colour, share of the bulb's light, share of the reversing bulb's."""

    def __init__(self, front):
        self.front, self.grids = front, []

    def add(self, name, points, color, glow=0.0, white=0.0, closed=False):
        points = np.asarray(points, float)
        shape = points.shape[:2]
        color = np.asarray(color, float)
        if color.ndim < 3:
            color = np.broadcast_to(color.reshape(1, 1, -1), (*shape, 3))
        wide = lambda a: np.broadcast_to(np.asarray(a, float), shape)
        self.grids.append((name, points, np.array(color), wide(glow), wide(white), closed))

    def openness(self, lens):
        """Share of the outside each point sees: the horizon round it over the lamp's own relief."""
        flat = [kit.grid(g[1]) for g in self.grids]
        v = np.vstack([p for p, _ in flat])
        starts = np.cumsum([0] + [len(p) for p, _ in flat[:-1]])
        f = np.vstack([q + n for (_, q), n in zip(flat, starts)])
        lo, hi = v.min(0) - 0.03, v.max(0) + 0.03
        xs, ys = np.arange(lo[0], hi[0], 0.0025), np.arange(lo[1], hi[1], 0.0025)
        z = kit.depth_map(v, f, xs, ys, self.front)
        z = np.where(np.isnan(z), lens(*np.meshgrid(xs, ys)), z)
        high = RegularGridInterpolator((ys, xs), z, bounds_error=False, fill_value=None)
        total = np.zeros(len(v))
        for a in np.linspace(0, 2 * np.pi, 16, endpoint=False):
            slope = np.zeros(len(v))
            for s in np.linspace(0.004, 0.075, 15):
                there = high(np.c_[v[:, 1] + s * np.sin(a), v[:, 0] + s * np.cos(a)])
                slope = np.maximum(slope, (there - v[:, 2]) * self.front / s)
            total += 1 / (1 + slope**2)
        return [o.reshape(g[1].shape[:2]) for o, g in zip(np.split(total / 16, starts[1:]), self.grids)]

    def triangles(self, place, lens, dim, flutes):
        """{part: corner rows}, through `place` (model space), shaded; `dim` = the shade of a point that sees nothing outside, `flutes` = pitch of the glass's."""
        out = {}
        for (name, p, color, glow, white, closed), sky in zip(self.grids, self.openness(lens)):
            v, f = kit.grid(place(p))
            n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
            keep = np.linalg.norm(n, axis=1) > 1e-12
            f, n = f[keep], n[keep]
            turned = (n * (v[f].mean(1) - v.mean(0))).sum() < 0 if closed else n[:, 2].sum() * self.front < 0
            if turned:
                f, n = f[:, ::-1], -n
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
            shade = (dim + (1 - dim) * sky**1.6)[..., None]
            tint = (color * shade).reshape(-1, 3)
            r = shared.rows(v[f].reshape(-1, 3), unit(corner).reshape(-1, 3), tint[f].reshape(-1, 3), glow.reshape(-1)[f].ravel(), white.reshape(-1)[f].ravel())
            r[:, 6:8] = p.reshape(-1, 3)[f.ravel(), :2] * TILE / flutes  # what shows through the fluted glass is drawn out in strips
            out.setdefault(name, []).append(r.reshape(-1, 3, 13))
        return out


def cell(x0, x1, low, high, edge, rows, cols):
    """A grid over x0..x1 and low(x)..high(x) with lines at the offsets `edge` from its border: x, y, distance to the border."""
    edge = np.array(edge)
    mid = lambda a, b, n: np.linspace(a, b, n)[1:-1]
    x = np.r_[x0 + edge, mid(x0 + edge[-1], x1 - edge[-1], cols), (x1 - edge)[::-1]]
    height = high(x) - low(x)
    fit = np.minimum(1, 0.46 * height / edge[-1])
    down = edge[:, None] * fit
    inner = np.linspace(0, 1, rows)[1:-1, None]
    top, bottom = down[-1], height - down[-1]
    y = np.concatenate([down, top + (bottom - top) * inner, (height - down)[::-1]])
    x = np.broadcast_to(x, y.shape)
    rim = np.minimum(np.minimum(x - x0, x1 - x), np.minimum(y, height - y) / np.maximum(fit, 1e-6))
    return x, high(x) - y, rim


def soft(a, b, over):
    """The lower of two heights, rounded where they meet."""
    h = np.clip(0.5 + 0.5 * (b - a) / over, 0, 1)
    return b + (a - b) * h - over * h * (1 - h)


def near(x, y, at, reach):
    return np.minimum(1, 1.15 / (1 + ((x - at[0]) ** 2 + (y - at[1]) ** 2) / reach**2))


def turned(at, front, profile, n=20):
    """A turned piece on an axis straight ahead: `profile` = [(radius, metres ahead, shade)]."""
    a = np.linspace(0, 2 * np.pi, n + 1)
    p = np.array([np.stack([at[0] + r * np.cos(a), at[1] + r * np.sin(a), np.full_like(a, at[2] + front * z)], -1) for r, z, _ in profile])
    return p, np.array([np.broadcast_to(np.asarray(c, float), (n + 1, 3)) for _, _, c in profile])


def bulb(part, name, at, r, length, bend, glass=(1.2, 1.2, 1.2), glow=1.0, white=0.0, tip=True):
    """A halogen bulb out of its hole in the reflector: a dark collar, the metal foot, the glass and its blacked-out tip.
    `bend` = the reflector's own curve (z = bend r^2), which the collar stands clear of."""
    f, up = part.front, bend * (2.1 * r) ** 2
    p, c = turned(at, f, [(2.1 * r, up - 0.001, [0.8] * 3), (1.9 * r, up + 0.0016, [0.8] * 3), (1.7 * r, up + 0.0014, [0.06] * 3), (1.3 * r, 0.001, [0.02] * 3)])
    lit = lambda share: (share * glow, min(1, 4 * share) * white)  # the metal round it is lit too
    part.add(name, p, c, *lit(0.12))
    p, c = turned(at, f, [(1.3 * r, 0, [0.35] * 3), (1.3 * r, 0.22 * length, [0.75] * 3), (1.2 * r, 0.25 * length, [0.8] * 3), (r, 0.25 * length, [0.3] * 3)])
    part.add(name, p, c, *lit(0.35), closed=True)
    end = 0.74 if tip else 0.86
    p, c = turned(at, f, [(r, 0.25 * length, np.array(glass) * 0.6), (r, 0.4 * length, glass), (r, end * length, glass)] + ([] if tip else [(0.94 * r, 0.9 * length, glass), (0.76 * r, 0.95 * length, glass), (0.42 * r, 0.985 * length, glass), (0, length, glass)]))
    part.add(name, p, c, glow, white, closed=True)
    if tip:
        p, c = turned(at, f, [(1.04 * r, end * length, [0.3] * 3), (1.04 * r, 0.93 * length, [0.22] * 3), (0.75 * r, 0.99 * length, [0.3] * 3), (0, length, [0.35] * 3)])
        part.add(name, p, c, *lit(0.6), closed=True)


def relief(lens, x, y, rim, profile, floor):
    """Points and base shades of a cell: its border `profile` = [(offset, metres behind the glass, shade)], then the floor (z)."""
    off, deep, shade = map(np.array, zip(*profile))
    glass = lens.z(x, y)
    edge = glass - lens.front * np.interp(rim, off, deep)
    inside = rim > off[-1] + 1e-6
    return np.stack([x, y, np.where(inside, floor(x, y), edge)], -1), np.where(inside, 1, np.interp(rim, off, shade)), inside


def cover(obj, lens, gaps=()):
    """The lamp's own glass (left side) as corners: xyz, smooth normals; cut open at the `gaps` (x)."""
    _, v, f = obj
    key = np.unique(np.round(v, 5), axis=0, return_inverse=True)[1].ravel()
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    keep = (v[f][:, :, 0].min(1) > 0) & (np.linalg.norm(n, axis=1) > 1e-12)
    f, n = f[keep], n[keep]
    n *= np.sign(n[:, 2] * lens.front + 1e-9)[:, None]
    total = np.zeros((key.max() + 1, 3))
    for k in range(3):
        np.add.at(total, key[f[:, k]], n)
    c = np.concatenate([v[f], unit(total)[key[f]]], 2)
    for a, b in gaps:
        left, right = shared.split(c, c[:, :, 0] - a)
        c = np.concatenate([left, shared.split(right, right[:, :, 0] - b)[1]])
    return c


def glass(corners, place, pitch=0.0042):
    """Rows of a cover whose moulded flutes stand upright, `pitch` apart, round the corner too."""
    c = corners.copy()
    p, n = c[:, :, :3].reshape(-1, 3), c[:, :, 3:6].reshape(-1, 3)
    xs = np.linspace(p[:, 0].min(), p[:, 0].max(), 60)
    zs = np.array([p[np.argsort(abs(p[:, 0] - x))[:24], 2].mean() for x in xs])
    along = np.r_[0, np.cumsum(np.hypot(np.diff(xs), np.diff(zs)))]
    r = shared.rows(place(p), n, FAR_CLEAR)
    r[:, 6] = np.interp(p[:, 0], xs, along) * TILE / pitch
    r[:, 7] = p[:, 1] * TILE / pitch
    return r.reshape(-1, 3, 13)


# ---- head lamps -----------------------------------------------------------------------------------------------------

SPLIT = 0.633  # between the main unit and the corner unit


def head(cover_, place):
    lens = kit.Lens(cover_, 1, 0.34, 0.812)
    part = Part(1)
    rim = [(0, 0.0045, SEAL), (0.0026, 0.0035, SEAL), (0.0031, 0.002, EDGE), (0.0062, 0.0018, EDGE + 0.15), (0.0072, 0.004, 0.35), (0.0076, 0.008, 0.2)]
    bulbs = []
    for x0, x1, cx, cy, kx, ky, deep, reach, size in (
        (lens.x[0] + 0.001, SPLIT - 0.0012, 0.528, 0.583, 5.2, 11.5, 0.074, 0.03, (0.0098, 0.046)),
        (SPLIT + 0.0012, lens.x[1] - 0.001, 0.712, 0.585, 11, 12, 0.056, 0.02, (0.0066, 0.03)),
    ):
        apex = float(lens.z(np.array(cx), np.array(cy))) - deep

        def floor(x, y):
            """The reflector: a dish facing straight ahead in upright facets, flattening out 11 mm behind the glass."""
            facet = (x - cx) / 0.023
            turn = facet - np.round(facet)
            z = apex + kx * (x - cx) ** 2 + ky * (y - cy) ** 2 + 0.0016 * turn * np.where(np.round(facet) % 2, 1, -1) * (abs(facet) > 0.5)
            return soft(z, lens.z(x, y) - 0.011, 0.012)

        x, y, d = cell(x0, x1, lens.low, lens.high, [r[0] for r in rim] + [0.0082], 17, int((x1 - x0) / 0.0052))
        p, shade, inside = relief(lens, x, y, d, rim, floor)
        glow = np.where(inside, 0.17 * near(x, y, (cx, cy), reach), 0.01)
        part.add('headbowl', p, (shade * np.where(inside, 0.4, 1))[..., None] * [1, 1, 1], glow)
        bulb(part, 'headbowl', (cx, cy, apex + 0.0005), *size, ky)
        bulbs.append(place(np.array([[cx, cy, apex + size[1] * 0.5]]))[0].round(3).tolist())
    print('headBulbs', bulbs)
    out = part.triangles(place, lens.z, 0.1, 0.0042)
    out['lampflutes'] = [glass(cover(cover_, lens, [(SPLIT - 0.0014, SPLIT + 0.0014)]), place)]
    return out


# ---- fog lamps ------------------------------------------------------------------------------------------------------


def fog(place, front):
    """A round lamp with a black bezel in the bumper's round opening, leaning with the bumper's face and a little proud of it, its bulb straight ahead."""
    x, y, r = kit.FOG
    plane = kit.fog_plane(front)
    z = float(plane(x, y))

    def lean(p):
        """Everything out at the rim leans with the bumper; the middle of the reflector does not."""
        off = np.hypot(p[..., 0] - x, p[..., 1] - y) / r
        p[..., 2] += (plane(p[..., 0], p[..., 1]) - z) * kit.step(off, 0.25, 0.85)
        return p

    part = Part(1)
    k = 0.054 / 0.062**2
    dish = [(q, -0.062 + k * q * q, [1] * 3) for q in np.r_[np.linspace(0.062, 0.02, 9), 0.012]]
    s = r / 0.078
    ring = [(0.0775, -0.014, 0.03), (0.0775, 0.001, 0.05), (0.0765, 0.0035, 0.07), (0.0735, 0.0045, 0.07), (0.0705, 0.0035, 0.06), (0.0695, 0.001, 0.04)]
    ring += [(0.0693, 0, EDGE), (0.0665, 0.0002, EDGE + 0.15), (0.0655, -0.003, 0.3), (0.0625, -0.0075, 0.5)]
    p, c = turned((x, y, z), 1, [(a * s, b, [q] * 3) for a, b, q in ring] + [(a * s, b, [0.75] * 3) for a, b, _ in dish], 48)
    p = lean(p)
    flat = np.hypot(p[..., 0] - x, p[..., 1] - y)
    part.add('fogbowl', p, c, np.where(flat < 0.0626 * s, 0.55 * near(p[..., 0], p[..., 1], (x, y), 0.034), 0))
    bulb(part, 'fogbowl', (x, y, z - 0.061), 0.0075, 0.036, k)
    print('fog lamp', place(np.array([[x, y, z]]))[0].round(3).tolist())
    out = part.triangles(place, plane, 0.12, 0.006)
    # its glass: a shallow dome
    a = np.linspace(0, 2 * np.pi, 49)
    rings = [(q, 0.0085 * (1 - (q / 0.0692) ** 2)) for q in (0.0692, 0.06, 0.045, 0.025, 0)]
    dome = np.array([np.stack([x + q * s * np.cos(a), y + q * s * np.sin(a), plane(x + q * s * np.cos(a), y + q * s * np.sin(a)) + h], -1) for q, h in rings])
    tilt = np.array([plane(x - 1, y) - z, plane(x, y - 1) - z])  # minus the plane's slopes
    bow = np.array([np.stack([tilt[0] + 0.25 * q / 0.0692 * np.cos(a), tilt[1] + 0.25 * q / 0.0692 * np.sin(a), np.ones_like(a)], -1) for q, _ in rings])
    v, f = kit.grid(dome)
    if np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])[:, 2].sum() < 0:
        f = f[:, ::-1]
    corners = np.concatenate([v[f], unit(bow.reshape(-1, 3))[f]], 2)
    out['lampflutes'] = [glass(corners, place, 0.006)]
    return out


# ---- tail lamps -----------------------------------------------------------------------------------------------------


def tail(cover_, place):
    lens = kit.Lens(cover_, -1, 0.36, 0.83)
    part = Part(-1)
    seam = lambda x: np.maximum(kit.SEAM(np.clip(x, 0.3, 0.83)), lens.low(x) + 0.0002)
    x0, x1, wall = lens.x[0] + 0.001, lens.x[1] - 0.001, 0.722
    z = lambda x, y: float(lens.z(np.array(x), np.array(y)))

    def dish(cx, cy, kx, ky, deep, least=0.009):
        apex = z(cx, cy) + deep
        return apex, lambda x, y: np.minimum(-soft(kx * (x - cx) ** 2 + ky * (y - cy) ** 2 - apex, -lens.z(x, y) - least, 0.01), lens.z(x, y) + 0.054)

    def room(name, a, b, low, high, rim, floor, rows, cols, tint=1.0, light=None, reach=0.04, share=0.0, white=0.0):
        x, y, d = cell(a, b, low, high, [r[0] for r in rim] + [rim[-1][0] + 0.0008], rows, cols)
        p, shade, inside = relief(lens, x, y, d, rim, floor)
        fall = near(x, y, light, reach) * inside if light else 0 * x
        part.add(name, p, (shade * np.where(inside, tint, 1))[..., None] * [1, 1, 1], share * fall, white * fall)

    # the red half: the wide stop / tail chamber and the outer one round the corner, a rib between them
    red = [(0, 0.004, SEAL), (0.0028, 0.003, SEAL), (0.0033, 0.0022, 0.4), (0.0055, 0.0022, 0.5), (0.0065, 0.004, 0.4), (0.0069, 0.008, 0.25)]
    apex, floor = dish(0.56, 0.752, 1.9, 11, 0.05)
    fold = lambda x, y: floor(x, y) + 0.0022 * abs(((x - 0.56) / 0.026) % 1 - 0.5)
    room('brakebowl', x0, wall - 0.0008, seam, lens.high, red, fold, 15, 58, 0.5, (0.56, 0.752), 0.042, 0.55)
    bulb(part, 'brakebowl', (0.56, 0.752, apex - 0.0005), 0.009, 0.034, 11, tip=False)
    apex, floor = dish(0.763, 0.735, 9, 8, 0.036)
    room('tailbowl', wall + 0.0008, x1, seam, lens.high, red, floor, 15, 16, 0.5, (0.763, 0.735), 0.03, 0.5)
    bulb(part, 'tailbowl', (0.763, 0.735, apex - 0.0005), 0.0065, 0.022, 9, tip=False)
    # the two reflectors at its inner end: small prisms, close under the lens
    for y0, y1 in ((0.7085, 0.7345), (0.7405, 0.7665)):
        xs, ys = np.linspace(x0 + 0.009, x0 + 0.085, 23), np.linspace(y1, y0, 9)
        px, py = np.meshgrid(xs, ys)
        i, j = np.meshgrid(np.arange(23), np.arange(9))
        rim = (i == 0) | (i == 22) | (j == 0) | (j == 8)
        prism = (i + j) % 2
        deep = np.where(rim, 0.008, 0.0035 + 0.0016 * prism)
        part.add('tailbowl', np.stack([px, py, lens.z(px, py) + deep], -1), np.where(rim, 0.3, 0.9 - 0.45 * prism)[..., None] * [1, 1, 1], 0.12)

    # the clear half: the indicator's long chamber with its amber bulb, and the reversing lamp in its own frame inboard
    mid = 0.4685
    clear = [(0, 0.004, SEAL), (0.0018, 0.003, SEAL), (0.0022, 0.002, EDGE), (0.0045, 0.002, EDGE + 0.1), (0.0052, 0.004, 0.35), (0.0056, 0.007, 0.2)]
    top = lambda x: seam(x) - 0.0004
    apex, floor = dish(0.6, 0.672, 1.6, 15, 0.034)
    end = x1 - 0.006
    room('tailbowl', mid + 0.0005, end, lens.low, lambda x: np.maximum(top(x), lens.low(x) + 0.0003), clear, floor, 11, 50, 0.42)
    bulb(part, 'tailbowl', (0.6, 0.672, apex - 0.0005), 0.0085, 0.026, 15, glass=(1.6, 0.7, 0.12), glow=0, tip=False)
    frame = [(0, 0.004, SEAL), (0.0018, 0.003, SEAL), (0.0024, 0.003, 0.5), (0.005, 0.003, 0.5), (0.006, 0.0012, 0.95), (0.0085, 0.0012, 0.95), (0.0095, 0.004, 0.4), (0.01, 0.008, 0.2)]
    apex, floor = dish(0.418, 0.671, 6, 18, 0.036)
    room('tailbowl', x0, mid - 0.0005, lens.low, top, frame, floor, 11, 18, 0.5, (0.418, 0.671), 0.03, 0, 1)
    bulb(part, 'tailbowl', (0.418, 0.671, apex - 0.0005), 0.0078, 0.026, 18, glow=0, white=1, tip=False)
    # two level lines moulded in the indicator's lens
    for share in (0.36, 0.68):
        x = np.linspace(mid + 0.007, 0.755, 50)
        y = lens.low(x) + (seam(x) - lens.low(x)) * share
        py = y + np.array([[0.0011], [0], [-0.0011]])
        px = np.broadcast_to(x, py.shape)
        part.add('tailbowl', np.stack([px, py, lens.z(px, py) + [[0.0026], [0.0014], [0.0026]]], -1), [0.85] * 3)

    out = part.triangles(place, lens.z, 0.16, 0.0036)
    whole = cover(cover_, lens)
    level = whole[:, :, 1] - kit.SEAM(np.clip(whole[:, :, 0], 0.3, 0.83))
    # (a hair apart, or the parked copy's simplification runs the two colours into each other)
    rows = glass(whole, place, 0.0036)
    clear, red = shared.split(rows, level + 0.0006)[0], shared.split(rows, level - 0.0006)[1]
    red[:, :, 8:11] = FAR_RED
    out['lampflutes'] = [clear, red]
    out['tailred'] = [shared.split(glass(whole, place), level)[1]]
    return out


def note(path, name):
    """Count a part to the car's shell (`extras.cabin` of cabin.mjs), which is what park-lods.mjs keeps."""
    d = open(path, 'rb').read()
    size = struct.unpack_from('<I', d, 12)[0]
    j = json.loads(d[20:20 + size])
    for p in j['meshes'][j['nodes'][0]['mesh']]['primitives']:
        if j['materials'][p['material']]['name'] == name:
            j['asset']['extras']['cabin'][name] = j['accessors'][p['indices']]['count']
    text = json.dumps(j, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    rest = d[20 + size:]
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sIIII', b'glTF', 2, 20 + len(text) + len(rest), len(text), 0x4E4F534A) + text + rest)


def main(settings, source):
    cfg = json.load(open(settings, encoding='utf-8'))
    objects = kit.read(source)
    kit.fit_body(objects)
    offset = np.array(cfg['offset'], float)

    def place(p):
        p = np.array(p, float)
        p[..., 2] = kit.shorten(p[..., 2])
        return p + offset

    parts = {}
    for lamp in (head(objects[22], place), fog(place, objects[3]), tail(objects[30], place)):
        for name, tris in lamp.items():
            parts.setdefault(name, []).extend(tris)
    shared.append(cfg['output'], {name: shared.facing(tris) for name, tris in parts.items()})
    note(cfg['output'], 'lampflutes')


if __name__ == '__main__':
    main(*sys.argv[1:3])
