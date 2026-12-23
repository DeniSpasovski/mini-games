"""
The staff's clothes (cast.py, people with `paint`): team suits and shirts, marshal vests and press bibs.

What the game colours per team or vest is painted neutral grey here, with a mask telling which colour goes where
(red = top, green = legs, blue = trim, red + blue = accent; engine/people-skin-material.ts). A vest is its own shell,
fitted round the wearer's torso.
"""
import math
import os

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

# The grey level that stands for "full colour" (people-skin-material.ts NEUTRAL).
GREY = 200
DARK = 38
TOP, LEGS, TRIM, ACCENT = (255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 0, 255)
# Bone columns of the weights (cast.py BONES).
SPINE, UP, FORE, THIGH, SHIN = 1, (3, 4), (5, 6), (7, 8), (9, 10)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def texels(part, size):
    """The texels a part's triangles cover: their rows, columns, rest positions and bone weights."""
    uv = part['uv'] * np.array(size, np.float32)
    rows, cols, pos, w = [], [], [], []
    for t in part['idx']:
        a, b, c = uv[t]
        x0, y0 = np.floor(uv[t].min(0)).astype(int)
        x1, y1 = np.ceil(uv[t].max(0)).astype(int)
        x0, y0 = max(x0 - 1, 0), max(y0 - 1, 0)
        x1, y1 = min(x1 + 1, size[0] - 1), min(y1 + 1, size[1] - 1)
        det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(det) < 1e-9 or x1 < x0 or y1 < y0:
            continue
        px, py = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        u = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / det
        v = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / det
        inside = (u >= -0.02) & (v >= -0.02) & (u + v <= 1.02)
        if not inside.any():
            continue
        bary = np.stack([1 - u[inside] - v[inside], u[inside], v[inside]], 1).astype(np.float32)
        rows.append(py[inside].astype(int))
        cols.append(px[inside].astype(int))
        pos.append(bary @ part['pos'][t])
        w.append(bary @ part['w'][t])
    return np.concatenate(rows), np.concatenate(cols), np.concatenate(pos), np.concatenate(w)


def along(p, joints):
    """Each point's offset from the limb (joints a..c, mirrored to its side) and how far down it is (0..2)."""
    best = np.full(len(p), np.inf)
    off = np.zeros_like(p)
    down = np.zeros(len(p))
    side = np.where(p[:, 0] < 0, -1.0, 1.0)[:, None]
    q = p * np.concatenate([side, np.ones((len(p), 2))], 1)
    for n, (a, b) in enumerate(zip(joints[:-1], joints[1:])):
        a, b = np.array(a), np.array(b)
        t = np.clip((q - a) @ (b - a) / np.dot(b - a, b - a), 0, 1)
        d = q - (a + t[:, None] * (b - a))
        r = np.linalg.norm(d, axis=1)
        near = r < best
        best[near], off[near], down[near] = r[near], d[near], n + t[near]
    return off / (best[:, None] + 1e-9), down


def clip_below(part, y):
    """The top of a top-and-jeans outfit: the triangles of its trousers dropped."""
    leg = part['w'][:, list(THIGH + SHIN)].sum(1)
    below = (part['pos'][:, 1] < y) & (part['w'][:, list(UP + FORE)].sum(1) < 0.3) | (leg > 0.6)
    keep = ~below[part['idx']].all(1)
    used, inv = np.unique(part['idx'][keep], return_inverse=True)
    out = {k: (part[k][used] if k in ('pos', 'nor', 'uv', 'w') else part[k]) for k in part}
    out['idx'] = inv.reshape(-1, 3).astype(np.uint32)
    return out


def layer(part, names, size, missing):
    """The map beside the garment's texture whose file name holds one of `names` (occlusion, normals) as floats."""
    folder = os.path.dirname(part['texture'])
    found = [f for f in sorted(os.listdir(folder)) if f.lower().endswith('.png') and any(n in f.lower() for n in names)]
    if not found:
        return np.full(size[::-1] + (3,), missing, np.float32)
    return np.asarray(Image.open(os.path.join(folder, found[0])).convert('RGB').resize(size), np.float32) / 255


def suit(part, j, img, top_only):
    """A team's top or trousers: mask and neutral cloth, its folds from the occlusion and normal maps (no logos)."""
    size = img.size
    rows, cols, p, w = texels(part, size)
    arm = w[:, list(UP + FORE)].sum(1) > 0.5
    waist = j['hipJ'][1] + 0.11
    legs = (p[:, 1] < waist) & ~arm
    top = ~legs
    zone = np.zeros((len(p), 3), np.uint8)
    zone[top] = TOP
    zone[legs] = LEGS
    sh = j['shoulder'][1]
    # Shoulder yoke in the accent colour, down to the top of the sleeves.
    offs, down = along(p, [j['shoulder'], j['elbow'], j['wrist']])
    zone[(top & ~arm & (p[:, 1] > sh - 0.055)) | (arm & (down < 0.3))] = ACCENT
    # A trim band across the chest, a stripe down the outside of each sleeve and leg.
    zone[top & ~arm & (p[:, 1] < sh - 0.14) & (p[:, 1] > sh - 0.162)] = TRIM
    outward = np.array((0.75, 0.66, 0))
    zone[arm & (offs @ outward > 0.95) & (down >= 0.3) & (down < 1.9)] = TRIM
    offs, _ = along(p, [j['hipJ'], j['kneeJ'], j['ankleJ']])
    zone[legs & (offs[:, 0] > 0.965) & (p[:, 1] < waist - 0.07)] = TRIM
    dark = (np.abs(p[:, 1] - waist) < 0.022) & ~arm
    if top_only:
        dark |= top & (p[:, 2] > 0) & (np.abs(p[:, 0]) < 0.005) & (p[:, 1] < sh - 0.02)
    zone[dark] = 0

    shade = 0.45 + 0.55 * layer(part, ('_ao.',), size, 1.0)[rows, cols, 0]
    normal = layer(part, ('_normal', '_norm', '_nrm'), size, 0.5)[rows, cols] * 2 - 1
    shade *= np.clip(1 + 0.45 * (normal[:, 1] - np.median(normal[:, 1])) + 0.2 * normal[:, 0], 0.75, 1.2)
    shade /= np.median(shade)
    if not top_only:
        # Stitching and pockets (the garment's own texture, its fine detail only).
        lum = np.asarray(img.convert('L'), np.float32) + 40
        fine = np.clip(lum / ndimage.uniform_filter(lum, size[0] // 90), 0.86, 1.14)
        shade *= fine[rows, cols]
    value = GREY * shade * np.random.default_rng(5).normal(1, 0.03, len(p))
    value[dark] = DARK

    cloth = np.full((size[1], size[0]), GREY, np.float32)
    mask = np.zeros((size[1], size[0], 3), np.uint8)
    cloth[rows, cols] = value
    mask[rows, cols] = zone
    rgba = np.dstack([np.clip(cloth, 0, 240).astype(np.uint8)] * 3 + [np.full(cloth.shape, 255, np.uint8)])
    return Image.fromarray(rgba), Image.fromarray(mask)


def gloves(part, j, img):
    """Work gloves painted on the hands."""
    rows, cols, p, w = texels(part, img.size)
    arm = w[:, list(FORE)].sum(1) > 0.6
    elbow, wrist = np.array(j['elbow']), np.array(j['wrist'])
    q = np.abs(p[:, :1])
    q = np.concatenate([q, p[:, 1:]], 1)
    hand = arm & ((q - wrist) @ (wrist - elbow) / np.linalg.norm(wrist - elbow) > -0.015)
    a = np.asarray(img, np.float32).copy()
    lum = a[rows[hand], cols[hand], :3].mean(1, keepdims=True)
    a[rows[hand], cols[hand], :3] = np.array((34, 36, 40)) * np.clip(lum / np.median(lum), 0.7, 1.3)
    return Image.fromarray(a.astype(np.uint8))


class Torso:
    """The body and clothes without the arms, to wrap a vest round."""

    def __init__(self, parts):
        verts, polys, weights = [], [], []
        for p in parts:
            if p['role'] not in ('skin', 'cloth'):
                continue
            arm = p['w'][:, list(UP + FORE)].sum(1)
            n = len(verts)
            verts += [Vector(v) for v in p['pos']]
            weights += list(p['w'])
            polys += [[int(i) + n for i in t] for t in p['idx'] if arm[t].mean() < 0.35]
        self.bvh = BVHTree.FromPolygons(verts, polys)
        self.verts, self.polys, self.weights = verts, polys, np.array(weights)

    def outermost(self, origin, direction):
        r, o = 0.0, origin.copy()
        for _ in range(8):
            hit = self.bvh.ray_cast(o, direction, 0.4)[0]
            if hit is None or (hit - origin).length > 0.34:
                break
            r = max(r, (hit - origin).length)
            o = hit + direction * 0.001
        return r

    def weigh(self, point):
        """Bone weights of the body under a point of the vest; the arms do not drag it."""
        loc, _, face, _ = self.bvh.find_nearest(point)
        ids = self.polys[face][:3]
        a, b, c = (self.verts[i] for i in ids)
        bary = barycentric_transform(loc, a, b, c, Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
        w = sum(max(k, 0) * self.weights[i] for k, i in zip(bary, ids))
        w = np.array(w, np.float32)
        w[list(UP + FORE)] = 0
        if not w.sum():
            w[SPINE] = 1
        return w / w.sum()


def vest_shape(j, bib):
    """How far inside the vest's outline a point is (m, negative = outside), and its hem and armpit heights."""
    sh = Vector(j['shoulder'])
    hem = j['hipJ'][1] + (0.16 if bib else 0.08)
    armpit = sh.y - 0.16
    neck_z = j['neck'][2]

    def inside(p, front_z):
        x, y, z = abs(p[0]), p[1], p[2]
        d = y - hem
        # The armholes and the round neck (a bib's are wider), a vest's V opening in front.
        d = min(d, max(sh.x - (0.06 if bib else 0.045) - x, armpit - y))
        if y > sh.y - 0.1:
            d = min(d, math.hypot(x, z - neck_z) - (0.1 if bib else 0.078))
        if z > front_z and not bib:
            d = min(d, max(x - (y - (sh.y - 0.13)) * 0.45, sh.y - 0.13 - y))
        return d

    return inside, hem, armpit


def print_text(word, width):
    """The word as a bitmap `width` metres wide, at 500 px/m."""
    font = ImageFont.truetype(FONT, 60)
    box = font.getbbox(word)
    img = Image.new('L', (box[2] - box[0], box[3] - box[1]), 0)
    ImageDraw.Draw(img).text((-box[0], -box[1]), word, 255, font)
    w = int(width * 500)
    return np.asarray(img.resize((w, max(1, round(w * img.height / img.width))), Image.Resampling.LANCZOS)) > 128


def vest(parts, j, bib):
    """A hi-vis vest (reflective bands, MARSHAL on the back) or a press bib, fitted round the torso."""
    torso = Torso(parts)
    inside, hem, armpit = vest_shape(j, bib)
    chest = [v for v in torso.verts if armpit - 0.05 < v.y < armpit + 0.05 and abs(v.x) < 0.1]
    cz = (min(v.z for v in chest) + max(v.z for v in chest)) / 2
    nu, nv, split = 48, 22, 13
    radius = np.zeros((nv, nu))
    rays = []
    for row in range(nv):
        for col in range(nu):
            t = col / nu * math.tau
            if row <= split:
                origin = Vector((0, hem - 0.02 + (armpit - hem + 0.02) * row / split, cz))
                d = Vector((math.sin(t), 0, math.cos(t)))
            else:
                e = (row - split) / (nv - 1 - split) * 1.45
                origin = Vector((0, armpit, cz))
                d = Vector((math.sin(t) * math.cos(e), math.sin(e), math.cos(t) * math.cos(e)))
            rays.append((origin, d))
            radius[row, col] = torso.outermost(origin, d)
    # Smoothed outwards: cloth hangs over the hollows.
    for _ in range(4):
        pad = np.pad(np.pad(radius, ((1, 1), (0, 0)), 'edge'), ((0, 0), (1, 1)), 'wrap')
        mean = (pad[:-2, 1:-1] + pad[2:, 1:-1] + pad[1:-1, :-2] + pad[1:-1, 2:]) / 4
        radius = np.maximum(radius, mean)
    grid = np.array([o + d * (radius.flat[i] + (0.006 if bib else 0.012)) for i, (o, d) in enumerate(rays)]).reshape(nv, nu, 3)
    grid = np.concatenate([grid, grid[:, :1]], 1)
    sdf = np.array([inside(p, cz) for p in grid.reshape(-1, 3)]).reshape(nv, nu + 1)

    pos, uv, idx, made = [], [], [], {}

    def vert(a, b=None):
        """A grid point, or the point on the edge a-b where the outline crosses."""
        key = (a, b) if b is None or a < b else (b, a)
        if key not in made:
            if b is None:
                p, t = grid[a], np.array((a[1] / nu, a[0] / (nv - 1)))
            else:
                k = sdf[a] / (sdf[a] - sdf[b])
                p = grid[a] + (grid[b] - grid[a]) * k
                t = np.array((a[1] / nu, a[0] / (nv - 1))) * (1 - k) + np.array((b[1] / nu, b[0] / (nv - 1))) * k
            made[key] = len(pos)
            pos.append(p)
            uv.append((t[0], 1 - t[1]))
        return made[key]

    for row in range(nv - 1):
        for col in range(nu):
            a, b, c, d = (row, col), (row, col + 1), (row + 1, col + 1), (row + 1, col)
            for tri in ((a, b, c), (a, c, d)):
                poly = []
                for i in range(3):
                    s, e = tri[i], tri[(i + 1) % 3]
                    if sdf[s] >= 0:
                        poly.append(vert(s))
                    if (sdf[s] >= 0) != (sdf[e] >= 0):
                        poly.append(vert(s, e))
                idx += [(poly[0], poly[i], poly[i + 1]) for i in range(1, len(poly) - 1)]
    pos = np.array(pos, np.float32)
    idx = np.array(idx, np.uint32)
    nor = np.zeros_like(pos)
    for t in idx:
        nor[t] += np.cross(pos[t[1]] - pos[t[0]], pos[t[2]] - pos[t[0]])
    seam = {}
    for i, p in enumerate(pos):
        seam.setdefault(tuple(np.round(p, 4)), []).append(i)
    for ids in seam.values():
        nor[ids] = nor[ids].sum(0)
    nor /= np.linalg.norm(nor, axis=1, keepdims=True) + 1e-9

    part = dict(role='vest', pos=pos, nor=nor.astype(np.float32), uv=np.array(uv, np.float32), idx=idx,
                w=np.array([torso.weigh(Vector(p)) for p in pos], np.float32))
    part['image'], part['mask'] = vest_paint(part, j, bib, inside, cz, hem, armpit)

    # What the vest hides is dropped, so nothing pokes through it.
    out = []
    for p in parts:
        if p['role'] in ('skin', 'cloth'):
            arm = p['w'][:, list(UP + FORE)].sum(1)
            hidden = np.array([a < 0.35 and v[1] < j['shoulder'][1] + 0.02 and inside(v, cz) > 0.022
                               for v, a in zip(p['pos'], arm)])
            keep = ~hidden[p['idx']].all(1)
            used, inv = np.unique(p['idx'][keep], return_inverse=True)
            p = {k: (p[k][used] if k in ('pos', 'nor', 'uv', 'w') else p[k]) for k in p}
            p['idx'] = inv.reshape(-1, 3).astype(np.uint32)
        out.append(p)
    return out + [part]


def vest_paint(part, j, bib, inside, cz, hem, armpit):
    size = (448, 256)
    rows, cols, p, _ = texels(part, size)
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    value = np.random.default_rng(3).normal(GREY, 6, len(p))
    zone = np.zeros((len(p), 3), np.uint8)
    zone[:] = TOP
    d = np.array([inside(q, cz) for q in p])
    value[d < 0.012] *= 0.72
    front = z > cz
    silver = np.zeros(len(p), bool)
    if not bib:
        low = (y > hem + 0.045) & (y < hem + 0.095)
        high = (y > hem + 0.14) & (y < hem + 0.19)
        strap = (np.abs(np.abs(x) - 0.1) < 0.025) & (y >= hem + 0.19)
        silver = (low | high | strap) & (d >= 0.012)
    value[silver] = np.random.default_rng(4).normal(205, 7, silver.sum())
    zone[silver] = 0
    zipper = front & (np.abs(x) < 0.006) & (y < j['shoulder'][1] - 0.13) & (not bib)
    value[zipper], zone[zipper] = DARK, 0
    text = print_text('MEDIA' if bib else 'MARSHAL', 0.21 if bib else 0.25)
    h, w = text.shape
    # On the back (a bib: front too). From behind the wearer's left is the reader's left, from the front it is not.
    tx = np.floor((w / 2) - np.where(front, -x, x) * 500).astype(int)
    ty = np.floor((armpit + (0.02 if bib else 0.045) - y) * 500).astype(int)
    on = (~front | bib) & (tx >= 0) & (tx < w) & (ty >= 0) & (ty < h)
    ink = np.zeros(len(p), bool)
    ink[on] = text[ty[on], tx[on]]
    value[ink], zone[ink] = DARK, 0

    cloth = np.full((size[1], size[0]), GREY, np.float32)
    mask = np.zeros((size[1], size[0], 3), np.uint8)
    cloth[:], mask[:] = GREY, TOP
    cloth[rows, cols] = value
    mask[rows, cols] = zone
    rgba = np.dstack([np.clip(cloth, 0, 240).astype(np.uint8)] * 3 + [np.full(cloth.shape, 255, np.uint8)])
    return Image.fromarray(rgba), Image.fromarray(mask)


def dress(spec, parts, j, source):
    """Paints a staff person's clothes and fits their vest (`parts` in the rest pose, pelvis frame)."""
    kind = spec['paint']
    out = []
    waist = j['hipJ'][1] + 0.11
    for p in parts:
        if p['role'] == 'cloth' and kind in ('suit', 'coat'):
            # `top`: a top-and-jeans outfit whose jeans give way to the trousers worn with it.
            top = p['name'] == spec.get('top')
            if top:
                p = clip_below(p, waist - 0.05)
            p['painted'], p['mask'] = suit(p, j, source(p), top)
            # A looser fit than the casual cut, the top over the trousers.
            p['pos'] = p['pos'] + p['nor'] * (0.009 if top else 0.004)
        elif p['role'] == 'headwear':
            p['mask'] = Image.new('RGB', p['image'].size, ACCENT)
        elif p['role'] == 'skin' and spec.get('gloves'):
            p['painted'] = gloves(p, j, source(p))
        out.append(p)
    if kind in ('marshal', 'bib'):
        out = vest(out, j, kind == 'bib')
    return out
