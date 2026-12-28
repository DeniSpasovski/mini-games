"""Low-poly toy modelling kit of the Animal Island animals (animal.py describes them).

A model is a few parts. Bodies are one smooth skin blown over round shapes (a signed distance field, marching cubes,
then collapsed to a triangle budget); legs, ears, tails, horns and eyes are small parts of their own. Markings are
masks: the mesh is cut along each mask's border, so a stripe or a patch has a clean edge at any triangle count.

Axes (Blender's): +x the way the animal faces, +y its left, +z up, units where the animal is about 2 long / tall.
"""
import heapq
import math

import bpy
import numpy as np
from skimage.measure import marching_cubes

MATTE, PLASTIC, METAL, GLASS, PLUSH = 0, 1, 2, 3, 4
MATS = {"matte": MATTE, "plastic": PLASTIC, "metal": METAL, "plush": PLUSH}
# colour of a part that takes the item's paint
PAINT = "paint"


def v(*a):
    return np.array(a, float)


def rgb(c):
    if c == PAINT:
        return v(255, 255, 255)
    return v(*(int(c[i : i + 2], 16) for i in (1, 3, 5)))


def shade(c, t):
    """Darker (t < 0) or lighter (t > 0) colour; the paint colour stays itself."""
    if c == PAINT:
        return c
    a = rgb(c)
    a = a * (1 + t) if t < 0 else a + (255 - a) * t
    return "#%02x%02x%02x" % tuple(int(round(x)) for x in a)


def rot(yaw=0.0, pitch=0.0, roll=0.0):
    """Degrees: yaw turns left about z, pitch lifts the nose, roll leans over to the right."""
    y, p, r = (math.radians(a) for a in (yaw, -pitch, roll))
    rz = v([math.cos(y), -math.sin(y), 0], [math.sin(y), math.cos(y), 0], [0, 0, 1])
    ry = v([math.cos(p), 0, math.sin(p)], [0, 1, 0], [-math.sin(p), 0, math.cos(p)])
    rx = v([1, 0, 0], [0, math.cos(r), -math.sin(r)], [0, math.sin(r), math.cos(r)])
    return rz @ ry @ rx


def norm(a):
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)


# ------------------------------------------------------------------------------------------ distance fields
class Sculpt:
    """Smooth union of ellipsoids and rounded cones."""

    def __init__(self):
        self.shapes = []  # (fn, lo, hi, k, cut)

    def _add(self, fn, lo, hi, k, mirror, cut):
        if mirror:
            f0 = fn
            fn = lambda p: np.minimum(f0(p), f0(p * v(1, -1, 1)))
            lo, hi = v(lo[0], min(lo[1], -hi[1]), lo[2]), v(hi[0], max(hi[1], -lo[1]), hi[2])
        self.shapes.append((fn, lo, hi, k, cut))
        return self

    def ball(self, at, r, k=0.08, turn=None, mirror=False, cut=False):
        c, r = v(*at), np.broadcast_to(v(*r) if np.ndim(r) else float(r), 3).astype(float)
        m = np.eye(3) if turn is None else rot(*turn)

        def fn(p):
            q = (p - c) @ m
            k0 = np.linalg.norm(q / r, axis=1)
            k1 = np.linalg.norm(q / (r * r), axis=1)
            return np.where(k0 < 1e-6, -r.min(), k0 * (k0 - 1) / np.maximum(k1, 1e-9))

        e = np.sqrt((m**2) @ (r**2))
        return self._add(fn, c - e, c + e, k, mirror, cut)

    def limb(self, a, b, ra, rb=None, k=0.07, mirror=False, cut=False):
        a, b = v(*a), v(*b)
        rb = ra if rb is None else rb
        ab = b - a

        def fn(p):
            t = np.clip((p - a) @ ab / (ab @ ab), 0, 1)
            return np.linalg.norm(p - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)

        return self._add(fn, np.minimum(a - ra, b - rb), np.maximum(a + ra, b + rb), k, mirror, cut)

    def tube(self, pts, radii, k=0.07, mirror=False):
        for i in range(len(pts) - 1):
            self.limb(pts[i], pts[i + 1], radii[i], radii[i + 1], k=k if i == 0 else 0.03, mirror=mirror)
        return self

    def __call__(self, p):
        d = None
        for fn, _, _, k, cut in self.shapes:
            e = fn(p)
            if cut:
                h = np.clip(0.5 - 0.5 * (d + e) / k, 0, 1)
                d = d * (1 - h) - e * h + k * h * (1 - h)
            elif d is None:
                d = e
            else:
                h = np.clip(0.5 + 0.5 * (d - e) / k, 0, 1)
                d = d * (1 - h) + e * h - k * h * (1 - h)
        return d

    def grad(self, p, e=2e-3):
        return norm(np.stack([self(p + np.eye(3)[i] * e) - self(p - np.eye(3)[i] * e) for i in range(3)], 1))

    def project(self, p, steps=2):
        for _ in range(steps):
            p = p - self.grad(p) * self(p)[:, None]
        return p

    def mesh(self):
        lo = np.min([s[1] for s in self.shapes if not s[4]], 0)
        hi = np.max([s[2] for s in self.shapes if not s[4]], 0)
        step = float(max(hi - lo)) / 56
        lo, hi = lo - 3 * step, hi + 3 * step
        n = np.ceil((hi - lo) / step).astype(int) + 1
        grid = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * step for i in range(3)], indexing="ij"), -1)
        d = self(grid.reshape(-1, 3)).reshape(n)
        verts, faces, _, _ = marching_cubes(d, 0.0, spacing=(step,) * 3)
        verts = verts + lo
        return verts, outward(verts, faces, self.grad(verts))


def outward(verts, faces, normals):
    """Wind the faces so they look along the vertex normals."""
    a, b, c = (verts[faces[:, i]] for i in range(3))
    s = np.sum(np.cross(b - a, c - a) * normals[faces].sum(1), axis=1)
    faces = faces.copy()
    flip = s < 0
    faces[flip] = faces[flip][:, [0, 2, 1]]
    return faces


def decimate(verts, faces, target):
    """Blender's edge collapse down to about `target` triangles."""
    if len(faces) <= target:
        return verts, faces
    me = bpy.data.meshes.new("d")
    me.from_pydata(verts.tolist(), [], faces.tolist())
    ob = bpy.data.objects.new("d", me)
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new("m", "DECIMATE")
    mod.ratio = max(0.002, target / len(faces))
    mod.use_collapse_triangulate = True
    if target > 40:
        mod.use_symmetry = True
        mod.symmetry_axis = "Y"
    deps = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(deps)
    out = ev.to_mesh()
    out.calc_loop_triangles()
    nv = np.array([x.co[:] for x in out.vertices], float)
    nf = np.array([t.vertices[:] for t in out.loop_triangles], int)
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    return nv, nf


def simplify(verts, faces, labels, target):
    """Edge collapse to `target` triangles that keeps the borders between the face colours (`labels`).

    A vertex on a border only slides along it, and leaving the border's line costs as much as leaving the surface.
    """
    verts = np.asarray(verts, float)
    faces = [list(map(int, f)) for f in faces]
    around = [set() for _ in verts]
    for i, f in enumerate(faces):
        for a in f:
            around[a].add(i)
    Q = np.zeros((len(verts), 4, 4))

    def plane(n, p, w):
        q = np.append(n, -n @ p)
        return np.outer(q, q) * w

    def normal(a, b, c):
        u, w = verts[b] - verts[a], verts[c] - verts[a]
        n = np.array((u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]))
        ln = math.sqrt(n @ n)
        return n / max(ln, 1e-12), ln / 2

    edges = {}
    for i, f in enumerate(faces):
        n, area = normal(*f)
        q = plane(n, verts[f[0]], area + 1e-6)
        for k in range(3):
            Q[f[k]] += q
            a, b = f[k], f[(k + 1) % 3]
            edges.setdefault((min(a, b), max(a, b)), []).append(i)
    border = {e for e, fs in edges.items() if len(fs) != 2 or labels[fs[0]] != labels[fs[1]]}
    on_border = np.zeros(len(verts), bool)
    for a, b in border:
        d = verts[b] - verts[a]
        for i in edges[(a, b)]:
            n = np.cross(d, normal(*faces[i])[0])
            n /= max(np.linalg.norm(n), 1e-12)
            q = plane(n, verts[a], (d @ d) * 1.5)
            Q[a] += q
            Q[b] += q
        on_border[a] = on_border[b] = True

    alive = len(faces)
    dead = [False] * len(faces)
    stamp = [0] * len(verts)
    heap = []

    def neighbours(a):
        out = {x for i in around[a] for x in faces[i]}
        out.discard(a)
        return out

    def push(u, w):
        p = np.append(verts[w], 1)
        d = verts[u] - verts[w]
        cost = float(p @ (Q[u] + Q[w]) @ p) + 2e-4 * float(d @ d) ** 2
        heapq.heappush(heap, (cost, u, w, stamp[u], stamp[w]))

    for a, b in edges:
        push(a, b)
        push(b, a)
    while alive > target and heap:
        _, u, w, su, sw = heapq.heappop(heap)
        if su != stamp[u] or sw != stamp[w]:
            continue
        shared = [i for i in around[u] if w in faces[i]]
        if not shared:
            continue
        key = (min(u, w), max(u, w))
        if on_border[u] and key not in border:
            continue
        # the collapse must not pinch the surface or turn a face over
        if len(neighbours(u) & neighbours(w)) != len(shared):
            continue
        bad = False
        for i in around[u]:
            if i in shared:
                continue
            old = normal(*faces[i])[0]
            new, area = normal(*[w if x == u else x for x in faces[i]])
            if old @ new < 0.25 or area < 1e-7:
                bad = True
                break
        if bad:
            continue
        for x in neighbours(u):
            k = (min(u, x), max(u, x))
            if k in border:
                border.discard(k)
                if x != w:
                    border.add((min(w, x), max(w, x)))
        for i in list(around[u]):
            if i in shared:
                dead[i] = True
                alive -= 1
                for x in faces[i]:
                    around[x].discard(i)
            else:
                faces[i] = [w if x == u else x for x in faces[i]]
                around[w].add(i)
        around[u].clear()
        Q[w] += Q[u]
        stamp[u] += 1
        stamp[w] += 1
        for x in neighbours(w):
            push(x, w)
            push(w, x)
    keep = [i for i in range(len(faces)) if not dead[i]]
    f = np.array([faces[i] for i in keep])
    used = np.unique(f)
    index = np.zeros(len(verts), int)
    index[used] = np.arange(len(used))
    return verts[used], index[f], np.array(keep)


# ------------------------------------------------------------------------------------------ masks (> 0 inside)
def spot(at, r, turn=None, mirror=False):
    c, r = v(*at), np.broadcast_to(v(*r) if np.ndim(r) else float(r), 3).astype(float)
    m = np.eye(3) if turn is None else rot(*turn)

    def fn(p):
        out = None
        for s in (1, -1) if mirror else (1,):
            q = (p * v(1, s, 1) - c) @ m
            x = (1 - np.linalg.norm(q / r, axis=1)) * r.min()
            out = x if out is None else np.maximum(out, x)
        return out

    return fn


def above(axis, value):
    i = "xyz".index(axis)
    return lambda p: p[:, i] - value


def below(axis, value):
    i = "xyz".index(axis)
    return lambda p: value - p[:, i]


def both(*fns):
    return lambda p: np.minimum.reduce([f(p) for f in fns])


def either(*fns):
    return lambda p: np.maximum.reduce([f(p) for f in fns])


def bands(fn, period, width):
    """Stripes: inside where fn(p) / period is within `width` / 2 of a whole number (width as share of a period)."""

    def f(p):
        x = fn(p) / period
        return (width / 2 - np.abs(x - np.round(x))) * period

    return f


# ------------------------------------------------------------------------------------------ meshes
class Part:
    def __init__(self, verts, faces, normals, color, mat):
        self.v, self.f, self.n = verts, faces, normals
        n = len(faces)
        self.rgb = np.tile(rgb(color), (n, 1))
        # (paint attribute, material, surface) per face
        self.look = np.tile([1 if color == PAINT else 0, mat, 0], (n, 1))


def split_edges(verts, faces, cols, looks, edges, field):
    """Split the marked edges (conforming), new points pushed back onto the surface."""
    keys = sorted(edges)
    mid = (verts[[k[0] for k in keys]] + verts[[k[1] for k in keys]]) / 2
    if field:
        mid = field.project(mid)
    index = {k: len(verts) + i for i, k in enumerate(keys)}
    verts = np.vstack([verts, mid])
    out, src = [], []
    for t, (a, b, c) in enumerate(faces):
        m = [index.get((min(p, q), max(p, q))) for p, q in ((a, b), (b, c), (c, a))]
        n = sum(x is not None for x in m)
        if n == 0:
            tris = [(a, b, c)]
        elif n == 3:
            tris = [(a, m[0], m[2]), (m[0], b, m[1]), (m[2], m[1], c), (m[0], m[1], m[2])]
        else:
            # rotate so that m0 is split and (n == 2) m1 too
            vs = [a, b, c]
            r = next(i for i in range(3) if m[i] is not None and (n == 1 or m[(i + 1) % 3] is not None))
            p, q, s = vs[r], vs[(r + 1) % 3], vs[(r + 2) % 3]
            e0, e1 = m[r], m[(r + 1) % 3]
            if n == 1:
                tris = [(p, e0, s), (e0, q, s)]
            else:
                tris = [(e0, q, e1), (p, e0, e1), (p, e1, s)]
        out += tris
        src += [t] * len(tris)
    return verts, np.array(out), cols[src], looks[src]


def cut(part, mask, color, mat, field, detail):
    """Paint `color` where mask > 0, splitting the triangles along the border."""
    verts, faces, cols, looks = part.v, part.f, part.rgb, part.look
    # refine where the border runs through triangles that are too coarse to show its shape
    for _ in range(4):
        e = np.sort(np.vstack([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1)
        e = np.unique(e, axis=0)
        a, b = verts[e[:, 0]], verts[e[:, 1]]
        samples = np.stack([mask(a + (b - a) * t) > 0 for t in (0, 0.25, 0.5, 0.75, 1)], 1)
        flips = np.sum(samples[:, 1:] != samples[:, :-1], axis=1)
        length = np.linalg.norm(b - a, axis=1)
        need = ((flips >= 1) & (length > detail * 2)) | ((flips >= 2) & (length > detail * 0.8))
        edges = {(int(p), int(q)) for p, q in e[need]}
        # a mark that lies wholly inside one triangle
        ctr = verts[faces].mean(1)
        corner = mask(verts)[faces] > 0
        lost = ((mask(ctr) > 0) != corner[:, 0]) & (corner[:, 0] == corner[:, 1]) & (corner[:, 1] == corner[:, 2])
        for p, q, r in faces[lost]:
            for x, y in ((p, q), (q, r), (r, p)):
                if np.linalg.norm(verts[x] - verts[y]) > detail:
                    edges.add((int(min(x, y)), int(max(x, y))))
        if not edges:
            break
        verts, faces, cols, looks = split_edges(verts, faces, cols, looks, edges, field)
    side = mask(verts) > 0
    crossing = {}

    def border(p, q):
        key = (min(p, q), max(p, q))
        if key not in crossing:
            a, b = verts[key[0]], verts[key[1]]
            lo, hi = 0.0, 1.0
            for _ in range(7):
                mid = (lo + hi) / 2
                if (mask((a + (b - a) * mid)[None])[0] > 0) == side[key[0]]:
                    lo = mid
                else:
                    hi = mid
            t = min(0.9, max(0.1, (lo + hi) / 2))
            crossing[key] = (len(verts) + len(crossing), a + (b - a) * t)
        return crossing[key][0]

    out, src, inside = [], [], []
    for t, tri in enumerate(faces):
        s = [bool(side[i]) for i in tri]
        if s[0] == s[1] == s[2]:
            out.append(tuple(tri))
            src.append(t)
            inside.append(s[0])
            continue
        r = next(i for i in range(3) if s[i] != s[(i + 1) % 3] and s[i] != s[(i + 2) % 3])
        a, b, c = tri[r], tri[(r + 1) % 3], tri[(r + 2) % 3]
        ab, ac = border(a, b), border(a, c)
        out += [(a, ab, ac), (ab, b, c), (ab, c, ac)]
        src += [t] * 3
        inside += [s[r], not s[r], not s[r]]
    if crossing:
        verts = np.vstack([verts, np.array([p for _, p in crossing.values()])])
    part.v, part.f = verts, np.array(out)
    part.rgb, part.look = cols[src].copy(), looks[src].copy()
    inside = np.array(inside)
    part.rgb[inside] = rgb(color)
    part.look[inside] = [1 if color == PAINT else 0, mat, 0]


def vertex_normals(verts, faces):
    n = np.zeros_like(verts)
    a, b, c = (verts[faces[:, i]] for i in range(3))
    fn = np.cross(b - a, c - a)
    for i in range(3):
        np.add.at(n, faces[:, i], fn)
    return norm(n)


class Model:
    """One animal at one level of detail."""

    def __init__(self, lod):
        self.lod = lod
        self.parts = []
        self.core = None  # the body's distance field, for the soft shade in creases
        self.squeeze = 1.0  # < 1: fewer body triangles, to hold the budget
        self.round = (7, 4)  # most facets (around, rows) of a small round part at full detail

    def q(self, full, simple):
        return full if self.lod == 0 else simple

    def add(self, verts, faces, normals, color, mat):
        p = Part(verts, faces, normals, color, MATS[mat])
        self.parts.append(p)
        return p

    def blob(self, sculpt, color, tris, marks=(), mat="plush", core=True, detail=0.07):
        """A smooth skin over `sculpt`, about `tris` triangles before the markings. marks = [(mask, colour, mat?)]."""
        verts, faces = sculpt.mesh()
        # paint a fine skin, then collapse it down around the borders
        verts, faces = decimate(verts, faces, max(tris * 3, self.q(2600, 1400)))
        p = self.add(verts, faces, None, color, mat)
        for m in marks:
            cut(p, m[0], m[1], MATS[m[2] if len(m) > 2 else mat], sculpt, detail * self.q(1.1, 1.5))
        p.v = sculpt.project(p.v, 1)
        _, labels = np.unique(np.hstack([p.rgb, p.look]), axis=0, return_inverse=True)
        p.v, p.f, keep = simplify(p.v, p.f, labels.reshape(-1), tris)
        p.rgb, p.look = p.rgb[keep], p.look[keep]
        p.n = sculpt.grad(p.v)
        p.f = outward(p.v, p.f, p.n)
        if core and self.core is None:
            self.core = sculpt
        return p

    def ell(self, at, r, color, mat="plush", turn=None, seg=None, rings=None, half=False):
        """Ellipsoid (or its upper half)."""
        r = np.broadcast_to(v(*r) if np.ndim(r) else float(r), 3).astype(float)
        seg = seg or self.q(9, 5)
        rings = rings or self.q(6, 3)
        top = ((5, 3) if r.max() > 0.16 else (4, 2)) if self.lod else self.round
        seg, rings = min(seg, top[0]), min(rings, top[1])
        verts, faces = [], []
        phimax = math.pi / 2 if half else math.pi
        rows = max(2, (rings + 1) // 2) if half else rings
        for k in range(rows + 1):
            phi = phimax * k / rows
            for i in range(seg):
                a = 2 * math.pi * i / seg
                verts.append((math.sin(phi) * math.cos(a), math.sin(phi) * math.sin(a), math.cos(phi)))
        for k in range(rows):
            for i in range(seg):
                a, b = k * seg + i, k * seg + (i + 1) % seg
                c, d = a + seg, b + seg
                if k > 0:
                    faces.append((a, c, b))
                if k < rows - 1 or half:
                    faces.append((b, c, d))
        unit = np.array(verts)
        m = np.eye(3) if turn is None else rot(*turn)
        pos = (unit * r) @ m.T + v(*at)
        nrm = norm((unit / r) @ m.T)
        faces = outward(pos, np.array(faces), nrm)
        return self.add(pos, faces, nrm, color, mat)

    def tube(self, pts, radii, color, mat="plush", sides=None, caps=(True, True), stripe=None):
        """A round limb through `pts`; stripe = (colour, set of segment numbers)."""
        sides = sides or self.q(5, 4)
        if self.lod:
            sides = 3 if max(radii) < 0.12 else min(sides, 4)
        pts = [v(*p) for p in pts]
        radii = list(radii)
        # round ends: one more, smaller ring beyond each closed end
        for end, step in ((0, 1), (-1, -1)):
            if caps[0 if end == 0 else 1] and radii[end] > 1e-3 and self.lod == 0:
                d = norm(pts[end] - pts[end + step])
                tip = pts[end] + d * radii[end] * 0.55
                if end == 0:
                    pts.insert(0, tip)
                    radii.insert(0, radii[0] * 0.62)
                else:
                    pts.append(tip)
                    radii.append(radii[-1] * 0.62)
        verts, faces, seg_of = [], [], []
        side = None
        for i, p in enumerate(pts):
            d = norm(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])
            if side is None:
                side = norm(np.cross(d, v(0, 0, 1) if abs(d[2]) < 0.9 else v(1, 0, 0)))
            side = norm(side - d * (side @ d))
            up = np.cross(d, side)
            for j in range(sides):
                a = 2 * math.pi * j / sides
                verts.append(p + (side * math.cos(a) + up * math.sin(a)) * radii[i])
        for i in range(len(pts) - 1):
            for j in range(sides):
                a, b = i * sides + j, i * sides + (j + 1) % sides
                faces += [(a, b, a + sides), (b, b + sides, a + sides)]
                seg_of += [i, i]
        for end, first, closed in ((0, 0, caps[0]), (-1, (len(pts) - 1) * sides, caps[1])):
            if not closed:
                continue
            tip = len(verts)
            verts.append(pts[end])
            for j in range(sides):
                a, b = first + j, first + (j + 1) % sides
                faces.append((tip, b, a) if end == 0 else (tip, a, b))
                seg_of.append(0 if end == 0 else len(pts) - 2)
        verts, faces = np.array(verts), np.array(faces)
        nrm = vertex_normals(verts, faces)
        p = self.add(verts, faces, nrm, color, mat)
        if stripe:
            hit = np.isin(seg_of, list(stripe[1]))
            p.rgb[hit] = rgb(stripe[0])
            p.look[hit, 0] = 1 if stripe[0] == PAINT else 0
        return p

    def around(self, field, at, turn, thick, color):
        """A glowing band that hugs the body `field` where the plane through `at` cuts it."""
        n = self.q(12, 8)
        m = rot(*turn)
        dirs = np.array([m @ v(math.cos(a), math.sin(a), 0) for a in np.arange(n) * 2 * math.pi / n])
        reach = np.linspace(0.02, 1.6, 120)
        radii = []
        for d in dirs:
            inside = field(v(*at) + d * reach[:, None]) < 0
            out = np.argmin(inside) if inside[0] else 0
            radii.append(reach[out] + thick * 0.35 if inside[0] and out else thick * 2)
        radii = np.array(radii)
        radii = (radii + np.roll(radii, 1) + np.roll(radii, -1)) / 3
        normal = m @ v(0, 0, 1)
        sides = self.q(4, 3)
        verts, nrm, faces = [], [], []
        for i, d in enumerate(dirs):
            for j in range(sides):
                b = 2 * math.pi * j / sides
                nn = d * math.cos(b) + normal * math.sin(b)
                verts.append(v(*at) + d * radii[i] + nn * thick)
                nrm.append(nn)
        for i in range(n):
            for j in range(sides):
                a, b = i * sides + j, i * sides + (j + 1) % sides
                c, d = ((i + 1) % n) * sides + j, ((i + 1) % n) * sides + (j + 1) % sides
                faces += [(a, c, b), (b, c, d)]
        verts, nrm = np.array(verts), np.array(nrm)
        p = self.add(verts, outward(verts, np.array(faces), nrm), nrm, color, "plastic")
        p.look[:, 0] = 2
        return p

    def ring(self, at, radius, thick, color, turn=None, glow=False, mat="plastic"):
        """A closed band."""
        n, sides = self.q(16, 8), self.q(6, 4)
        m = np.eye(3) if turn is None else rot(*turn)
        verts, faces, nrm = [], [], []
        for i in range(n):
            a = 2 * math.pi * i / n
            c = v(math.cos(a), math.sin(a), 0)
            for j in range(sides):
                b = 2 * math.pi * j / sides
                nn = c * math.cos(b) + v(0, 0, 1) * math.sin(b)
                verts.append(c * v(radius[0], radius[1], 0) + nn * thick)
                nrm.append(nn)
        for i in range(n):
            for j in range(sides):
                a, b = i * sides + j, i * sides + (j + 1) % sides
                c, d = ((i + 1) % n) * sides + j, ((i + 1) % n) * sides + (j + 1) % sides
                faces += [(a, c, b), (b, c, d)]
        verts = np.array(verts) @ m.T + v(*at)
        nrm = np.array(nrm) @ m.T
        p = self.add(verts, outward(verts, np.array(faces), nrm), nrm, color, mat)
        if glow:
            p.look[:, 0] = 2
        return p

    def eye(self, at, r, look=(1, 0.25, 0.15), white=False, iris=None, pair=True):
        """Glossy bead eyes with a catchlight, on both sides of the face."""
        at, look = v(*at), norm(v(*look))
        for s in (1, -1) if pair else (1,):
            c, d = at * v(1, s, 1), look * v(1, s, 1)
            if self.lod:
                # far away: one bead, pale behind a dark middle where the eye is white
                self.ell(c, r, "#ffffff" if white else iris or "#1a1210", "plastic", seg=4, rings=2)
                if white:
                    self.ell(c + d * r * 0.8, r * 0.52, "#140e0c", "plastic", turn=turn_to(d), seg=4, rings=2)
                continue
            if white:
                self.ell(c, r, "#ffffff", "plastic", seg=self.q(8, 5), rings=self.q(5, 3))
                face = turn_to(d)
                self.ell(c + d * r * 0.72, (r * 0.36, r * 0.62, r * 0.62), iris or "#140e0c", "plastic", turn=face,
                         seg=self.q(8, 5), rings=self.q(5, 3))
                tip = 1.1
            else:
                self.ell(c, r, iris or "#1a1210", "plastic", seg=6, rings=self.q(4, 3))
                tip = 0.96
            if self.lod == 0:
                up = norm(d + v(0.1, -0.25 * s - 0.15, 0.75))
                p = self.ell(c + up * r * tip, r * 0.3, "#ffffff", "plastic", seg=4, rings=2)
                p.look[:, 0] = 2

    # -------------------------------------------------------------------------- finish
    def finish(self):
        """Every triangle corner as (position, normal, rgb, (paint, material, surface)), in the game's Y-up axes."""
        low = min(p.v[:, 2].min() for p in self.parts)
        out = []
        for p in self.parts:
            pos, nrm = p.v, p.n
            # soft shade: below, and in the creases of the body
            k = 0.84 + 0.16 * np.clip((nrm[:, 2] + 0.7) / 1.2, 0, 1)
            if self.core is not None:
                occ = np.clip(self.core(pos + nrm * 0.16) / 0.16, 0, 1)
                k = k * (0.8 + 0.2 * occ)
            fur = np.sin(pos @ v(17.1, 9.7, 13.3)) * np.sin(pos @ v(-8.3, 19.9, 5.1)) * np.sin(pos @ v(6.7, -7.9, 21.3))
            for t, face in enumerate(p.f):
                part = tuple(int(x) for x in p.look[t])
                for i in face:
                    c = p.rgb[t]
                    if part[0] != 2:
                        c = c * k[i] * (1 + (0.09 * fur[i] if part[1] == PLUSH and part[0] == 0 else 0))
                    x, y, z = pos[i]
                    nx, ny, nz = nrm[i]
                    out.append(((x, z - low, -y), (nx, nz, -ny), tuple(int(min(255, max(0, round(a)))) for a in c), part))
        return out

    def size(self):
        a = np.vstack([p.v for p in self.parts])
        return a.max(0) - a.min(0)

    def tris(self):
        return sum(len(p.f) for p in self.parts)


def turn_to(d):
    """rot() arguments that point +x along d."""
    d = norm(d)
    return (math.degrees(math.atan2(d[1], d[0])), math.degrees(math.asin(d[2])), 0)
