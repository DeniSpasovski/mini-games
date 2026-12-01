"""A map's height grids as one compressed binary next to data.json (`maps/<id>/ground.bin`), not base64 in the JSON.

usage: python scripts/realmap/ground_bin.py pack <maps/id/data.json>     move the grid values into ground.bin
       python scripts/realmap/ground_bin.py unpack <maps/id/data.json>   put them back into data.json (base64)

data.json keeps each grid's box (originX, originZ, cell, cols, rows) and gets `"bin": "ground.bin"` on the heightmap.
ground.bin is gzip of: b'GRD1', u32 grid count, u32 cell count, then the low bytes of every cell, then the high bytes.
Each cell is the zigzagged int16 difference to the plane through its left, upper and upper-left neighbours (the left or
upper one alone on the first row / column), the grids in data.json order, rows of `cols` cells. The same int16 values
as before, so the same heights bit for bit (src/games/rally/maps/shared/ground-bin.ts reads it; test
tests/rally/jackie2-ground-bin.test.ts).
"""

import base64
import gzip
import json
import os
import struct
import sys

import numpy as np

MAGIC = b'GRD1'


def _residuals(v):
    """int16 [rows, cols] -> int16 prediction residuals (wrapping, so exactly invertible)."""
    v = v.astype(np.int32)
    p = np.zeros_like(v)
    p[0, 1:] = v[0, :-1]
    p[1:, 0] = v[:-1, 0]
    p[1:, 1:] = v[1:, :-1] + v[:-1, 1:] - v[:-1, :-1]
    return ((v - p + 32768) % 65536 - 32768).astype(np.int16)


def encode(grids):
    """[(rows, cols) int16 arrays] -> ground.bin bytes."""
    r = np.concatenate([_residuals(g).ravel() for g in grids]).astype(np.int32)
    z = ((r << 1) ^ (r >> 15)) & 0xFFFF
    head = MAGIC + struct.pack('<II', len(grids), len(r))
    payload = head + (z & 0xFF).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes()
    return gzip.compress(payload, compresslevel=9, mtime=0)


def decode(blob, shapes):
    """ground.bin bytes + [(rows, cols)] -> [int16 arrays]."""
    b = gzip.decompress(blob) if blob[:2] == b'\x1f\x8b' else blob
    assert b[:4] == MAGIC, 'not a ground.bin'
    count, n = struct.unpack_from('<II', b, 4)
    assert count == len(shapes) and n == sum(r * c for r, c in shapes), 'ground.bin does not match data.json'
    lo = np.frombuffer(b, np.uint8, n, 12).astype(np.int32)
    hi = np.frombuffer(b, np.uint8, n, 12 + n).astype(np.int32)
    z = lo | (hi << 8)
    res = (z >> 1) ^ -(z & 1)
    out, at = [], 0
    for rows, cols in shapes:
        d = res[at : at + rows * cols].reshape(rows, cols)
        at += rows * cols
        v = np.zeros((rows, cols), np.int32)
        for j in range(rows):
            if j == 0:
                v[0] = np.cumsum(d[0])
            else:
                # v[j, i] = d + v[j, i-1] + v[j-1, i] - v[j-1, i-1]: a running sum along the row of d + the row above's step
                step = d[j].copy()
                step[0] += v[j - 1, 0]
                step[1:] += v[j - 1, 1:] - v[j - 1, :-1]
                v[j] = np.cumsum(step)
            v[j] = (v[j] + 32768) % 65536 - 32768
        out.append(v.astype(np.int16))
    return out


def load(data_path):
    """data.json with every grid's `data` (base64) filled in, packed or not (scripts that edit the grids)."""
    with open(data_path) as f:
        data = json.load(f)
    hm = data['heightmap']
    name = hm.pop('bin', None)
    if name:
        with open(os.path.join(os.path.dirname(data_path), name), 'rb') as f:
            vals = decode(f.read(), [(g['rows'], g['cols']) for g in hm['grids']])
        for g, v in zip(hm['grids'], vals):
            g['data'] = base64.b64encode(v.astype('<i2').tobytes()).decode()
    return data


def save(data_path, data, packed):
    """Write data.json; `packed`: the grid values go to ground.bin beside it."""
    hm = data['heightmap']
    if packed:
        vals = [np.frombuffer(base64.b64decode(g['data']), '<i2').reshape(g['rows'], g['cols']) for g in hm['grids']]
        with open(os.path.join(os.path.dirname(data_path), 'ground.bin'), 'wb') as f:
            f.write(encode(vals))
        hm['grids'] = [{k: v for k, v in g.items() if k != 'data'} for g in hm['grids']]
        hm['bin'] = 'ground.bin'
    with open(data_path, 'w') as f:
        json.dump(data, f, separators=(',', ':'))


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('pack', 'unpack'):
        sys.exit(__doc__)
    path = sys.argv[2]
    save(path, load(path), sys.argv[1] == 'pack')
    if sys.argv[1] == 'unpack':
        bin_path = os.path.join(os.path.dirname(path), 'ground.bin')
        if os.path.exists(bin_path):
            os.remove(bin_path)
    print(f'{path}: {sys.argv[1]}ed')
