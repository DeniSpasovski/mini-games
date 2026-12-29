"""
Surfaces a body given as sdfkit ops cube by cube on all cores, with its sharp edges kept and its paint borders cut exactly:
`shell(body_ops, origin, far, cell)` -> (triangles [n, 3, 3], label per triangle).
"""

from multiprocessing import Pool

import numpy as np
from sdfkit import Points, Scene, grooved, labelled, nets

BLOCK = 24  # cells along the edge of a cube
_job = {}


class Block:
    """One cube of the voxel grid (sdfkit's Grid interface), one cell wider on its low side than the cube it surfaces."""

    def __init__(self, at, cell, origin):
        x, y, z = (((np.arange(-1, BLOCK + 1) + i * BLOCK) * cell + lo).astype(np.float32) for i, lo in zip(at, origin))
        self.X, self.Y, self.Z = x[None, None, :], y[None, :, None], z[:, None, None]
        self.shape = (BLOCK + 2,) * 3


def _start(*args):
    _job['ops'], _job['origin'], _job['cell'], _job['gaps'] = args


def _surface(at):
    ops, origin, cell = _job['ops'], _job['origin'], _job['cell']
    d = Scene(g := Block(at, cell, origin)).apply(ops(g)).d
    if d.min() >= 0 or d.max() <= 0:
        return None

    def place(q):
        return (q - 1 + np.array(at) * BLOCK) * cell + origin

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
    if not _job['gaps']:
        return tris, lab

    def normal(q):
        e = np.eye(3) * 0.0004
        f = field(np.concatenate([q + k for k in e] + [q - k for k in e])).reshape(6, -1)
        n = (f[:3] - f[3:]).T
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)

    seams, profile, dark, label = _job['gaps']
    return grooved(tris, lab, seams, profile, normal, dark, label)


def shell(ops, origin, far, cell, gaps=None):
    size = BLOCK * cell
    n = [int(np.ceil((hi - lo) / size)) for lo, hi in zip(origin, far)]
    ids = np.stack(np.meshgrid(*(np.arange(k) for k in n), indexing='ij'), -1).reshape(-1, 3)
    g = Points(((ids + 0.5) * size + origin).astype(np.float32))
    near = np.abs(Scene(g).apply(ops(g)).d) < 1.7 * size * 3**0.5 / 2
    with Pool(initializer=_start, initargs=(ops, origin, cell, gaps)) as pool:
        done = [r for r in pool.imap_unordered(_surface, [tuple(i) for i in ids[near]], chunksize=8) if r]
    return tuple(np.concatenate(k) for k in zip(*done))
