"""
Our own panels for the Subaru 22B where its source model is soft or wrong, built after photos of the real car:
a rear bumper with a crisp ledge, a crease, a plate recess and an exhaust cut-out (the source's is one soft shape, cut open
under the boot), round openings for fog lamps in the front bumper, the bonnet's low scoop and two outlet vents, the edge across
the boot with the third brake light, the lower ends of the wing's legs (`wing_legs`), and the black boxes the lamps sit in (lamps.py builds the lamps themselves).
Also reshapes the source's front bumper and wing (`fit_body`), and draws the tail in: the source's rear overhang is longer than the real car's, and than the collision hull.

    python scripts/car-model/subie-22b/kit.py <oriented.glb> <kit.glb>      (after glb-orient.py, before glb-to-parts-stl.py)

Needs numpy, scipy. Writes every object of the source except the ones it replaces (`DROP`), plus ours under the material
names `kit:<part>` (mapped in model.source.json). Coordinates are the oriented model's: metres, +x left, +y up, +z nose.
"""
import json
import struct
import sys

import numpy as np
from scipy.interpolate import PchipInterpolator as Curve
from scipy.interpolate import RegularGridInterpolator
from scipy.ndimage import distance_transform_edt

# Objects (order in the file) that go: 5 the rear bumper, 22 the head lamps' and 30 the tail lamps' covers (lamps.py), 36 the bonnet
# scoop, 45 a badge plate behind each front wheel, 46 the fog lamp covers.
DROP = {5, 22, 30, 36, 45, 46}

TYPES = {5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}


# ---- GLB in / out ---------------------------------------------------------------------------------------------------


def node_matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], float).reshape(4, 4).T
    m = np.eye(4)
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    m[:3, :3] = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]
    m[:3, :3] = m[:3, :3] * np.array(node.get('scale', [1, 1, 1]), float)
    m[:3, 3] = node.get('translation', [0, 0, 0])
    return m


def read(path):
    """[(material name, vertices, faces)] in world space, in the order of the scene."""
    data = open(path, 'rb').read()
    size = struct.unpack('<I', data[12:16])[0]
    doc = json.loads(data[20 : 20 + size])
    blob = data[28 + size :]
    out = []

    def accessor(i):
        a = doc['accessors'][i]
        view = doc['bufferViews'][a['bufferView']]
        kind, n = TYPES[a['componentType']], WIDTH[a['type']]
        start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        step = view.get('byteStride') or n * kind().itemsize
        raw = np.frombuffer(blob, np.uint8, (a['count'] - 1) * step + n * kind().itemsize, start)
        at = np.arange(a['count'])[:, None] * step + np.arange(n * kind().itemsize)
        return raw[at].copy().view(kind).reshape(-1, n)

    def walk(i, above):
        node = doc['nodes'][i]
        m = above @ node_matrix(node)
        if 'mesh' in node:
            for p in doc['meshes'][node['mesh']]['primitives']:
                v = accessor(p['attributes']['POSITION']).astype(float) @ m[:3, :3].T + m[:3, 3]
                f = accessor(p['indices']).astype(int).reshape(-1, 3)
                if np.linalg.det(m[:3, :3]) < 0:
                    f = f[:, ::-1]
                out.append((doc['materials'][p['material']]['name'], v, f))
        for child in node.get('children', []):
            walk(child, m)

    for root in doc['scenes'][doc.get('scene', 0)]['nodes']:
        walk(root, np.eye(4))
    return out


def write(path, objects):
    doc = {
        'asset': {'version': '2.0'},
        'scene': 0,
        'scenes': [{'nodes': list(range(len(objects)))}],
        'nodes': [{'mesh': i, 'name': f'o{i}'} for i in range(len(objects))],
        'meshes': [],
        'materials': [],
        'accessors': [],
        'bufferViews': [],
    }
    blob = bytearray()

    def put(array, kind, component):
        doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': array.nbytes})
        blob.extend(array.tobytes())
        a = {'bufferView': len(doc['bufferViews']) - 1, 'componentType': component, 'count': len(array), 'type': kind}
        if kind == 'VEC3':
            a |= {'min': array.min(0).tolist(), 'max': array.max(0).tolist()}
        doc['accessors'].append(a)
        return len(doc['accessors']) - 1

    names = []
    for name, v, f in objects:
        if name not in names:
            names.append(name)
            doc['materials'].append({'name': name})
        doc['meshes'].append(
            {
                'primitives': [
                    {
                        'attributes': {'POSITION': put(v.astype('<f4'), 'VEC3', 5126)},
                        'indices': put(f.astype('<u4').ravel(), 'SCALAR', 5125),
                        'material': names.index(name),
                    }
                ]
            }
        )
    doc['buffers'] = [{'byteLength': len(blob)}]
    text = json.dumps(doc).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as out:
        out.write(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(blob)))
        out.write(struct.pack('<II', len(text), 0x4E4F534A) + text)
        out.write(struct.pack('<II', len(blob), 0x004E4942) + blob)


# ---- helpers --------------------------------------------------------------------------------------------------------


def grid(points):
    """Faces of a (rows, columns, 3) grid: outward when rows run down and columns to the viewer's right."""
    rows, cols = points.shape[:2]
    i = np.arange(rows * cols).reshape(rows, cols)
    a, b, c, d = i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()
    return points.reshape(-1, 3), np.vstack([np.c_[a, b, c], np.c_[a, c, d]])


def step(x, a, b):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def depth_map(v, f, xs, ys, front):
    """z of the outermost surface over a grid of (x, y), seen from the nose (`front` 1) or the tail (-1)."""
    best = np.full((len(ys), len(xs)), np.nan)
    gx, gy = np.meshgrid(xs, ys)
    for a, b, c in v[f]:
        lo, hi = np.minimum(np.minimum(a, b), c), np.maximum(np.maximum(a, b), c)
        i0, i1 = np.searchsorted(xs, lo[0]), np.searchsorted(xs, hi[0], 'right')
        j0, j1 = np.searchsorted(ys, lo[1]), np.searchsorted(ys, hi[1], 'right')
        if i0 >= i1 or j0 >= j1:
            continue
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12:
            continue
        x, y = gx[j0:j1, i0:i1], gy[j0:j1, i0:i1]
        u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d
        w = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d
        z = u * a[2] + w * b[2] + (1 - u - w) * c[2]
        ok = (u >= -1e-9) & (w >= -1e-9) & (u + w <= 1 + 1e-9)
        old = best[j0:j1, i0:i1]
        take = ok & (np.isnan(old) | ((z - old) * front > 0))
        old[take] = z[take]
    return best


# ---- rear bumper ----------------------------------------------------------------------------------------------------

# Plan of the bumper's widest line, from the middle to the wheel arch (the source's own): x, z.
PLAN = np.array(
    [
        [0.0, -2.303], [0.15, -2.302], [0.3, -2.299], [0.4, -2.295], [0.5, -2.287], [0.58, -2.268], [0.65, -2.234],
        [0.705, -2.186], [0.75, -2.128], [0.785, -2.06], [0.815, -1.99], [0.838, -1.92], [0.855, -1.84], [0.866, -1.76],
        [0.872, -1.69], [0.8745, -1.62], [0.875, -1.54],
    ]
)  # fmt: skip
# Side view at the rear: height, how far out the skin stands (0 = the panel under the lamps, 1 = the widest line), and
# metres added to that. A flat ledge, its edge, a leaning face, the crease and the skirt that swells to a rolled lip.
SKIN = np.array(
    [
        [0.575, -0.1, 0], [0.5735, 0.12, 0], [0.5715, 0.42, 0], [0.5685, 0.66, 0], [0.5645, 0.8, 0], [0.559, 0.885, 0],
        [0.552, 0.93, 0], [0.542, 0.958, 0], [0.525, 0.974, 0], [0.506, 0.982, 0], [0.5, 0.984, 0], [0.47, 0.992, 0],
        [0.44, 0.998, 0], [0.418, 1, 0], [0.4075, 1, 0], [0.4045, 1, -0.0008], [0.4005, 1, -0.006], [0.396, 1, -0.0068],
        [0.385, 1, -0.0062], [0.365, 1, -0.0042], [0.345, 1, -0.0022], [0.325, 1, -0.001], [0.307, 1, -0.0015], [0.291, 1, -0.0045],
        [0.277, 1, -0.0105], [0.265, 1, -0.0195], [0.255, 1, -0.031], [0.248, 1, -0.043], [0.245, 1, -0.052],
    ]
)  # fmt: skip
LOWEST = 0.245  # the rolled lower edge
RECESS = {'x': 0.257, 'top': 0.5, 'deep': 0.024}  # for the plate, open below
NOTCH = {'x': (0.268, 0.44), 'top': 0.352}  # for the tail pipe
ARCH = Curve([0.18, 0.4, 0.45, 0.49, 0.53, 0.56, 0.58], [-1.625, -1.619, -1.604, -1.588, -1.562, -1.551, -1.549])


def bumper():
    turn = np.r_[0, np.cumsum(np.hypot(*np.diff(PLAN, axis=0).T))]
    # Columns: close together at the recess, the notch and round the corner.
    at_x = Curve(PLAN[:9, 0], turn[:9])
    r = RECESS['x']
    a, b = NOTCH['x']
    marks = [0, 0.06, 0.12, 0.18, 0.225, r - 0.006, r - 0.001, r + 0.004, a, a + 0.003, a + 0.007, a + 0.013, a + 0.022]
    marks += [a + 0.035, 0.33, 0.355, 0.38, b - 0.035, b - 0.022, b - 0.013, b - 0.007, b - 0.003, b, b + 0.02, 0.49]
    side = np.unique(np.r_[at_x(marks), np.linspace(at_x(0.52), turn[-1], 34)])
    s = np.r_[-side[:0:-1], side]
    path = [Curve(turn, PLAN[:, k]) for k in (0, 1)]
    x = np.sign(s) * path[0](abs(s))
    z = path[1](abs(s))
    tangent = np.c_[path[0].derivative()(abs(s)), path[1].derivative()(abs(s))]
    out = np.c_[np.sign(s) * abs(tangent[:, 1]), -abs(tangent[:, 0])]
    out /= np.linalg.norm(out, axis=1, keepdims=True)

    # The ledge runs out towards the arch, where the bumper is flush with the wing.
    ledge = 0.094 * np.clip((-z - 1.66) / 0.5, 0, 1) ** 0.8
    # Lower edge: a little higher in the middle, up over the tail pipe.
    lower = LOWEST + 0.014 * step(-abs(x), -0.62, -0.42)
    inside = np.clip((x - a) / (b - a), 0, 1) * 2 - 1
    lower = np.maximum(lower, np.where((x > a) & (x < b), lower + (NOTCH['top'] - lower) * (1 - abs(inside) ** 5) ** 0.5, 0))

    rows = []
    knee = 0.396  # rows below it close up over the notch
    for y0, share, extra in SKIN:
        y = np.where(y0 > knee, y0, knee - (knee - y0) / (knee - LOWEST) * (knee - lower))
        d = ledge * (share - 1) + extra * (0.35 + 0.65 * np.clip(ledge / 0.05, 0, 1))
        cut = (1 - step(abs(x), r - 0.0065, r)) * (1 - step(y, RECESS['top'] - 0.004, RECESS['top'] + 0.004))
        d = d * (1 - cut) - RECESS['deep'] * cut
        px, pz = x + out[:, 0] * d, z + out[:, 1] * d
        # The last hand's breadth follows the edge of the wheel arch.
        free = -1.8
        end = z[-1]
        t = np.clip((pz - free) / (end - free), 0, 1)
        pz = np.where(pz > free, free + t * (ARCH(np.clip(y, 0.18, 0.58)) - free), pz)
        rows.append(np.c_[px, y, pz])
    skin = np.array(rows)[:, ::-1]  # from behind, left to right = +x to -x
    out = out[::-1]
    # rolled in underneath, and a wall round the notch and the arch
    under = skin[-1].copy()
    under[:, 0] -= out[:, 0] * 0.03
    under[:, 2] -= out[:, 1] * 0.03
    under[:, 1] += 0.004
    far = under.copy()
    far[:, 0] *= 0.9
    far[:, 2] = np.maximum(far[:, 2] + 0.05, -1.9)
    far[:, 1] = np.maximum(far[:, 1], 0.262)
    parts = [('kit:body', *grid(np.array([*skin, under]))), ('kit:gap', *grid(np.array([under, far])))]
    for k, sign in ((-1, 1), (0, -1)):
        edge = skin[:, k]
        back = edge + [0.03 * sign, 0, -0.004]
        wall = np.stack([edge, back] if sign > 0 else [back, edge], axis=1)
        parts.append(('kit:gap', *grid(wall)))
    return parts


# ---- fog lamp openings ----------------------------------------------------------------------------------------------

FOG = 0.5, 0.32, 0.076  # centre (x, y) and radius of the round opening


def fog_skin(front):
    """The bumper's face round the opening as a smooth surface: z(x, y)."""
    cx, cy, r = FOG
    xs, ys = np.linspace(cx - 1.35 * r, cx + 1.3 * r, 40), np.linspace(cy - 1.3 * r, cy + 1.3 * r, 40)
    z = depth_map(front[1], front[2], xs, ys, 1)
    gx, gy = np.meshgrid(xs - cx, ys - cy)
    terms = lambda x, y: np.stack([np.ones_like(x), x, y, x * x, x * y, y * y, x**3, x * x * y, x * y * y, y**3], -1)
    ok = ~np.isnan(z)
    fit = np.linalg.lstsq(terms(gx[ok], gy[ok]), z[ok], rcond=None)[0]
    return lambda x, y: terms(np.asarray(x) - cx, np.asarray(y) - cy) @ fit


def fog_plane(front):
    """The lamp's front as a plane z(x, y): it leans with the bumper's face, its bezel a few millimetres proud of it all round."""
    t = np.linspace(0, 2 * np.pi, 73)
    cx, cy, r = FOG
    x, y = r * np.cos(t[1:]), r * np.sin(t[1:])
    fit = np.linalg.lstsq(np.stack([np.ones_like(x), x, y], -1), fog_skin(front)(cx + x, cy + y), rcond=None)[0]
    return lambda px, py: fit[0] + 0.001 + fit[1] * (np.asarray(px) - cx) + fit[2] * (np.asarray(py) - cy)


def fog_openings(front):
    """Cuts both openings in the bumper (`front`, returned) and gives each a rolled edge and a dark wall down to its lamp."""
    cx, cy, r = FOG
    skin, plane = fog_skin(front), fog_plane(front)
    name, v, f = front
    t = np.linspace(0, 2 * np.pi, 49)
    p = v[f]
    mid = p.mean(1)
    reach = np.hypot(abs(mid[:, 0]) - cx, mid[:, 1] - cy)
    size = np.linalg.norm(p - mid[:, None], axis=2).max(1)
    close = (reach < r + size) & (abs(mid[:, 2] - skin(abs(mid[:, 0]), mid[:, 1])) < 0.03)
    kept = [p[~close]]
    for tri in p[close]:
        side = np.sign(tri[:, 0].mean())
        left = [tri]
        for a, b in zip(t, t[1:]):  # off the circle one side at a time, what is left lies in the opening
            m = (a + b) / 2
            out = np.array([side * np.cos(m), np.sin(m)])
            rest = []
            for poly in left:
                d = (poly[:, :2] - [side * cx, cy]) @ out - r * np.cos((b - a) / 2)
                for keep, into in ((1, kept), (-1, rest)):
                    ring = []
                    for k in range(len(poly)):
                        j = (k + 1) % len(poly)
                        if d[k] * keep >= 0:
                            ring.append(poly[k])
                        if d[k] * d[j] < 0:
                            ring.append(poly[k] + (poly[j] - poly[k]) * d[k] / (d[k] - d[j]))
                    if len(ring) > 2:
                        if keep > 0:
                            into.append(np.array([[ring[0], ring[k], ring[k + 1]] for k in range(1, len(ring) - 1)]))
                        else:
                            into.append(np.array(ring))
            left = rest
    p = np.concatenate(kept)
    p = p[np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) > 1e-10]
    ring = lambda q, high: np.stack([cx + q * np.cos(t), cy + q * np.sin(t), skin(cx + q * np.cos(t), cy + q * np.sin(t)) + high], -1)
    lip = [ring(r + a, h) for a, h in ((0.008, -0.0006), (0.0065, 0.0012), (0.004, 0.0024), (0.0015, 0.0022), (0, 0.0008), (-0.0006, -0.0015), (-0.0006, -0.005))]
    well = ring(r - 0.0006, 0)
    well[:, 2] = plane(well[:, 0], well[:, 1]) - 0.016
    parts = []
    for kind, rows in (('kit:body', lip), ('kit:gap', [lip[-1], well])):
        a, b = grid(np.array(rows))
        n = np.cross(a[b[:, 1]] - a[b[:, 0]], a[b[:, 2]] - a[b[:, 0]])
        toward = a[b].mean(1) - [cx, cy, 0]
        turn = n[:, 2].sum() < 0 if kind == 'kit:body' else (n[:, :2] * toward[:, :2]).sum() > 0
        b = b[:, ::-1] if turn else b
        parts += [(kind, a, b), (kind, a * [-1, 1, 1], b[:, ::-1])]
    return (name, p.reshape(-1, 3), np.arange(len(p) * 3).reshape(-1, 3)), parts


def fill(grid_):
    """A height map with its empty cells set to the nearest known one."""
    at = distance_transform_edt(np.isnan(grid_), return_distances=False, return_indices=True)
    return grid_[tuple(at)]


def facing(name, rows, way):
    """A (rows, columns, 3) grid as one object whose faces look `way`."""
    v, f = grid(np.asarray(rows))
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]).sum(0)
    return name, v, f if n @ way > 0 else f[:, ::-1]


# ---- bonnet scoop and the boot's spoiler base -----------------------------------------------------------------------


def scoop(bonnet):
    """The low, wide scoop: a raised lip all round, a cover rising to a rounded mouth that leans back, a fin in the middle of
    its floor and a dark duct with four upright vanes and mesh."""
    front, wide, high = 1.585, 0.208, 0.045
    v = bonnet[1]
    xs, zs = np.linspace(-0.3, 0.3, 41), np.linspace(1.2, 1.7, 41)
    y = depth_map(v[:, [0, 2, 1]], bonnet[2], xs, zs, 1)
    gx, gz = np.meshgrid(xs, zs)
    terms = lambda x, z: np.stack([np.ones_like(x), z - 1.4, x * x, (z - 1.4) ** 2, x * x * (z - 1.4)], -1)
    ok = ~np.isnan(y)
    fit = np.linalg.lstsq(terms(gx[ok], gz[ok]), y[ok], rcond=None)[0]
    on = lambda x, z, h: np.stack([x, terms(x, z) @ fit + h, z], -1)
    out = []
    # the lip on the bonnet
    t = np.linspace(0, 2 * np.pi, 145)
    ring = lambda in_, h: on(
        (0.262 - in_) * np.sign(np.cos(t)) * abs(np.cos(t)) ** 0.42, front - 0.13 + (0.182 - in_) * np.sign(np.sin(t)) * abs(np.sin(t)) ** 0.5, h
    )
    out.append(facing('kit:body', [ring(a, h) for a, h in ((-0.003, -0.002), (0, 0.001), (0.002, 0.0038), (0.006, 0.0056), (0.012, 0.006), (0.03, 0.006), (0.06, 0.006), (0.18, 0.006))], (0, 1, 0)))
    # the cover: cross-sections from its tail to the mouth, whose edge rolls in to the duct
    a = np.linspace(0, np.pi, 61)
    section = lambda w, h: (w * np.sign(np.cos(a)) * abs(np.cos(a)) ** 0.6, h * np.sin(a) ** 0.6)

    def row(back, w, h):
        x, up = section(w, h)
        return on(x, front - back - 0.028 * (x / wide) ** 2 * (1 - min(back / 0.2, 1)) - 0.03 * (up / high) ** 1.5 * step(back, 0.2, 0), 0.0055 + up)

    tail = np.linspace(0.285, 0.004, 22)
    rows = [row(b, wide * (1.03 - 0.03 * step(b, 0.3, 0)), 0.0004 + high * step(b, 0.3, 0.02)) for b in tail]
    rows += [row(b, wide - i, high - i) for b, i in ((0.0012, 0.0004), (0, 0.0022), (0, 0.0048), (0.0015, 0.0068), (0.005, 0.008), (0.014, 0.0084))]
    out.append(facing('kit:body', rows, (0, 1, 0)))
    w, h = wide - 0.0084, high - 0.0084
    out.append(facing('kit:duct', [row(b, w, h) for b in (0.014, 0.035, 0.062)], (0, -1, 0)))
    x, up = section(w, h)
    bend = lambda x: 0.026 * (x / wide) ** 2
    out.append(facing('kit:mesh', [on(x, front - 0.06 - bend(x), 0.0055 + up * k) for k in (1, 0.6, 0.3, 0)], (0, 0, 1)))
    floor = np.linspace(-1, 1, 21) * (wide - 0.01)
    out.append(facing('kit:body', [on(floor, front - b - bend(floor), 0.0066) for b in (0.002, 0.02)], (0, 1, 0)))
    out.append(facing('kit:duct', [on(floor, front - b - bend(floor), 0.0066) for b in (0.02, 0.065)], (0, 1, 0)))
    # the vanes: thin plates from the floor to the roof, their front edges a little inside the mouth
    for at in (-0.147, -0.074, 0.074, 0.147):
        roof = h * (1 - (abs(at) / w) ** (2 / 0.6)) ** 0.3
        plate = []
        for side, back in ((-1, 0.063), (-1, 0.012), (-0.5, 0.0105), (0.5, 0.0105), (1, 0.012), (1, 0.063)):
            up = np.linspace(0, roof, 5)
            plate.append(on(np.full(5, at + side * 0.0016), front - back - bend(at) - 0.03 * (up / high) ** 1.5, 0.006 + up))
        out.append(facing('kit:vane', plate, (0, 0, 1)))
    # the fin: a ridge that rises from the lip into the duct
    along = np.linspace(0, 1, 9)
    ridge = []
    for a in np.linspace(-1, 1, 9):
        half = 0.007 + 0.016 * along
        ridge.append(on(a * half, front + 0.012 - 0.05 * along, 0.0055 + 0.021 * along**1.3 * np.cos(a * np.pi / 2) ** 1.2))
    out.append(facing('kit:body', ridge, (0, 1, 0)))
    return out


# The raised edge's cross-section: (metres ahead of the boot's rear edge, height over the boot).
RIDGE = [
    (0.017, -0.012), (0.0165, 0), (0.017, 0.01), (0.0185, 0.022), (0.0205, 0.0315), (0.023, 0.0355), (0.027, 0.0378), (0.034, 0.0385),
    (0.055, 0.037), (0.09, 0.031), (0.13, 0.0215), (0.17, 0.011), (0.205, 0.003), (0.22, -0.003),
]  # fmt: skip


def boot(skins):
    """The boot from above and behind: height(z, x) and the z(x) of its rear edge."""
    v = np.vstack([o[1] for o in skins])
    f = np.vstack([o[2] + n for o, n in zip(skins, np.cumsum([0] + [len(o[1]) for o in skins[:-1]]))])
    keep = (v[f][:, :, 2].min(1) < -1.7) & (v[f][:, :, 1].max(1) > 0.8)
    f = f[keep]
    xs, zs = np.linspace(-0.66, 0.66, 67), np.linspace(-2.25, -1.75, 101)
    lie = RegularGridInterpolator((zs, xs), fill(depth_map(v[:, [0, 2, 1]], f, xs, zs, 1)), bounds_error=False, fill_value=None)
    xs = np.linspace(-0.6, 0.6, 61)
    rear = depth_map(v, f, xs, np.array([0.878, 0.88, 0.882]), -1)[1]
    return lambda z, x: lie(np.stack([z, x], -1)), np.polynomial.Polynomial.fit(xs, rear, 6)


def spoiler(skins):
    """The raised edge across the boot from one leg of the wing to the other, with the third brake light in its rear face."""
    lie, edge = boot(skins)
    x = np.linspace(-0.6, 0.6, 97)
    shape = RIDGE

    def at(x, deep, h):
        z = edge(x) + deep
        return np.stack([x, lie(np.maximum(z, edge(x) + 0.034), x) + h, z], -1)

    out = [facing('kit:body', [at(x, d, h) for d, h in shape], (0, 1, -0.5))]
    # the lamp: a dark seal and a red lens
    for name, w, y0, y1, proud in (('kit:gap', 0.168, 0.0085, 0.0275, 0.0008), ('kit:brakestripred', 0.165, 0.0105, 0.0255, 0.0024)):
        t = np.linspace(0, 1, 7)
        x = np.linspace(-w, w, 41)
        round_ = np.sqrt(np.clip(1 - np.clip((abs(x) - w + 0.008) / 0.008, 0, 1) ** 2, 0.02, 1))
        rows = []
        for k in t:
            h = (y0 + y1) / 2 + (k - 0.5) * (y1 - y0) * round_
            deep = np.interp(h, [s[1] for s in shape[1:5]], [s[0] for s in shape[1:5]])
            z = edge(x) + deep - proud * np.sin(np.pi * np.clip(k, 0.08, 0.92)) ** 0.5
            rows.append(np.stack([x, lie(edge(x) + 0.034, x) + h, z], -1))
        out.append(facing(name, rows, (0, 0, -1)))
    return out


def wing_legs(wing, skins):
    """The wing (returned) with its legs drawn back to the boot's corners, and their lower ends: flush with the raised edge
    behind, which they wrap, and flared out over the boot on the inside."""
    lie, edge = boot(skins)
    cut_at = 1.0
    name, v, f = wing
    v = v.copy()
    low = (abs(v[:, 0]) > 0.5) & (v[:, 1] < 1.16)
    ahead = np.interp(v[:, 1], [0.97, 1.15], [-1.81, -1.98])
    behind = np.interp(v[:, 1], [0.97, 1.15], [-2.073, -2.207])
    back = np.clip((ahead - v[:, 2]) / (ahead - behind), 0, 1)
    v[low, 2] -= (back * np.interp(v[:, 1], [cut_at, 1.15], [0.068, 0]))[low]
    # cut level: the upper part stays, its outline goes on downwards from the same points
    split = lambda p, q: [p + (q - p) * k / n for n in [max(1, int(np.ceil(np.linalg.norm(q - p) / 0.014)))] for k in range(n + 1)]
    kept, sides = [], []
    for tri in v[f]:
        d = tri[:, 1] - cut_at
        if (d >= 0).all():
            kept.append(tri)
            continue
        if (d < 0).all():
            continue
        i = next(i for i in range(3) if d[i] >= 0 and d[(i + 1) % 3] < 0)  # the outline leaves the upper part after this corner
        ring = [tri[k % 3] for k in range(i + 1, i + 4) if d[k % 3] >= 0]
        j = next(j for j in range(3) if d[j] < 0 and d[(j + 1) % 3] >= 0)
        meet = lambda m: tri[m] + (tri[(m + 1) % 3] - tri[m]) * d[m] / (d[m] - d[(m + 1) % 3])
        level = split(meet(i), meet(j))
        ring += level
        kept += [[ring[0], ring[k], ring[k + 1]] for k in range(1, len(ring) - 1)]
        if level[0][0] > 0:
            sides.append([level[0], level[-1]])
    line = [sides.pop(0)]
    while sides:
        ends = np.array([[np.linalg.norm(e - line[-1][1]) for e in side] for side in sides])
        i, k = np.unravel_index(ends.argmin(), ends.shape)
        side = sides.pop(i)
        line.append([side[k], side[1 - k]])
    loop = [p for a, b in line for p in split(a, b)[:-1]]
    loop = np.array(loop)[:, [0, 2]]
    if np.sum(loop[:, 0] * np.roll(loop[:, 1], -1) - np.roll(loop[:, 0], -1) * loop[:, 1]) < 0:
        loop = loop[::-1]
    x, z = loop.T
    along = np.roll(loop, -1, 0) - np.roll(loop, 1, 0)
    out = np.c_[along[:, 1], -along[:, 0]] / np.linalg.norm(along, axis=1)[:, None]
    inner = step(-out[:, 0], 0.2, 0.9) * step(z - z.min(), 0.028, 0.06)  # (at the back it goes straight down behind the raised edge)
    rear = edge(0.6) + RIDGE[1][0] - 0.009
    # downwards it goes on the way it came: the front edge forwards, the rear edge back in to the boot's edge
    back = (z.max() - z) / (z.max() - z.min())
    slide = np.c_[np.full_like(x, 0.007), 0.034 * (1 - back) + (rear - z.min()) * back]
    foot_z = z + slide[:, 1]
    wrap = step(-foot_z, -rear - 0.07, -rear - 0.01) * (1 - inner)
    flare = 0.004 + 0.066 * inner * step(z.max() - z, 0, 0.13)

    def ground(px, pz):
        deep = pz - edge(px)
        ridge = np.interp(deep, [r[0] for r in RIDGE[7:]], [r[1] for r in RIDGE[7:]])
        return lie(np.maximum(pz, edge(px) + 0.034), px) + np.maximum(ridge, 0) * inner - 0.0015 - 0.011 * wrap

    low = ground(x + slide[:, 0], foot_z)
    rise = np.minimum(0.01 + 0.038 * inner, cut_at - 0.006 - low)
    rows = []
    for k, turn in [(k, 0) for k in np.linspace(0, 1, 6)] + [(1, t) for t in np.radians(np.linspace(9, 90, 10))]:
        y = cut_at + (low + rise - cut_at) * k - rise * np.sin(turn)
        far = 1 - ((y - low) / (cut_at - low)) ** 2
        px = x + slide[:, 0] * far + out[:, 0] * flare * (1 - np.cos(turn))
        pz = z + slide[:, 1] * far + out[:, 1] * 0.004 * (1 - np.cos(turn))
        rows.append(np.c_[px, y + (ground(px, pz) - low) * np.sin(turn), pz])
    rows = np.array(rows)
    leg = facing_out(np.concatenate([rows, rows[:, :1]], 1), out)
    legs = [('kit:body', *leg), ('kit:body', leg[0] * [-1, 1, 1], leg[1][:, ::-1])]
    kept = np.array(kept)
    return (name, kept.reshape(-1, 3), np.arange(len(kept) * 3).reshape(-1, 3)), legs


def facing_out(rows, out):
    v, f = grid(rows)
    n = np.cross(v[f[0, 1]] - v[f[0, 0]], v[f[0, 2]] - v[f[0, 0]])
    return v, f if n[0] * out[0, 0] + n[2] * out[0, 1] > 0 else f[:, ::-1]


# ---- bonnet vents ---------------------------------------------------------------------------------------------------


def vents(bonnet):
    """An oval plate with two slots across it on each side of the scoop, standing a few millimetres proud."""
    cx, cz, a, b = 0.415, 1.6, 0.104, 0.046
    # the bonnet from above: height over (x, z)
    top = bonnet[1][:, [0, 2, 1]]
    xs, zs = np.linspace(cx - 0.12, cx + 0.12, 30), np.linspace(cz - 0.09, cz + 0.09, 24)
    y = fill(depth_map(top, bonnet[2], xs, zs, 1))
    lie = RegularGridInterpolator((zs, xs), y, bounds_error=False, fill_value=None)

    def on(u, v, high):
        """(u, v) in the vent's frame (u outboard, v to the nose; its outer end lies further back)."""
        v = v - 0.16 * u
        return np.stack([cx + u, lie(np.stack([cz + v, cx + u], -1)) + high + 0.0015, cz + v], -1)

    # its rounded edge
    t = np.linspace(0, 2 * np.pi, 97)
    power = lambda w, k: np.sign(w) * abs(w) ** k
    ring = lambda in_, high: on((a - in_) * power(np.cos(t), 0.5), (b - in_) * power(np.sin(t), 0.6), high)
    parts = [('kit:body', np.array([ring(d, h) for d, h in ((-0.003, -0.002), (0, 0.0012), (0.0015, 0.004), (0.004, 0.0056), (0.008, 0.006))]))]
    # the plate, let down to dark mesh in the slots: columns and rows run along the slots' edges
    a, b, wall, slot, half = a - 0.008, b - 0.008, 0.0012, (0.007, 0.0245), 0.068
    v = np.unique(np.r_[b * np.sin(np.linspace(-np.pi / 2, np.pi / 2, 25)), [s * e for s in (1, -1) for e in (slot[0], slot[0] + wall, slot[1] - wall, slot[1])]])
    wide = a * np.clip(1 - (abs(v) / b) ** (2 / 0.6), 0, 1) ** 0.25
    end = np.minimum(half, wide * 0.9)
    u = np.stack([*(-wide + (wide - end) * k for k in (0, 0.5, 1)), -end + np.minimum(wall, end / 9)], 1)
    u = np.concatenate([u, np.linspace(-1, 1, 15)[None, 1:-1] * (end[:, None] - 0.003), -u[:, ::-1]], 1)
    inside = np.minimum(abs(v) - slot[0], slot[1] - abs(v))[:, None]
    down = np.clip(np.minimum(inside, half - abs(u)) / wall, 0, 1)
    parts.append(('kit:body', on(u, np.broadcast_to(v[:, None], u.shape), 0.006 - 0.0055 * down)))
    u = np.linspace(-half, half, 15)
    for side in (1, -1):
        parts.append(('kit:mesh', np.array([on(u, np.full_like(u, side * e), 0.0016) for e in slot])))
    out = []
    for name, rows in parts:
        v, f = grid(rows)
        up = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])[:, 1].sum()
        f = f if up > 0 else f[:, ::-1]
        out += [(name, v, f), (name, v * [-1, 1, 1], f[:, ::-1])]
    return out


# ---- lamps ----------------------------------------------------------------------------------------------------------


class Lens:
    """A lamp's cover on the car's left as a smooth surface: z over (x, y) and its lower and upper edge over x."""

    def __init__(self, cover, front, x0, x1):
        self.front = front
        xs, ys = np.linspace(x0, x1, 150), np.linspace(0.5, 0.84, 200)
        z = depth_map(cover[1], cover[2], xs, ys, front)
        gx, gy = np.meshgrid(xs, ys)
        self.mid = (x0 + x1) / 2, np.nanmean(np.where(np.isnan(z), np.nan, gy))
        ok = ~np.isnan(z)
        # the rounded rim bends away: fit the face only
        inner = ok & np.roll(ok, 8, 0) & np.roll(ok, -8, 0)
        self.fit = np.linalg.lstsq(self.terms(gx[inner], gy[inner]), z[inner], rcond=None)[0]
        self.skin = RegularGridInterpolator((ys, xs), fill(z), bounds_error=False, fill_value=None)
        has = ok.any(0)
        low = np.where(ok, gy, np.inf).min(0)[has]
        high = np.where(ok, gy, -np.inf).max(0)[has]
        smooth = lambda v: np.convolve(np.pad(v, 4, 'edge'), np.ones(9) / 9, 'valid')
        self.low, self.high = Curve(xs[has], smooth(low)), Curve(xs[has], smooth(high))
        self.x = xs[has][[0, -1]]

    def terms(self, x, y):
        p, q = (x - self.mid[0]) / 0.2, (y - self.mid[1]) / 0.08
        return np.stack([p**i * q**j for i in range(7) for j in range(3)], -1)

    def z(self, x, y):
        z = self.terms(x, y) @ self.fit
        # never through the cover where its rim rolls away
        return z - self.front * np.maximum((z - self.skin(np.stack(np.broadcast_arrays(y, x), -1)).reshape(np.shape(z))) * self.front - 0.0004, 0)

    def at(self, x, y, back):
        """A point `back` metres inside the cover, along its normal for the first 12 mm and straight in after that."""
        e = 1e-4
        n = np.stack([-(self.z(x + e, y) - self.z(x - e, y)) / (2 * e), -(self.z(x, y + e) - self.z(x, y - e)) / (2 * e), np.ones_like(x)], -1)
        n *= self.front / np.linalg.norm(n, axis=-1, keepdims=True)
        skin = np.minimum(back, 0.012)
        return np.stack([x, y, self.z(x, y)], -1) - n * skin[..., None] - np.stack([0 * x, 0 * x, self.front * (back - skin)], -1)


def lamp_boxes(head, tail):
    """The black boxes the lamps sit in, both sides: a lip behind the bodywork's edge, walls and a back."""
    left = []
    for lens, deep in ((Lens(head, 1, 0.34, 0.812), 0.1), (Lens(tail, -1, 0.36, 0.83), 0.062)):
        x = np.linspace(lens.x[0], lens.x[1], 60)
        share = np.linspace(0, 1, 8)[:, None]
        px, py = np.broadcast_to(x, (8, 60)), lens.high(x) + (lens.low(x) - lens.high(x)) * share
        plate = lens.at(px, py, np.full_like(px, deep))
        left.append(facing('kit:gap', plate, (0, 0, lens.front)))
        rim = lambda g: np.concatenate([g[0], g[1:, -1], g[-1, -2::-1], g[-2:0:-1, 0], g[:1, 0]])
        edge = rim(lens.at(px, py, np.full_like(px, 0.0015)))
        out = edge[:, :2] - [lens.x.mean(), edge[:, 1].mean()]
        wide = np.where(edge[:, 1] < lens.mid[1], 0.013, 0.005)  # the gap is widest below, and closed round the corner
        wide = (wide * np.clip((0.74 - edge[:, 0]) / 0.05, 0, 1) - 0.004 * (edge[:, 0] > 0.74))[:, None]
        lip = np.c_[edge[:, :2] + wide * out / np.linalg.norm(out, axis=1, keepdims=True), edge[:, 2] - lens.front * 0.02]
        v, f = grid(np.array([lip, edge, rim(plate)]))
        left.append(('kit:gap', v, np.concatenate([f, f[:, ::-1]])))
    return left + [(n, v * [-1, 1, 1], f[:, ::-1]) for n, v, f in left]


# Where red meets clear on the tail lamp: level, then down round the outer end (x from the middle, height).
SEAM = Curve([0.3, 0.6, 0.66, 0.7, 0.735, 0.765, 0.785, 0.8, 0.83], [0.7, 0.7, 0.698, 0.693, 0.683, 0.664, 0.645, 0.625, 0.6])


# ---- all of it ------------------------------------------------------------------------------------------------------

FRONT_LIP = 0.142  # height of the front bumper's lower edge in the middle
# The front bumper's face leans in under its upper edge: metres drawn back at the lower edge, over |x|.
TUCK_X, TUCK = [0, 0.36, 0.5, 0.6, 0.65, 0.74, 0.85], [0.048, 0.05, 0.052, 0.068, 0.078, 0.08, 0.075]
TUCK_TOP, TUCK_FULL = 0.47, 0.23  # heights between which the face leans
# Behind the rear arch lengths shrink by 7 % (the last 0.64 m).
TAIL_FROM, TAIL_SCALE = -1.663, 0.926
WING_BACK = 0.09  # the wing moves back on the boot, its blade ends level with the bumper


def shorten(z):
    return np.where(z < TAIL_FROM, TAIL_FROM + (z - TAIL_FROM) * TAIL_SCALE, z)


def fit_body(objects):
    """The source's proportions where they are off the real car's: a front bumper too deep, too wide and swollen low down, a wing low and far forward."""
    for i in (3, 19, 20, 21, 23):
        v = objects[i][1]
        low = v[:, 1] < 0.5
        # the lip, rising round the corner to the wheel arch
        lip = FRONT_LIP + 0.055 * step(abs(v[low, 0]), 0.6, 0.86) * step(-v[low, 2], -2.12, -1.65)
        v[low, 1] = 0.5 - (0.5 - v[low, 1]) * (0.5 - lip) / 0.395
        # flush with the wing at the wheel arch
        v[:, 0] -= np.sign(v[:, 0]) * 0.022 * step(abs(v[:, 0]), 0.6, 0.86) * step(-v[:, 2], -2.1, -1.8)
    # the arch liners end with the bumper
    for i in (28, 29):
        v = objects[i][1]
        ahead = v[:, 2] > 1.5
        v[ahead, 1] = np.maximum(v[ahead, 1], 0.2)
    # The source's face swells forward below the upper edge, most at the corners; the real one leans in.
    for _, v, _ in objects:
        share = np.clip((TUCK_TOP - v[:, 1]) / (TUCK_TOP - TUCK_FULL), 0, 1) * step(v[:, 2], 1.72, 1.92)
        v[:, 2] -= share * np.interp(abs(v[:, 0]), TUCK_X, TUCK)
    v = objects[31][1]
    v[:, 1] = np.where(v[:, 1] > 0.93, 0.93 + (v[:, 1] - 0.93) * 1.28, v[:, 1])
    v[:, 2] -= WING_BACK


def main(source, target):
    objects = read(source)
    fit_body(objects)
    head, tail = objects[22], objects[30]
    objects[3], fogs = fog_openings(objects[3])
    objects[31], legs = wing_legs(objects[31], [objects[4], objects[2]])
    ours = bumper() + fogs + legs + scoop(objects[0]) + vents(objects[0]) + spoiler([objects[4], objects[2]]) + lamp_boxes(head, tail)
    # The post of the grille's badge goes: without its badge it only cuts the grille in two.
    name, v, f = objects[3]
    mid = v[f].mean(1)
    post = (abs(mid[:, 0]) < 0.066) & (v[f][:, :, 1].max(1) > 0.5265) & (mid[:, 1] < 0.627)
    foot = (abs(v[:, 0]) < 0.07) & (v[:, 1] > 0.5245) & (v[:, 1] < 0.53) & (v[:, 2] > 2.05)
    v[foot, 1] = 0.5245
    objects[3] = name, v, f[~post]
    under = [[(x, 0.5237, z) for x in (-0.07, 0, 0.07)] for z in (2.055, 2.094)]
    ours.append(facing('kit:body', under, (0, 1, 0)))  # behind the pinholes that leaves
    kept = [o for i, o in enumerate(objects) if i not in DROP]
    # The floor's rolled rear edge stays inside the bumper; only its middle hangs below.
    v = objects[47][1]
    back = v[:, 2] < -1.63
    v[back] = np.c_[v[back, 0] * 0.965, np.maximum(v[back, 1], np.where(abs(v[back, 0]) > 0.45, 0.262, 0.188)), -1.63 + (v[back, 2] + 1.63) * 0.93]
    for _, v, _ in kept + ours:
        v[:, 2] = shorten(v[:, 2])
    write(target, kept + ours)
    print(f'kit: {sum(len(f) for _, _, f in ours)} triangles of ours, {len(kept)} source objects; wrote {target}')


if __name__ == '__main__':
    main(*sys.argv[1:3])
