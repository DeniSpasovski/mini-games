"""
Builds the Audi Quattro GTO model: body shell (body.py, signed-distance volumes -> surface nets, parts split along exact
borders), its glass panes and the hard parts (hard.py), written as a parts STL for stl-to-glb.mjs. The kit
(sdfkit.py, solids.py) is the Norma's, next door.

    python3 -I scripts/car-model/audi-quatro-gto/build.py [cell metres, default 0.004] [out.stl]
    node scripts/car-model/stl-to-glb.mjs src/games/rally/cars/audi-quatro-gto/model.source.json sources/cars/audi-quatro-gto/parts.stl

The drawing frame has z = 0 at the front axle; the game's z = 0 is the centre of mass, AXLE_F behind the front axle.
The order of MATERIALS is `parts.materials` in model.source.json.
"""

import os
import sys
from multiprocessing import Pool

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, '..', 'norma-m20-fc')]
import numpy as np  # noqa: E402

import body  # noqa: E402
from sdfkit import Points, Scene, grooved, labelled, nets, write_stl  # noqa: E402

import hard  # noqa: E402

# The engine hangs ahead of the front axle: 53 % of the weight in front.
AXLE_F = round(0.47 * body.WHEELBASE, 3)

PAINT = {body.BODY: 'body', body.RED: 'bodyred', body.GREY: 'bodygrey', body.CHAR: 'bodychar'}
# The colours that carry a colour of the second livery too: body.py TWO, 'bodyred-yellow'.
TWO = {
    body.TWO + i: f'{PAINT[paint]}-{bar}'
    for i, (bar, paint) in enumerate((bar, paint) for bar in body.BARS for paint in body.PAINTS)
}
MATERIALS = [
    *PAINT.values(), 'bodylamp', 'trim', 'interior', 'blackpanel', 'glass', 'lensclear', 'smokedred', 'tailweave',
    'reverselamp', 'lamphousing', 'headchrome', 'headbulb', 'chrome', 'amber', 'reflector', 'cage', 'steel', 'mirror', 'carbonmatte', 'rubber',
    'interiorgrey', 'gloss', 'satin', 'flagred',
    *TWO.values(),
]  # fmt: skip
SHELL = {
    **PAINT, body.DARK: 'trim', body.CABIN: 'interior',
    body.BLACK: 'blackpanel', body.GLASS: 'glass', body.LAMP: 'lensclear', body.LAMP_BOX: 'bodylamp', body.TAIL: 'smokedred',
    body.TAIL_BOX: 'trim', body.VENT: 'trim', body.FRAME: 'blackpanel', **TWO,
}  # fmt: skip
SEE_THROUGH = (body.GLASS, body.LAMP, body.TAIL)
# Off the round millimetres: a flat wall that lies exactly on the grid's points gets notches.
ORIGIN, FAR = (-1.0313, 0.0006, -3.7211), (1.03, 1.27, 0.93)
BLOCK = 24  # cells along the edge of the cubes the body is worked in


class Block:
    """One cube of the voxel grid (sdfkit's Grid interface), one cell wider on its low side than the cube it surfaces."""

    def __init__(self, at, cell):
        self.cell = cell
        x, y, z = (((np.arange(-1, BLOCK + 1) + i * BLOCK) * cell + lo).astype(np.float32) for i, lo in zip(at, ORIGIN))
        self.X, self.Y, self.Z = x[None, None, :], y[None, :, None], z[:, None, None]
        self.shape = (BLOCK + 2,) * 3


def see_through(g):
    return np.minimum(np.minimum(body.panes(g), body.head_lamps(g)), body.tail_lamps(g))


def surface(job):
    """The labelled skin inside one cube: the body with its openings, or only its glass, lamp covers and tail lenses."""
    at, cell, panes = job
    ops = body.shell_ops if panes else body.body_ops
    g = Block(at, cell)
    d = Scene(g).apply(ops(g)).d
    if d.min() >= 0 or d.max() <= 0:
        return None

    def place(q):
        return (q - 1 + np.array(at) * BLOCK) * cell + ORIGIN

    def field(q):
        q = Points(q.astype(np.float32))
        return Scene(q).apply(ops(q)).d.astype(np.float64)

    verts, quads = nets(d, lambda q: field(place(q)))
    if not len(quads):
        return None
    p = place(verts)

    # onto the surface itself
    e = np.eye(3) * cell * 0.1
    f = field(np.concatenate([p, *(p + k for k in e), *(p - k for k in e)])).reshape(7, -1)
    grad = (f[1:4] - f[4:]).T / (cell * 0.2)
    step = f[0][:, None] * grad / np.maximum((grad**2).sum(1, keepdims=True), 0.25)
    p = (p - np.clip(step, -cell / 2, cell / 2)).astype(np.float32)
    # each quad along its shorter diagonal
    q = p[quads]
    odd = np.linalg.norm(q[:, 1] - q[:, 3], axis=1) < np.linalg.norm(q[:, 0] - q[:, 2], axis=1)
    quads[odd] = np.roll(quads[odd], -1, 1)
    tris, lab = labelled(p, np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]), ops, 0.03 * cell)
    keep = np.isin(lab, SEE_THROUGH) == panes
    if not keep.any():
        return None
    tris, lab = tris[keep], lab[keep]
    if panes:
        return tris, lab

    def normal(q):
        e = np.eye(3) * 0.0004
        f = field(np.concatenate([q + k for k in e] + [q - k for k in e])).reshape(6, -1)
        n = (f[:3] - f[3:]).T
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)

    return grooved(tris, lab, body.seams, body.GAP, normal, body.GAP_DARK, body.DARK)


def shell(cell, pool):
    """The cubes the skin passes through, surfaced on all cores."""
    size = BLOCK * cell
    n = [int(np.ceil((hi - lo) / size)) for lo, hi in zip(ORIGIN, FAR)]
    ids = np.stack(np.meshgrid(*(np.arange(k) for k in n), indexing='ij'), -1).reshape(-1, 3)
    g = Points(((ids + 0.5) * size + ORIGIN).astype(np.float32))
    reach = 1.6 * size * 3**0.5 / 2
    near = np.abs(Scene(g).apply(body.body_ops(g)).d) < reach
    panes = (np.abs(Scene(g).apply(body.shell_ops(g)).d) < reach) & (see_through(g) < reach)
    jobs = [(tuple(i), cell, False) for i in ids[near]] + [(tuple(i), cell, True) for i in ids[panes]]
    done = [r for r in pool.imap_unordered(surface, jobs, chunksize=16) if r]
    tris, lab = (np.concatenate(k) for k in zip(*done))
    return tris, np.array([MATERIALS.index(SHELL[i]) for i in range(len(SHELL))], np.uint16)[lab]


def build(cell=0.004, shift=True):
    with Pool() as pool:
        tris, part = shell(cell, pool)
    out_t, out_p = [tris], [part]
    for name, t in hard.parts():
        out_t.append(np.asarray(t, np.float32))
        out_p.append(np.full(len(t), MATERIALS.index(name), np.uint16))
    tris, part = np.concatenate(out_t), np.concatenate(out_p)
    if shift:
        tris[:, :, 2] += AXLE_F
    return tris, part


if __name__ == '__main__':
    cell = float(sys.argv[1]) if len(sys.argv) > 1 else 0.004
    out = sys.argv[2] if len(sys.argv) > 2 else 'sources/cars/audi-quatro-gto/parts.stl'
    tris, part = build(cell)
    write_stl(out, tris, part)
    lo, hi = tris.reshape(-1, 3).min(0), tris.reshape(-1, 3).max(0)
    print(f'{len(tris)} triangles -> {out}')
    print('extent x %.3f..%.3f  y %.3f..%.3f  z %.3f..%.3f' % (lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]))
    for i, name in enumerate(MATERIALS):
        print(f'  {name}: {(part == i).sum()}')
