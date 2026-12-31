"""
The shell's own panel gaps, made to read. Its panels are separate sheets with their edges turned in, 3-6 mm apart, but the
turned-in lips are painted and nothing lies behind them, so a gap caught the light. Here the lips go dark, and a dark
ribbon closes each gap from behind: the line is as wide as the panels' own edges stand apart.
"""

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

NEAR = 0.011  # edges closer than this to another panel are a gap


def weld(tris, step=3e-4):
    _, first, ids = np.unique(np.round(tris.reshape(-1, 3) / step).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    return tris.reshape(-1, 3)[first], ids.reshape(-1, 3)


def sampled(a, b, step=5e-4):
    n = np.maximum(2, np.ceil(np.linalg.norm(b - a, axis=1) / step).astype(int) + 1)
    return np.concatenate([p + (q - p) * np.linspace(0, 1, k)[:, None] for p, q, k in zip(a, b, n)]), np.repeat(np.arange(len(a)), n)


def darkened(body, lens, skip):
    """(body without its lips, the lips and ribbons): `skip(points) -> bool` leaves edges alone."""
    p, f = weld(body)
    lab = connected_components(coo_matrix((np.ones(f.size), (f.ravel(), f[:, [1, 2, 0]].ravel())), shape=(len(p), len(p))), directed=False)[1]
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    tri = np.tile(np.arange(len(f)), 3)
    _, first, n = np.unique(np.sort(e, 1), axis=0, return_index=True, return_counts=True)
    first = first[n == 1]
    e, tri = e[first], tri[first]
    # long edges in short lengths, each on its own
    a, b, owner = [], [], []
    for (i, j), t in zip(e, tri):
        k = max(1, int(np.ceil(np.linalg.norm(p[j] - p[i]) / 0.02)))
        s = np.linspace(0, 1, k + 1)[:, None]
        q = p[i] + (p[j] - p[i]) * s
        a.append(q[:-1])
        b.append(q[1:])
        owner += [t] * k
    a, b, owner = np.concatenate(a), np.concatenate(b), np.array(owner)
    label = lab[f[owner, 0]]
    mid = (a + b) / 2
    pts, of = sampled(a, b, 0.001)
    seam = np.zeros(len(a), bool)
    glass = cKDTree(lens.reshape(-1, 3))
    for m in np.unique(label):
        mine = label == m
        other = ~mine[of]
        if other.any():
            seam[mine] = cKDTree(pts[other]).query(mid[mine])[0] < NEAR
    lamp = ~seam & (glass.query(mid)[0] < 0.016) & (mid[:, 2] > 0.2)
    seam &= ~skip(mid)
    edge = seam | lamp
    # which way the panel looks near each edge, not its lip: the mean over the skin round it
    fn = np.cross(body[:, 1] - body[:, 0], body[:, 2] - body[:, 0])
    area = np.linalg.norm(fn, axis=1)
    fn /= np.maximum(area[:, None], 1e-15)
    c = body.mean(1)
    fn *= np.where((fn * (c - (0, 0.55, -1.25)) * (1, 1, 0.5)).sum(1) < 0, -1, 1)[:, None]
    n = np.clip((area / 2 / 2e-5).astype(int), 1, 400)
    of_tri = np.repeat(np.arange(len(body)), n)
    rng = np.random.default_rng(1)
    r = rng.random((len(of_tri), 2))
    r[r.sum(1) > 1] = 1 - r[r.sum(1) > 1]
    t = body[of_tri]
    skin = t[:, 0] + (t[:, 1] - t[:, 0]) * r[:, :1] + (t[:, 2] - t[:, 0]) * r[:, 1:]
    weight = (area / n)[of_tri]
    tree = cKDTree(skin)

    def facing(q, reach):
        out = np.zeros((len(q), 3))
        for i, near in enumerate(tree.query_ball_point(q, reach)):
            out[i] = (fn[of_tri[near]] * weight[near][:, None]).sum(0) if near else (0, 1, 0)
        return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)

    qa, qb = a[seam], b[seam]
    nrm = facing((qa + qb) / 2, 0.03)
    along = qb - qa
    along /= np.maximum(np.linalg.norm(along, axis=1, keepdims=True), 1e-12)
    across = np.cross(nrm, along) * 0.009
    down = nrm * 0.002
    p0, p1 = qa - along * 0.001 - down, qb + along * 0.001 - down
    dark = np.concatenate([np.stack([p0 - across, p1 - across, p1 + across], 1), np.stack([p0 - across, p1 + across, p0 + across], 1)])
    flip = (np.cross(dark[:, 1] - dark[:, 0], dark[:, 2] - dark[:, 0]) * np.concatenate([nrm, nrm])).sum(1) < 0
    dark[flip] = dark[flip][:, ::-1]
    # the lips: faces by such an edge that turn away from the panel
    lip = np.zeros(len(body), bool)
    face = lab[f[:, 0]]
    width = area / np.linalg.norm(body - np.roll(body, 1, 1), axis=2).max(1)
    for m in np.unique(face):
        own = edge & (label == m)
        if own.any():
            mine = np.flatnonzero(face == m)
            d = cKDTree(sampled(a[own], b[own])[0]).query(c[mine])[0]
            near, d = mine[d < 0.035], d[d < 0.035]
            turn = (fn[near] * facing(c[near], 0.03)).sum(1)
            lip[near] = (turn < 0.2) | ((turn < 0.6) & (d < 0.02)) | ((turn < 0.86) & (d < 0.015)) | ((turn < 0.95) & (d < 0.008) & (width[near] < 0.006))
    return body[~lip], np.concatenate([body[lip], dark])
