"""Tail lamp with its real depth: the model's own lamp dish as a polished reflector behind the model's own cover in red.

    python scripts/car-model/glb-tail-lamp.py <car>/model.source.json <source.glb>

Run after glb-src-parts.py (and bake-lamp-ao.py), before park-lods.mjs. For source models whose lamp is a dish with its colours
painted on, under a clear cover: painted red it reads as a sticker, however it glows. Both shapes stay the model's, the
colour moves to where the real lamp has it. Writes three parts (cars/shared/part-materials.ts), both lamps in each:

- `tailbowl`: the dish, silver, with stepped ribs, a bulb and a dark seal along the cover's edge.
  COLOR_0 = how open each point is to the sky (the game has no ambient occlusion on cars), TEXCOORD_0 = metres (the
  reflector's facets), TEXCOORD_1 = (how much of the stop / tail bulb it shows, of the reversing bulb).
- `tailred`: the cover over the red part, a filter that lets only red through.
- `tailgloss`: the whole cover, its reflections only.

Config (x > 0 lamp, mirrored; model space):

    "tailLamp": {
      "bowl": {"node": "<primitive>", "z": [-3, 0]},
      "cover": {"node": "<primitive>", "poly": [[x, y], ...]},   # triangles centred in this outline seen from behind
      "view": [0.55, 0.45, -0.75],         # looking at the lamp: the outlines below are (right, up) metres in this view from `origin`
      "origin": [x, y, z],
      "clear": [[[u, v], ...], ...],       # convex outlines of the clear windows in the cover
      "ribs": {"y": [y0, y1], "count": 5, "depth": 0.006},   # stepped ribs across the red block of the dish
      "bulb": {"at": [x, y, z], "radius": 0.011, "near": 0.036, "fill": 0.22, "top": 0.985},   # `at` = its tip; full light
                                           # within `near`, `fill` = what the whole block gets, none above `top` (y)
      "reverse": {"at": [x, y, z], "y": [y0, y1], "near": 0.035, "fill": 0.2}   # no `radius` = no glass to see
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
ao = load('ao', 'bake-lamp-ao.py')
EDGE = 0.014  # metres: longest edge of the triangles of the dish's ribs (the light and shade are per vertex)
RED_SHADE = 0.5
SEAL = 0.003  # metres
FACETS = 1.6  # the shared facet texture (6 mm) this much finer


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


def refine(tris, edge=EDGE):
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


def ribbed(tris, ribs, cover):
    """The dish with stepped ribs across `ribs.y`: each rib leans out towards its lower edge, a short step under it."""
    y0, y1 = ribs['y']
    pitch = (y1 - y0) / ribs['count']
    rims = edges_of(tris[:, :, :3])
    glass = np.unique(np.round(refine(cover, 0.004)[:, :, :3].reshape(-1, 3), 5), axis=0)
    # Where bands meet, the surface is cut so each keeps its own edge.
    bands, rest = [], tris
    for k in range(ribs['count'] + 1):
        below, rest = split(rest, rest[:, :, 1] - (y0 + k * pitch))
        bands.append(below)
    parts = [bands[0], rest]

    def out(p, k):
        """How far rib `k` stands out at `p` (xyz + normal): nothing at the dish's rims and folds."""
        fade = np.clip((distance(p[:, :3], rims) - 0.002) / 0.012, 0, 1)
        room = np.concatenate(
            [np.linalg.norm(c[:, None] - glass, axis=2).min(1) for c in np.array_split(p[:, :3], 1 + len(p) // 500)]
        )
        most = np.minimum(ribs['depth'], 0.4 * room)  # stays behind the cover
        return most * fade * fade * (3 - 2 * fade) * np.clip((y0 + (k + 1) * pitch - p[:, 1]) / pitch, 0, 1)

    for k in range(ribs['count']):
        t = refine(bands[k + 1]).reshape(-1, 6)
        n = unit(t[:, 3:])
        h = out(t, k)
        moved = t[:, :3] + n * h[:, None]
        up = unit(np.array([0, 1.0, 0]) - n * n[:, 1:2])
        slope = -h / np.maximum(y0 + (k + 1) * pitch - t[:, 1], 1e-4)
        parts.append(np.hstack([moved, unit(n - up * slope[:, None])]).reshape(-1, 3, 6))
        # The step under the rib, from its lower edge back to the dish (rib k - 1 ends there flush).
        edge = np.abs(t[:, 1] - (y0 + k * pitch)).reshape(-1, 3) < 1e-6
        for c, on in zip(np.arange(len(t)).reshape(-1, 3), edge):
            if on.sum() != 2:
                continue
            i = next(i for i in range(3) if on[i] and on[(i + 1) % 3])
            a, b = c[i], c[(i + 1) % 3]
            down = -up[[a, b]]
            low = np.hstack([t[[a, b], :3], down])
            high = np.hstack([moved[[a, b]], down])
            if max(h[a], h[b]) > 1e-4:
                parts.append(np.array([[high[1], high[0], low[0]], [high[1], low[0], low[1]]]))
    # The light falls off over the ribs; the rest of the dish is lit evenly enough for larger triangles.
    return np.concatenate([refine(np.concatenate(parts[:2]), 0.022)] + parts[2:])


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


def lit(points, normals, bulb):
    """Share of `bulb` a reflector shows at each point: full beside it, fading with the square of the distance."""
    to = np.array(bulb['at'], float) - points
    d = np.linalg.norm(to, axis=1)
    facing = 0.35 + 0.65 * np.clip((to * normals).sum(1) / np.maximum(d, 1e-6), 0, 1)
    return np.minimum(1, (bulb['near'] / np.maximum(d, 1e-6)) ** 2) * facing + bulb['fill'] * facing


def inside(x, y, poly):
    hit = False
    for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) / (y1 - y0) * (x1 - x0):
            hit = not hit
    return hit


def append(path, parts):
    """Append {name: (tris, attributes per corner)} to the GLB, mirrored to the other side too."""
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
        # x, y, z, nx, ny, nz [, u, v, open, bulb, reverse]
        flat = corners.reshape(-1, corners.shape[2])
        other = corners[:, ::-1].reshape(-1, corners.shape[2]).copy()
        other[:, [0, 3]] *= -1
        flat = np.vstack([flat, other])
        flat[:, 8:] = np.round(flat[:, 8:], 2)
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
            attributes['TEXCOORD_1'] = accessor(np.ascontiguousarray(rows[:, 9:11]), 'VEC2', 5126, 34962)
            attributes['COLOR_0'] = accessor(np.ascontiguousarray(rows[:, [8, 8, 8]]), 'VEC3', 5126, 34962)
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


def main():
    cfg = json.load(open(sys.argv[1], encoding='utf-8'))
    lamp = cfg['tailLamp']
    scale, offset = cfg.get('scale', 1.0), np.array(cfg.get('offset', [0, 0, 0]), float)

    # --- the dish ---------------------------------------------------------------------------------------------------
    pos, nrm = source(sys.argv[2], lamp['bowl']['node'], scale, offset)
    mid = pos.mean(1)
    keep = (mid[:, 0] > 0) & (mid[:, 2] >= lamp['bowl']['z'][0]) & (mid[:, 2] <= lamp['bowl']['z'][1])
    dish = np.concatenate([pos, nrm], 2)[keep]
    view = unit(np.array(lamp['view'], float))
    right = unit(np.cross([0, 1.0, 0], view))
    up = np.cross(view, right)

    # --- the cover: the clear windows cut out of the red ---------------------------------------------------------------
    pos, nrm = source(sys.argv[2], lamp['cover']['node'], scale, offset)
    mid = pos.mean(1)
    keep = [bool(z < -1) and inside(x, y, lamp['cover']['poly']) for x, y, z in mid]
    cover = np.concatenate([pos, nrm], 2)[keep]
    bowl = ribbed(dish, lamp['ribs'], cover)
    # A dark seal along the cover's edge: the silver must not show beside the red.
    edge = edges_of(cover[:, :, :3], folds=False)
    ring, bowl = split(bowl, distance(bowl.reshape(-1, 6)[:, :3], edge).reshape(-1, 3) - SEAL)
    bowl = np.concatenate([ring, bowl])
    red = cover
    for poly in lamp['clear']:
        poly = np.array(poly, float)
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, np.roll(poly, -1, 0)))
        if area < 0:
            poly = poly[::-1]
        left, kept = red, []
        for a, b in zip(poly, np.roll(poly, -1, 0)):  # off the outline one side at a time, what is left lies in it
            rel = left[:, :, :3] - np.array(lamp['origin'], float)
            u, v = rel @ right, rel @ up
            dist = ((b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0])) / np.hypot(*(b - a))
            outside, left = split(left, dist)
            kept.append(outside)
        red = np.concatenate(kept)

    # --- light and shade ----------------------------------------------------------------------------------------------
    bulb, back = lamp['bulb'], lamp['reverse']
    glass = []
    for b in (bulb, back):
        if 'radius' not in b:  # its bulb can't be seen
            continue
        at = np.array(b['at'], float)
        base = bowl[:, :, :3].reshape(-1, 3)
        near = np.argmin(np.linalg.norm(base - at, axis=1))
        axis = unit(at - base[near])
        glass.append(dome(at - axis * 2.4 * b['radius'], axis, b['radius']))
    p, n = bowl.reshape(-1, 6)[:, :3], unit(bowl.reshape(-1, 6)[:, 3:])
    spots, which = np.unique(np.round(np.hstack([p, n]), 4), axis=0, return_inverse=True)
    share = ao.open_share(spots[:, :3], spots[:, 3:], dish[:, :, :3])[which.ravel()]
    # Behind the red the reflector is dimmer: the cover's filter is a light one, so that the brake light comes through bright.
    seen = np.stack([(p - lamp['origin']) @ right, (p - lamp['origin']) @ up], 1)
    window = np.array([any(inside(u, v, poly) for poly in lamp['clear']) for u, v in seen])
    share = np.where(window, share, share * RED_SHADE)
    share = np.where(distance(p, edge) < SEAL / 2, 0.02, share)
    stop = lit(p, n, bulb) * np.clip((bulb['top'] - p[:, 1]) / 0.02, 0, 1)
    lo, hi = back['y']
    white = lit(p, n, back) * np.clip((p[:, 1] - lo) / 0.01, 0, 1) * np.clip((hi - p[:, 1]) / 0.01, 0, 1)

    def corners(xyz, normal, opened, a, b):
        # Metres along the lamp, seen square on: the reflector's facets are the same size all over.
        flat = np.stack([xyz @ right, xyz @ up], 1) * FACETS
        return np.column_stack([xyz, normal, flat, opened, np.clip(a, 0, 1), np.clip(b, 0, 1)]).reshape(-1, 3, 11)

    rows = [corners(p, n, share, stop, white)]
    for i, g in enumerate(glass):
        q = g.reshape(-1, 6)
        one = np.ones(len(q))
        rows.append(corners(q[:, :3], q[:, 3:], one, one * (i == 0), one * (i == 1)))
    append(cfg['output'], {'tailbowl': np.concatenate(rows), 'tailred': red, 'tailgloss': cover})


if __name__ == '__main__':
    main()
