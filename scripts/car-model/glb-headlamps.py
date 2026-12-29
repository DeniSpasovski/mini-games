"""Open up an imported car's round head lamps: the model's own reflector and bulb show through its lens.

    python scripts/car-model/glb-headlamps.py <car>/model.source.json      (after panel-gaps.py, before glb-borrow-interior.mjs)

For a model whose lens is a photo of a lamp on solid glass (it reads flat and milky) with a reflector modelled behind it
whose faces look backwards, so it is never drawn. Two parts, both in the `headlamps` block (model space, metres):

- `bowls`: the triangles of material `from` in the `box` ({x, y, z}, |x|) are turned to face along `axis` (the lamp's own,
  +z half) and become `into` (the reflector); those within `bulb` of the lamp's middle become `headbulb`. Paint in the box that
  faces down (the lip over the glass) takes the front's colour instead of the dark underside's.
- `lens`: the lamp sheet `file` gets an alpha channel: `clear` = the glass between the ribs, the ribs and the outer `rim`
  (share of the radius) stay denser. `centre` [x, y, radius] (sheet pixels) = the photo's bulb, clearer still, as the real one is
  behind it. `erase` boxes [x0, y0, x1, y1] (a maker's name) are filled with the ribs `from` rows further down.

Running it twice changes nothing.
"""
import json
import struct
import sys

import numpy as np
from PIL import Image, ImageFilter

from gltfio import accessor, load_glb

ATTRS = ('POSITION', 'NORMAL', 'TEXCOORD_0')
cfg = json.load(open(sys.argv[1], encoding='utf8'))
H = cfg['headlamps']


def bowls(c):
    g, binary = load_glb(cfg['output'])
    if g['asset'].get('extras', {}).get('headlamps'):
        return print('the bowls are already turned')
    prims = g['meshes'][0]['primitives']
    name = lambda p: g['materials'][p['material']]['name']
    src = next(p for p in prims if name(p) == c['from'])
    tri = accessor(g, binary, src['indices']).astype(int).reshape(-1, 3)
    D = np.concatenate([accessor(g, binary, src['attributes'][a]) for a in ATTRS], 1)[tri]
    P = D[..., :3]
    mid = np.abs(P.mean(1) * [1, 0, 0]) + P.mean(1) * [0, 1, 1]
    mine = np.all([(mid[:, i] >= c['box'][k][0]) & (mid[:, i] <= c['box'][k][1]) for i, k in enumerate('xyz')], 0)
    axis = np.array(c['axis'], float) / np.linalg.norm(c['axis'])
    made = {c['into']: [], 'headbulb': []}
    for side in (1, -1):
        T = D[mine & (P.mean(1)[:, 0] * side > 0)]
        q = T[..., :3].reshape(-1, 3)
        centre = (q.min(0) + q.max(0)) / 2
        off = T[..., :3] - centre
        r = np.linalg.norm(off - (off @ axis)[..., None] * axis, axis=-1)
        bulb = (r < c['bulb']).all(1)
        for key, part in ((c['into'], T[~bulb]), ('headbulb', T[bulb])):
            part = part[:, ::-1].copy()
            part[..., 3:6] *= -1
            made[key].append(part)
    data = {c['from']: D[~mine], 'body': lip(g, binary, prims, name, c['box']), **{k: np.concatenate(v) for k, v in made.items()}}

    out, views = bytearray(), []

    def put(raw, target):
        out.extend(b'\0' * (-len(out) % 4))
        views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(raw), 'target': target})
        out.extend(raw)
        return len(views) - 1

    for key in made:
        if key in map(name, prims):
            raise SystemExit(f'{key} is already a material of this model')
        g['materials'].append({**g['materials'][src['material']], 'name': key})
        at = len(g['accessors'])
        for i, kind in enumerate(('VEC3', 'VEC3', 'VEC2', 'SCALAR')):
            g['accessors'].append({'bufferView': 0, 'componentType': 5126 if i < 3 else 5123, 'count': 0, 'type': kind})
        prims.append({'attributes': dict(zip(ATTRS, range(at, at + 3))), 'indices': at + 3, 'material': len(g['materials']) - 1})
    for p in prims:
        ids = [p['attributes'][a] for a in ATTRS] + [p['indices']]
        acc = [g['accessors'][i] for i in ids]
        if name(p) not in data:
            for a in acc:
                v = g['bufferViews'][a['bufferView']]
                start = v.get('byteOffset', 0)
                a['bufferView'] = put(binary[start:start + v['byteLength']], v['target'])
            continue
        rows, idx = np.unique(data[name(p)].reshape(-1, 8).astype('<f4'), axis=0, return_inverse=True)
        for a, (lo, hi) in zip(acc, ((0, 3), (3, 6), (6, 8))):
            a.update(bufferView=put(rows[:, lo:hi].tobytes(), 34962), count=len(rows))
        acc[0]['min'], acc[0]['max'] = rows[:, :3].min(0).astype(float).tolist(), rows[:, :3].max(0).astype(float).tolist()
        wide = len(rows) > 65535
        acc[3].update(bufferView=put(idx.astype('<u4' if wide else '<u2').tobytes(), 34963), componentType=5125 if wide else 5123, count=idx.size)
    out.extend(b'\0' * (-len(out) % 4))
    g['bufferViews'] = views
    g['buffers'][0]['byteLength'] = len(out)
    g['asset'].setdefault('extras', {})['headlamps'] = True
    js = json.dumps(g, separators=(',', ':'), ensure_ascii=False).encode()
    js += b' ' * (-len(js) % 4)
    with open(cfg['output'], 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(out)))
        f.write(struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(out), b'BIN\0') + out)
    print(', '.join(f'{len(v)} {k}' for k, v in data.items()), 'triangles; wrote', cfg['output'])


def lip(g, binary, prims, name, box):
    """The body, its triangles in the box moved from the atlas's bottom chart (the dark underside) to the front one."""
    A = cfg['atlas']
    B, C, size = A['bounds'], A['charts'], np.array([A['width'], A['height']])
    p = next(p for p in prims if name(p) == 'body')
    tri = accessor(g, binary, p['indices']).astype(int).reshape(-1, 3)
    D = np.concatenate([accessor(g, binary, p['attributes'][a]) for a in ATTRS], 1)[tri]
    P = D[..., :3]
    m = P.mean(1) * np.where(P.mean(1)[:, :1] < 0, [-1, 1, 1], 1)
    near = np.all([(m[:, i] >= box[k][0]) & (m[:, i] <= box[k][1]) for i, k in enumerate('xyz')], 0)
    bottom = (np.stack([B['z'][1] - P[..., 2], P[..., 0] - B['x'][0]], -1) + C['bottom'][:2]) / size
    dark = near & (np.abs(bottom - D[..., 6:8]).max((1, 2)) < 2e-4)
    front = (np.stack([P[..., 0] - B['x'][0], B['y'][1] - P[..., 1]], -1) + C['front'][:2]) / size
    D[dark, :, 6:8] = front[dark]
    print(int(dark.sum()), 'lip triangles take the front paint')
    return D


def lens(c):
    img = Image.open(c['file'])
    if img.mode == 'RGBA':
        return print('the lens is already clear')
    px = np.asarray(img.convert('RGB')).copy()
    for e in c.get('erase', []):
        x0, y0, x1, y1 = e['box']
        rows = e['from'] + np.abs((np.arange(y1 - y0) + e.get('rows', 12)) % (2 * e.get('rows', 12)) - e.get('rows', 12))
        px[y0:y1, x0:x1] = px[rows, x0:x1]
    img = Image.fromarray(px)
    lum = np.asarray(img.convert('L'), float) / 255
    ribs = np.abs(lum - np.asarray(img.convert('L').filter(ImageFilter.GaussianBlur(9)), float) / 255)
    h, w = lum.shape
    y, x = np.mgrid[:h, :w]
    alpha = c['clear'] + c['ribs'] * ribs
    if 'centre' in c:
        cx, cy, r = c['centre']
        alpha *= np.clip(np.hypot(x - cx, y - cy) / r, 0.35, 1)
    rim = np.clip((np.hypot(x - w / 2, y - h / 2) / (w / 2 * c['radius']) - c['rim']) / 0.03, 0, 1)
    alpha = np.maximum(alpha, rim * 0.75)
    Image.fromarray(np.dstack([px, (np.clip(alpha, 0, 0.8) * 255).astype('uint8')])).save(c['file'], optimize=True)
    print('wrote', c['file'])


if 'bowls' in H:
    bowls(H['bowls'])
if 'lens' in H:
    lens(H['lens'])
