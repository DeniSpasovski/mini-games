"""
Builds the Norma M20 FC model: body shell (body.py, signed-distance volumes -> blocks.py, parts split along exact
borders) + hard parts (parts.py), written as a parts STL for stl-to-glb.mjs.

    python3 -I scripts/car-model/norma-m20-fc/build.py [cell metres, default 0.005] [out.stl]
    node scripts/car-model/stl-to-glb.mjs src/games/rally/cars/norma-m20-fc/model.source.json sources/cars/norma-m20-fc/norma-m20-fc-parts.stl

The drawing frame has z = 0 at the front axle; the game's z = 0 is the centre of mass, AXLE_F behind the front axle.
The order of MATERIALS is `parts.materials` in model.source.json.
"""

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import body  # noqa: E402
import parts as hard  # noqa: E402
from blocks import shell  # noqa: E402
from sdfkit import write_stl  # noqa: E402

# 42 % of the weight on the front axle (mid engine).
AXLE_F = round(0.58 * body.WHEELBASE, 3)

MATERIALS = [
    'body', 'trim', 'interior', 'mesh', 'carbon', 'carbonmatte', 'gloss', 'heatshield', 'tailled', 'bodyline', 'steel',
    'brakestripred', 'bodyaccent', 'lamphousing', 'headchrome', 'headbulb', 'lenscover', 'hotsteel',
]  # fmt: skip
# body.py labels -> part. 'bodyaccent' and 'bodyline' are painted too: model.source.json `atlas.flatParts` gives them
# the livery's second colour, and its line colour (pinstripe, air box base).
SHELL = {
    body.BODY: 'body', body.DARK: 'trim', body.COCKPIT: 'interior', body.GRILLE: 'mesh', body.ACCENT: 'bodyaccent',
    body.CARBON: 'carbon', body.LAMP: 'body', body.BLACK: 'trim', body.SHIELD: 'heatshield', body.LINE: 'bodyline',
    body.GLOSS: 'gloss',
}  # fmt: skip
# Off the round millimetres: a flat wall that lies exactly on the grid's points gets notches.
ORIGIN, FAR = (-0.9713, 0.0206, -3.6011), (0.97, 1.13, 1.04)


def build(cell=0.005, shift=True):
    tris, lab = shell(body.body_ops, ORIGIN, FAR, cell, (body.seams, body.GAP, body.GAP_DARK, body.DARK))
    tris, lab = tris[lab != body.LAMP], lab[lab != body.LAMP]  # the lamp pockets: parts.py lines them
    part = np.array([MATERIALS.index(SHELL[i]) for i in range(len(SHELL))], np.uint16)[lab]
    all_tris, all_parts = [tris], [part]
    for name, t in hard.parts():
        all_tris.append(t.astype(np.float32))
        all_parts.append(np.full(len(t), MATERIALS.index(name), np.uint16))
    tris = np.concatenate(all_tris)
    if shift:
        tris[:, :, 2] += AXLE_F
    return tris, np.concatenate(all_parts)


if __name__ == '__main__':
    cell = float(sys.argv[1]) if len(sys.argv) > 1 else 0.005
    out = sys.argv[2] if len(sys.argv) > 2 else 'sources/cars/norma-m20-fc/norma-m20-fc-parts.stl'
    tris, part = build(cell)
    write_stl(out, tris, part)
    lo, hi = tris.reshape(-1, 3).min(0), tris.reshape(-1, 3).max(0)
    print(f'{len(tris)} triangles -> {out}')
    print('extent x %.3f..%.3f  y %.3f..%.3f  z %.3f..%.3f' % (lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]))
    for i, name in enumerate(MATERIALS):
        print(f'  {name}: {(part == i).sum()}')
