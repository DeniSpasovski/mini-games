"""Append source primitives that keep their own UVs + texture (lamp art) to a converted car GLB.

    python scripts/car-model/glb-src-parts.py <car>/model.source.json <source.glb>

Run after stl-to-glb.mjs (it rewrites `output`). The STL route has no UVs, so parts whose look IS their texture - a lamp
whose reflectors, bulbs and lens pattern are painted into the model's lamp sheet - would come out as one flat colour. This
copies those primitives from the source GLB as they are (node transforms + the config's `scale` / `offset`, source
normals and TEXCOORD_0) and writes the source images they use next to the GLB. Config block:

    "srcParts": {
      "textures": [{"material": "lights", "out": "public/models/cars/<car>_lamps.png", "size": 512}],  # source materials whose base colour images ship
                                                                                      # (`size` = shrink to that many px square + 256 colours: the game draws sheets at 512)
      "parts": [                                                                      # in draw order: what sits behind first
        {"node": "<primitive name>", "material": "src:lamp:<car>_lamps.png"},
        {"node": "<primitive name>", "z": [-3, 0], "material": "src:tail:<car>_lamps.png"}   # optional x / y / z box on triangle centres;
                                                                                              # "facing": {"x": [-0.5, 1]} = only triangles whose normal lies in the range (as in glb-to-parts-stl.py);
                                                                                              # "whole": true = only islands (joined by position + UV) that lie in the box with
                                                                                              # all their triangles; later rules of the node leave them out;
                                                                                              # "...png:<x>,<y>" = reverse light only in the lens around that sheet pixel
      ],
      "shells": [{"nodes": [...], "x": [..], "y": [..], "z": [..], "mirror": true, "material": "src:shell"}]  # optional
    }

`src:tile:<colour>.png:<normal>.png` keeps a repeating texture (a grille's honeycomb) with the model's own tiled UVs: list
the material in `textures` with `out` and `normalOut`.

`from`: parts taken from OTHER source files (an interior from a second model of the same car), appended the same way:

    "from": [{"source": "sources/cars/<car>/<other>.glb", "yawDeg": 0.62, "scale": [0.94, 0.97, 1], "offset": [0, -0.01, 0.03],
              "textures": [...], "parts": [...], "shells": [...]}]     # same keys as above; "node" may hold * wildcards

Its vertices are turned about y by `yawDeg`, scaled per axis by `scale` and moved by `offset` - straight into the output's
coordinates (the top-level `scale` / `offset` do not apply).

`shells`: a closed back for open source shells (a seat that is one sheet seen from the front): the rear-facing faces of the
convex hull of those nodes' vertices in the box (`mirror` = also the box mirrored in x), drawn as dark plastic (`src:shell`).

Each `material` becomes one primitive; the game builds it from the name (cars/shared/part-materials.ts `srcPart`: `lamp` = the
sheet with a glow from its bright pixels, `tail` = brake lamp, red pixels glow, `reverse` = reversing lamp, all of it lights white, `int` = plain matt sheet: seats, cockpit). List the same primitives in `gltf.drop` so the
STL route does not take them too. The GLB keeps one buffer and no images (meshopt compression and side-profile.mjs read it).
"""
import importlib.util
import json
import os
import struct
import sys

import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('g2s', os.path.join(here, 'glb-to-parts-stl.py'))
g2s = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g2s)

cfg_path, src_path = sys.argv[1], sys.argv[2]
cfg = json.load(open(cfg_path, encoding='utf-8'))
sp = cfg['srcParts']
if cfg.get('axes', ['x', 'y', 'z']) != ['x', 'y', 'z']:
    raise SystemExit('glb-src-parts.py: only axes ["x", "y", "z"] are supported')
scale = float(cfg.get('scale', 1))
offset = np.array(cfg.get('offset', [0, 0, 0]), float)

groups = {}


def islands(P, UV, T):
    """Island number of each triangle: joined through corners with the same position (0.5 mm) and UV."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    _, weld = np.unique(np.round(np.c_[P * 2000, UV * 2048]), axis=0, return_inverse=True)
    t = weld.reshape(-1)[T]
    n = t.max() + 1
    e = np.r_[t[:, :2], t[:, 1:]]
    return connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)), directed=False)[1][t[:, 0]]


def collect(src_path, block, place):
    """Source primitives of `block['parts']` / `block['shells']` into `groups`; place(P, N) -> output coordinates."""
    import fnmatch

    g, bins = g2s.load_glb(src_path)
    prims = {}

    def walk(i, M):
        n = g['nodes'][i]
        M = M @ g2s.node_matrix(n)
        if 'mesh' in n:
            for p in g['meshes'][n['mesh']]['primitives']:
                a = p['attributes']
                P = g2s.accessor(g, bins, a['POSITION'])
                P = (M[:3, :3] @ P.T).T + M[:3, 3]
                N = g2s.accessor(g, bins, a['NORMAL']) @ np.linalg.inv(M[:3, :3])  # inverse transpose
                N /= np.linalg.norm(N, axis=1)[:, None] + 1e-20
                if 'TEXCOORD_0' not in a:  # untextured primitives (flat colours) are never source parts
                    continue
                UV = g2s.accessor(g, bins, a['TEXCOORD_0'])
                I = g2s.accessor(g, bins, p['indices']).astype(np.int64).ravel() if 'indices' in p else np.arange(len(P))
                P, N = place(P, N)
                prims[n.get('name', f'node{i}')] = (P, N, UV, I.reshape(-1, 3), p.get('material'))
        for c in n.get('children', []):
            walk(c, M)

    for sc in g['scenes'][g.get('scene', 0)]['nodes']:
        walk(sc, np.eye(4))

    def named(nm):
        hits = [k for k in prims if fnmatch.fnmatchcase(k, nm)] if '*' in nm else [nm] if nm in prims else []
        if len(hits) != 1:
            raise SystemExit(f'{src_path}: {len(hits)} primitives match {nm}')
        return hits[0]

    # --- group by material ----------------------------------------------------------------------------------------
    taken = {}
    for r in block['parts']:
        name = named(r['node'])
        P, N, UV, T, _ = prims[name]
        c = P[T].mean(1)
        keep = np.ones(len(T), bool)
        for ax, k in (('x', 0), ('y', 1), ('z', 2)):
            if ax in r:
                keep &= (c[:, k] >= r[ax][0]) & (c[:, k] <= r[ax][1])
        if 'facing' in r:
            keep &= g2s.facing_mask(P[T], r['facing'])
        claimed = taken.setdefault(name, np.zeros(len(T), bool))
        keep &= ~claimed
        if r.get('whole'):
            isl = islands(P, UV, T)
            keep &= ~np.isin(isl, isl[~keep])
            claimed |= keep
        T = T[keep]
        used = np.unique(T)
        remap = np.full(len(P), -1)
        remap[used] = np.arange(len(used))
        groups.setdefault(r['material'], []).append((P[used], N[used], UV[used], remap[T]))

    # --- closed backs: rear-facing faces of a convex hull round open shells (a source seat is one sheet seen from the front)
    for sh in block.get('shells', []):
        from scipy.spatial import ConvexHull

        for side in (1, -1) if sh.get('mirror') else (1,):
            V = []
            for nm in sh['nodes']:
                P, _, _, T, _ = prims[named(nm)]
                q = P[np.unique(T)]
                m = np.ones(len(q), bool)
                for ax, k in (('x', 0), ('y', 1), ('z', 2)):
                    if ax in sh:
                        lo, hi = sh[ax]
                        if k == 0 and side < 0:
                            lo, hi = -hi, -lo
                        m &= (q[:, k] >= lo) & (q[:, k] <= hi)
                V.append(q[m])
            V = np.concatenate(V)
            hull = ConvexHull(V)
            F = []
            for f, eq in zip(hull.simplices, hull.equations):
                if eq[2] < -sh.get('minBack', 0.3):  # outward normal towards the rear
                    a, b, c = V[f]
                    F.append(f if np.dot(np.cross(b - a, c - a), eq[:3]) > 0 else f[[0, 2, 1]])
            F = np.array(F)
            used = np.unique(F)
            remap = np.full(len(V), -1)
            remap[used] = np.arange(len(used))
            Pv = V[used]
            # vertex normals: area-weighted face normals; pulled 3 mm in so the shell sits just under the source's own back
            Nv = np.zeros_like(Pv)
            for f in remap[F]:
                Nv[f] += np.cross(Pv[f[1]] - Pv[f[0]], Pv[f[2]] - Pv[f[0]])
            Nv /= np.linalg.norm(Nv, axis=1)[:, None] + 1e-20
            groups.setdefault(sh['material'], []).append((Pv - Nv * 0.003, Nv, np.zeros((len(Pv), 2)), remap[F]))
    return g, bins


main = collect(src_path, sp, lambda P, N: (P * scale + offset, N))
others = []
for fr in sp.get('from', []):
    th = np.radians(fr.get('yawDeg', 0))
    R = np.array([[np.cos(th), 0, np.sin(th)], [0, 1, 0], [-np.sin(th), 0, np.cos(th)]])
    S = np.array(fr.get('scale', [1, 1, 1]), float)
    off = np.array(fr.get('offset', [0, 0, 0]), float)

    def place(P, N, R=R, S=S, off=off):
        N = (N @ R.T) / S
        return (P @ R.T) * S + off, N / (np.linalg.norm(N, axis=1)[:, None] + 1e-20)

    others.append((fr, collect(fr['source'], fr, place)))


# --- append to the converted GLB ---------------------------------------------------------------------------------------
out = cfg['output']
d = open(out, 'rb').read()
jl = struct.unpack_from('<I', d, 12)[0]
j = json.loads(d[20:20 + jl])
bin0 = bytearray(d[20 + jl + 8:20 + jl + 8 + struct.unpack_from('<I', d, 20 + jl)[0]])
mesh = j['meshes'][j['nodes'][0]['mesh']]
# re-running replaces the earlier copy
keepPrims = [p for p in mesh['primitives'] if not j['materials'][p['material']]['name'].startswith('src:')]
if len(keepPrims) != len(mesh['primitives']):
    raise SystemExit(f'{out} already has src: parts - re-run stl-to-glb.mjs first')


def add_view(arr, target):
    while len(bin0) % 4:
        bin0.append(0)
    j['bufferViews'].append({'buffer': 0, 'byteOffset': len(bin0), 'byteLength': arr.nbytes, 'target': target})
    bin0.extend(arr.tobytes())
    return len(j['bufferViews']) - 1


def add_acc(arr, typ, ctype, target, minmax=False):
    a = {'bufferView': add_view(arr, target), 'componentType': ctype, 'count': len(arr), 'type': typ}
    if minmax:
        a['min'] = arr.min(0).tolist()
        a['max'] = arr.max(0).tolist()
    j['accessors'].append(a)
    return len(j['accessors']) - 1


for name, parts in groups.items():
    P, N, UV, T, base = [], [], [], [], 0
    for p, n, uv, t in parts:
        P.append(p), N.append(n), UV.append(uv), T.append(t + base)
        base += len(p)
    P = np.concatenate(P).astype(np.float32)
    N = np.concatenate(N).astype(np.float32)
    UV = np.concatenate(UV).astype(np.float32)
    T = np.concatenate(T).astype(np.uint32).ravel()
    if name.startswith('src:tile'):
        # large tiled UVs: snapped to 1/512 of a tile they pass the build's meshopt filter unchanged (glb-meshopt.mjs)
        UV = np.round(UV * 512) / 512
    j['materials'].append({'name': name, 'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'roughnessFactor': 0.5}})
    mesh['primitives'].append({
        'attributes': {
            'POSITION': add_acc(P, 'VEC3', 5126, 34962, True),
            'NORMAL': add_acc(N, 'VEC3', 5126, 34962),
            'TEXCOORD_0': add_acc(UV, 'VEC2', 5126, 34962),
        },
        'indices': add_acc(T, 'SCALAR', 5125, 34963),
        'material': len(j['materials']) - 1,
    })
    print(f'{name}: {len(T) // 3} triangles')

while len(bin0) % 4:
    bin0.append(0)
j['buffers'][0]['byteLength'] = len(bin0)
js = json.dumps(j, separators=(',', ':')).encode()
js += b' ' * (-len(js) % 4)
glb = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(bin0)) + struct.pack('<I4s', len(js), b'JSON') + js
glb += struct.pack('<I4s', len(bin0), b'BIN\0') + bytes(bin0)
open(out, 'wb').write(glb)
print(f'wrote {out} ({len(glb) / 1e6:.2f} MB)')

# --- the textures ----------------------------------------------------------------------------------------------------
for (g, bins), txs in [(main, sp['textures'])] + [(gb, fr.get('textures', [])) for fr, gb in others]:
    for tx in txs:
        mat = next(m for m in g['materials'] if m.get('name') == tx['material'])
        img = g['images'][g['textures'][mat['pbrMetallicRoughness']['baseColorTexture']['index']]['source']]
        bv = g['bufferViews'][img['bufferView']]
        png = bins[bv.get('buffer', 0)][bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        if img.get('mimeType') != 'image/png' and not tx.get('size'):
            raise SystemExit(f'texture is {img.get("mimeType")}, expected image/png')
        if tx.get('size'):
            import io

            from PIL import Image

            im = Image.open(io.BytesIO(png))
            im = im.convert('RGBA' if 'A' in im.getbands() or im.mode == 'P' and 'transparency' in im.info else 'RGB')
            im = im.resize((tx['size'], tx['size']), Image.LANCZOS)
            im = im.quantize(256, method=Image.Quantize.FASTOCTREE if im.mode == 'RGBA' else Image.Quantize.MEDIANCUT)
            out = io.BytesIO()
            im.save(out, 'PNG', optimize=True)
            png = out.getvalue()
        open(tx['out'], 'wb').write(png)
        print(f'wrote {tx["out"]} ({len(png) / 1e3:.0f} kB)')
        if tx.get('normalOut'):  # the material's normal map, as it is (`src:tile` parts)
            n = g['images'][g['textures'][mat['normalTexture']['index']]['source']]
            v = g['bufferViews'][n['bufferView']]
            start = v.get('byteOffset', 0)
            data = bins[v.get('buffer', 0)][start:start + v['byteLength']]
            open(tx['normalOut'], 'wb').write(data)
            print(f'wrote {tx["normalOut"]} ({len(data) / 1e3:.0f} kB)')
