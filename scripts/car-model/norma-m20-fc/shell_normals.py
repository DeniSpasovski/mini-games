"""
Smooth shading for the painted body: every vertex of the converted GLB's `body` part that lies on the signed-distance
body gets the exact normal of the skin (the gradient of the field before its openings are cut, so the paint stays
crisp right up to an arch, the cockpit rim or a louvre opening) instead of the one computed from the simplified triangles,
which shows as blotchy paint. With body.py's CUTS the walls of an opening are
shaded from the finished body too. Edges the simplifier left across a bend are turned along it first. Other parts keep
theirs, unless body.py names more in SMOOTH. Run after stl-to-glb.mjs:

    python3 -I scripts/car-model/norma-m20-fc/shell_normals.py public/models/cars/norma_m20_fc.glb [folder of another car's body.py + build.py]
"""

import json
import os
import struct
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) > 2:
    sys.path.insert(0, os.path.abspath(sys.argv[2]))

import body  # noqa: E402
from build import AXLE_F  # noqa: E402
from sdfkit import Points, Scene  # noqa: E402

ON_SURFACE = 0.003  # m
STEP = 0.002  # m, central differences


def field(p, skin=False):
    """The body's field at points in game space; `skin`: before the openings are cut."""
    q = np.asarray(p, np.float32).copy()
    q[:, 2] -= AXLE_F
    g = Points(q)
    if skin and hasattr(body, 'shade_ops'):
        ops = body.shade_ops(g)
    else:
        ops = [op for op in body.body_ops(g) if op[0] in ('add', 'bump') or not skin]
    return Scene(g).apply(ops).d.astype(np.float64)


def by_gap(p):
    """Beside a panel gap, whose edges are rolled over a millimetre or two."""
    if not hasattr(body, 'near_gap'):
        return np.zeros(len(p), bool)
    q = np.asarray(p, np.float32).copy()
    q[:, 2] -= AXLE_F
    return body.near_gap(Points(q))


def gradient(p):
    step = np.where(by_gap(p), STEP / 5, STEP)[:, None]
    grad = np.stack([field(p + e * step, True) - field(p - e * step, True) for e in np.eye(3)], 1)
    if getattr(body, 'CUTS', False):  # the wall of an opening, off the skin
        wall = np.abs(field(p, True)) > ON_SURFACE
        if wall.any():
            w = p[wall]
            grad[wall] = np.stack([field(w + e * STEP) - field(w - e * STEP) for e in np.eye(3)], 1)
    length = np.linalg.norm(grad, axis=1)
    return grad / np.maximum(length, 1e-9)[:, None], length


def turn_edges(pos, tri, on, rounds=14):
    """
    Turns the edge between two triangles to the quad's other diagonal where that lies closer to the skin: the simplifier
    leaves long edges across the rounded edges, which glint. Changes `tri` in place, returns how many edges were turned.
    """
    done = 0
    for _ in range(rounds):
        half = np.concatenate([tri[:, [0, 1, 2]], tri[:, [1, 2, 0]], tri[:, [2, 0, 1]]])  # edge a-b, opposite corner c
        owner = np.tile(np.arange(len(tri)), 3)
        lo, hi = half[:, :2].min(1), half[:, :2].max(1)
        key = lo * (len(pos) + 1) + hi
        order = np.argsort(key, kind='stable')
        k = key[order]
        first = np.flatnonzero((k[1:] == k[:-1]) & np.r_[True, k[1:-1] != k[:-2]] & np.r_[k[2:] != k[1:-1], True])
        e, f = order[first], order[first + 1]
        ok = on[half[e]].all(1) & on[half[f, 2]] & (half[e, 0] == half[f, 1])
        e, f = e[ok], f[ok]
        a, b, c, d = half[e, 0], half[e, 1], half[e, 2], half[f, 2]

        def normal(i, j, l):
            n = np.cross(pos[j] - pos[i], pos[l] - pos[i])
            size = np.linalg.norm(n, axis=1)
            return n / np.maximum(size, 1e-15)[:, None], size

        # a, d, c and d, b, c replace a, b, c and b, a, d
        n0, _ = normal(a, b, c)
        n1, _ = normal(b, a, d)
        m0, s0 = normal(a, d, c)
        m1, s1 = normal(d, b, c)
        mean = n0 + n1
        mean /= np.maximum(np.linalg.norm(mean, axis=1, keepdims=True), 1e-9)
        long = np.linalg.norm(pos[c] - pos[d], axis=1)
        fits = ((m0 * mean).sum(1) > 0.6) & ((m1 * mean).sum(1) > 0.6) & (np.minimum(s0, s1) > 2e-4 * long + 1e-9)
        a, b, c, d, e, f = (q[fits] for q in (a, b, c, d, e, f))
        if not len(a):
            break
        gain = np.abs(field((pos[a] + pos[b]) / 2, True)) - np.abs(field((pos[c] + pos[d]) / 2, True))
        best = np.argsort(-gain)
        best = best[gain[best] > 3e-5]
        # each triangle once per round, the largest gains first
        rank = np.full(len(tri), len(best))
        t0, t1 = owner[e[best]], owner[f[best]]
        np.minimum.at(rank, t0, np.arange(len(best)))
        np.minimum.at(rank, t1, np.arange(len(best)))
        mine = (rank[t0] == np.arange(len(best))) & (rank[t1] == np.arange(len(best)))
        g, t0, t1 = best[mine], t0[mine], t1[mine]
        if not len(g):
            break
        tri[t0] = np.stack([a[g], d[g], c[g]], 1)
        tri[t1] = np.stack([d[g], b[g], c[g]], 1)
        done += len(g)
    return done


def relax(pos, tri, on, rounds=6):
    """
    Evens out the triangles without leaving the skin: slivers shade badly even with exact normals. Vertices slide along
    the skin toward the middle of their neighbours; borders and creases stay, and so does every vertex whose move would
    put its triangles further off the skin or fold one. Changes `pos` in place, returns how many vertices moved.
    """
    half = np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), 1)
    edges, uses = np.unique(half, axis=0, return_counts=True)
    free = on.copy()
    free[edges[uses != 2].ravel()] = False
    a, b = edges.T
    start = pos.copy()

    def state(p):
        c = p[tri]
        n = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0])
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-15)
        return np.abs(field(c.mean(1), True)), n

    err, normal = state(pos)
    for _ in range(rounds):
        total = np.zeros_like(pos)
        count = np.zeros(len(pos))
        np.add.at(total, a, pos[b])
        np.add.at(total, b, pos[a])
        np.add.at(count, a, 1)
        np.add.at(count, b, 1)
        n, _ = gradient(pos)
        step = total / np.maximum(count, 1)[:, None] - pos
        step -= (step * n).sum(1)[:, None] * n
        new = pos + 0.6 * step * free[:, None]
        for _ in range(2):
            g, length = gradient(new)
            new -= (field(new, True) / np.maximum(length, 0.3))[:, None] * g * free[:, None]
        for _ in range(4):
            e, m = state(new)
            bad = (e > err + 5e-5) | ((m * normal).sum(1) < 0.7)
            stay = np.zeros(len(pos), bool)
            stay[tri[bad].ravel()] = True
            if not (stay & free).any():
                break
            new[stay] = pos[stay]
        pos[:] = new
        err, normal = state(pos)
    return int((np.abs(pos - start).max(1) > 1e-5).sum())


def main(path):
    raw = bytearray(open(path, 'rb').read())
    json_len = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20 : 20 + json_len])
    bin_at = 20 + json_len + 8
    done = set()
    total = changed = 0
    worst = []
    for mesh in doc['meshes']:
        for prim in mesh['primitives']:
            pa, na = prim['attributes']['POSITION'], prim['attributes'].get('NORMAL')
            if na is None or na in done or doc['materials'][prim['material']]['name'] not in getattr(body, 'SMOOTH', ('body',)):
                continue
            done.add(na)

            def view(i):
                acc = doc['accessors'][i]
                bv = doc['bufferViews'][acc['bufferView']]
                assert acc['componentType'] == 5126 and acc['type'] == 'VEC3' and 'byteStride' not in bv
                at = bin_at + bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
                return at, acc['count']

            (p_at, n), (n_at, _) = view(pa), view(na)
            pos = np.frombuffer(raw, '<f4', n * 3, p_at).reshape(-1, 3).astype(np.float64)
            nrm = np.frombuffer(raw, '<f4', n * 3, n_at).reshape(-1, 3).copy()
            on = np.abs(field(pos)) < ON_SURFACE
            ia = doc['accessors'][prim['indices']]
            kind = {5123: '<u2', 5125: '<u4'}[ia['componentType']]
            at = bin_at + doc['bufferViews'][ia['bufferView']].get('byteOffset', 0) + ia.get('byteOffset', 0)
            tri = np.frombuffer(raw, kind, ia['count'], at).reshape(-1, 3).astype(np.int64)
            skin = on & (np.abs(field(pos, True)) < ON_SURFACE)
            skin &= ~by_gap(pos)
            turned = turn_edges(pos, tri, skin)
            if getattr(body, 'RELAX', False):
                for _ in range(2):
                    print(f'{relax(pos, tri, skin)} vertices moved')
                    turned += turn_edges(pos, tri, skin, 6)
                raw[p_at : p_at + n * 12] = pos.astype('<f4').tobytes()
            print(f'{turned} edges turned')
            raw[at : at + tri.size * int(kind[2])] = tri.astype(kind).tobytes()
            g, length = gradient(pos)
            # On a tight bend the faces beside the vertex decide, by area: else the bend's normal bleeds across the flat panels.
            c = pos[tri]
            area = np.linalg.norm(np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0]), axis=1)
            mid, mid_len = gradient(c.mean(1))
            area[mid_len < 1e-6] = 0
            face = np.zeros_like(pos)
            for k in range(3):
                np.add.at(face, tri[:, k], mid * area[:, None])
            face_len = np.linalg.norm(face, axis=1)
            face /= np.maximum(face_len, 1e-12)[:, None]
            bend = np.degrees(np.arccos(np.clip((g * face).sum(1), -1, 1))) * (face_len > 1e-12)
            name = doc['materials'][prim['material']]['name']
            lo = body.bend_from(name, pos - (0, 0, AXLE_F)) if hasattr(body, 'bend_from') else 12
            t = np.clip((bend - lo) / (lo + 1), 0, 1)[:, None]
            g = g * (1 - t) + face * t
            g /= np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
            ok = on & (length > 1e-6)
            off = np.degrees(np.arccos(np.clip((g * nrm).sum(1), -1, 1)))
            worst.append(off[ok])
            nrm[ok] = g[ok]
            seen = nrm[tri].sum(1)
            seen /= np.maximum(np.linalg.norm(seen, axis=1, keepdims=True), 1e-9)
            miss = np.degrees(np.arccos(np.clip((seen * mid).sum(1), -1, 1)))[ok[tri].all(1)]
            print(f'shading at the middle of the triangles: {', '.join(f'{np.percentile(miss, k):.2f} ({k} %)' for k in (50, 75, 90, 95))} deg off')
            raw[n_at : n_at + n * 12] = nrm.astype('<f4').tobytes()
            total += n
            changed += int(ok.sum())
    open(path, 'wb').write(raw)
    w = np.concatenate(worst)
    print(f'{changed} of {total} normals set from the field; they were off by {np.median(w):.1f} deg (median), {np.percentile(w, 95):.1f} deg (95 %)')


if __name__ == '__main__':
    main(sys.argv[1])
