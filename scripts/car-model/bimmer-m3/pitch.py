"""Stands the finished M3 nose-down on its wheels: turns the body in the built GLBs (body and service park copy).

    python scripts/car-model/bimmer-m3/pitch.py <car>/model.source.json <file.glb> [<file.glb> ...]

Last step of the rebuild, once per freshly built file. The livery atlas, girth table and LODs are made from the level body,
so the paint stays with the panels. Wheels (`rim` meshes) are left alone: the game places them.

Config `pitch`: `deg` (+ = nose down) about the point `at` [y, z]. Numbers in bimmer-m3.ts measured on the body (cockpit,
wipers, lamps, cameras, door plate) are for the turned body.
"""
import json
import struct
import sys

import numpy as np


def turn(yz, deg, at=(0, 0)):
    a = np.radians(deg)
    y, z = yz[..., 0] - at[0], yz[..., 1] - at[1]
    return np.stack([y * np.cos(a) - z * np.sin(a) + at[0], z * np.cos(a) + y * np.sin(a) + at[1]], -1)


def main(config, files):
    p = json.load(open(config))['pitch']
    for path in files:
        data = bytearray(open(path, 'rb').read())
        size = struct.unpack_from('<I', data, 12)[0]
        doc = json.loads(data[20:20 + size])
        assert not doc['asset'].get('extras', {}).get('pitched'), f'{path} is already pitched'
        body = data[28 + size:]
        done = set()
        for mesh in doc['meshes']:
            if 'rim' in mesh.get('name', ''):
                continue
            for prim in mesh['primitives']:
                for name, at in (('POSITION', p['at']), ('NORMAL', (0, 0))):
                    i = prim['attributes'].get(name)
                    if i is None or i in done:
                        continue
                    done.add(i)
                    acc = doc['accessors'][i]
                    view = doc['bufferViews'][acc['bufferView']]
                    assert acc['componentType'] == 5126 and view.get('byteStride', 12) == 12
                    v = np.frombuffer(body, '<f4', acc['count'] * 3, view.get('byteOffset', 0) + acc.get('byteOffset', 0)).reshape(-1, 3)
                    v[:, 1:] = turn(v[:, 1:].astype(np.float64), p['deg'], at)
                    if name == 'POSITION':
                        acc['min'], acc['max'] = v.min(0).tolist(), v.max(0).tolist()
        doc['asset'].setdefault('extras', {})['pitched'] = p['deg']
        text = json.dumps(doc, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(body)))
            f.write(struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(body), b'BIN\0') + body)
        print(f'{path}: {len(done)} attributes turned {p["deg"]} deg')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
