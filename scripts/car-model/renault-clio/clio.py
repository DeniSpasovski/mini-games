"""
What the Maxi Clio takes from the two source models, in the drawing frame of the build: metres, +x the car's left, +y up from
the road, +z the nose, z = 0 at the front axle.

    shell  "Renault Clio Wiilliams" (sketchfab 7bf1d649376f4fe59e1e2a61a1cff95e): body, glass, black trim, lamps
    cabin  "Citroen Saxo race" (sketchfab 4b5c440854be4053af333c2d47be0124): stripped tub with its cage, seats, dash, belts

Neither model's origin is confirmed: keep the files and anything built from them out of pushes.
"""

import os
import sys

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, '..')]
from gltfio import load_glb, primitives  # noqa: E402

SHELL = 'sources/cars/renault-clio/clio/model.glb'
CABIN = 'sources/cars/renault-clio/saxo/model.glb'
SCALE = 1.0215  # the shell's axles 2.472 m apart, as published
FRONT_HUB = 1.208  # the front axle in the scaled shell
DROP = 0.03  # how far the body sits lower on its springs than the road car's
LIFT = 0.02 - DROP  # the model's tyres reach 2 cm under its ground


def place(p):
    p = p * SCALE
    p[..., 1] += LIFT
    p[..., 2] -= FRONT_HUB
    return p


def place_cabin(p):
    p = p.copy()
    p[..., 1] += LIFT
    p[..., 2] -= 0.057 + FRONT_HUB
    return p


def pieces(tris, step=5e-4):
    """The connected pieces of a triangle soup."""
    ids = np.unique(np.round(tris.reshape(-1, 3) / step).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1, 3)
    n = ids.max() + 1
    e = coo_matrix((np.ones(3 * len(ids)), (ids.ravel(), ids[:, [1, 2, 0]].ravel())), shape=(n, n))
    lab = connected_components(e, directed=False)[1][ids[:, 0]]
    order = np.argsort(lab, kind='stable')
    cuts = np.flatnonzero(np.diff(lab[order])) + 1
    return np.split(tris[order], cuts)


def load(path):
    g, b = load_glb(path)
    out = {}
    for _, mat, t in primitives(g, b):
        out.setdefault(mat, []).append(np.asarray(t, float))
    return {k: np.concatenate(v) for k, v in out.items()}


def unbadged(tris):
    """Without the maker's badges: small pieces on the centre line, filed under the underbody."""
    keep = []
    for p in pieces(tris):
        lo, hi = p.reshape(-1, 3).min(0), p.reshape(-1, 3).max(0)
        ends = hi[2] > 0.5 or lo[2] < -2.9
        if not (ends and hi[0] - lo[0] < 0.08 and abs(lo[0] + hi[0]) < 0.04 and lo[1] > 0.5 and hi[1] < 0.72):
            keep.append(p)
    return np.concatenate(keep)


def lifted(body, cy, end, y0, y1):
    """An end without the badge's moulded seat: its corners lifted onto a surface fitted round it. `cy` = the badge's
    height, `end` = 1 at the nose, -1 at the tail, `y0..y1` = the smooth panel round it."""
    out = body.copy()
    v = out.reshape(-1, 3)
    x, y, z = v.T
    at = z > 0.5 if end > 0 else z < -2.9
    r = np.hypot(x / 0.036, (y - cy) / 0.045)
    ring = (r > 1) & (r < 2.6) & at & (y > y0) & (y < y1)
    def terms(k):
        return np.column_stack([np.ones(k.sum()), x[k] ** 2, y[k], y[k] ** 2])

    fit = np.linalg.lstsq(terms(ring), z[ring], rcond=None)[0]
    seat = (r <= 1) & at
    v[seat, 2] = end * np.maximum(end * v[seat, 2], end * (terms(seat) @ fit))
    return out


def filled(body, cy, end):
    """An end without the badge's moulded seat: its triangles out, new ones in on the panel's own curve. `cy` = the badge's
    height, `end` = 1 at the nose, -1 at the tail."""
    from scipy.interpolate import RBFInterpolator
    from scipy.spatial import Delaunay
    from shapely import contains_xy
    from shapely.geometry import LineString
    from shapely.ops import polygonize

    x, y, z = body.reshape(-1, 3).T
    r = np.where(z > 0.5 if end > 0 else z < -2.9, np.hypot(x / 0.038, (y - cy) / 0.047), 9)
    seat = (r <= 1).reshape(-1, 3).any(1)
    # the hole's outline: the edges only one of its triangles has
    _, first, ids = np.unique(np.round(body[seat].reshape(-1, 3) / 2e-5), axis=0, return_index=True, return_inverse=True)
    pts, ids = body[seat].reshape(-1, 3)[first], ids.reshape(-1, 3)
    ids = ids[np.unique(np.sort(ids, 1), axis=0, return_index=True)[1]]  # some lie there twice
    edges = np.sort(np.concatenate([ids[:, [0, 1]], ids[:, [1, 2]], ids[:, [2, 0]]]), 1)
    edges, n = np.unique(edges, axis=0, return_counts=True)
    edges = edges[n == 1]
    rim = pts[np.unique(edges)]
    # the panel round it says how it goes on inside
    near = np.concatenate([rim, body.reshape(-1, 3)[(r > 1) & (r < 1.9)]])
    near = near[np.unique(np.round(near[:, :2], 3), axis=0, return_index=True)[1]]
    curve = RBFInterpolator(near[:, :2] * 100, near[:, 2], smoothing=1e-7)
    gx, gy = np.meshgrid(np.arange(-0.08, 0.0801, 0.008), np.arange(cy - 0.08, cy + 0.0801, 0.008))
    grid = np.column_stack([gx.ravel(), gy.ravel()])
    out = [body[~seat]]
    for poly in polygonize([LineString(pts[e][:, :2]) for e in edges]):
        ring = np.array(poly.exterior.coords)[:-1]
        ring = np.array([rim[np.argmin(np.hypot(*(rim[:, :2] - q).T))] for q in ring])
        g = grid[contains_xy(poly.buffer(-0.004), grid[:, 0], grid[:, 1])]
        # none so near a long edge that the mesh would cross it
        mid, half = (ring + np.roll(ring, -1, 0))[:, :2] / 2, np.linalg.norm((ring - np.roll(ring, -1, 0))[:, :2], axis=1) / 2
        g = g[(np.linalg.norm(g[:, None] - mid[None], axis=2) > half * 1.02).all(1)]
        p = np.concatenate([ring, np.column_stack([g, curve(g * 100)])]) if len(g) else ring
        t = Delaunay(p[:, :2]).simplices
        c = p[t].mean(1)
        new = p[t[contains_xy(poly, c[:, 0], c[:, 1])]]
        n = np.cross(new[:, 1] - new[:, 0], new[:, 2] - new[:, 0])
        new[n[:, 2] * end < 0] = new[n[:, 2] * end < 0][:, ::-1]
        out.append(new)
    return np.concatenate(out)


def unfinned(tris):
    """Without the small slivers of the road car's arch liners, which would stand up through the flares."""
    def fin(p):
        q = p.reshape(-1, 3)
        return len(p) < 60 and np.abs(q[:, 0]).max() > 0.7 and q[:, 1].max() > 0.72

    return np.concatenate([p for p in pieces(tris) if not fin(p)])


def unplated(tris):
    """Without both number plates' black backings, which the underbody material holds."""
    c = tris.mean(1)
    plate = (np.abs(c[:, 0]) < 0.3) & (c[:, 1] > 0.3) & (c[:, 1] < 0.49)
    return tris[~(plate & ((c[:, 2] < -2.98) | (c[:, 2] > 0.5)))]


def shell():
    """The road car's parts by name: body, plate, trim, glass, lens, under, exhaust."""
    src = {k: place(v) for k, v in load(SHELL).items()}
    out = {
        'body': lifted(filled(src['Carroserie'], 0.589, 1), 0.677, -1, 0.62, 0.75),
        'glass': src['Vitres'],
        'lens': src['Phares_AV'],
        'tail_lens': src['Phares'][src['Phares'][..., 2].max(1) < -2.5],
        'under': unplated(unfinned(unbadged(src['Dessous_de_caisse']))),
        'exhaust': src['Dessous_-_Pot_Echappement'],  # its end is the kit's
    }
    trim, plate = [], []
    for p in pieces(src['Plastic_Noir']):
        lo, hi = p.reshape(-1, 3).min(0), p.reshape(-1, 3).max(0)
        flat = hi[1] - lo[1] < 0.09
        rub = flat and lo[1] > 0.36 and hi[1] < 0.53  # side and bumper rubbing strips
        sill = hi[1] < 0.3
        wiper = lo[1] > 0.74 and hi[1] < 0.99 and lo[2] > -0.45 and hi[2] < 0.1 and hi[0] - lo[0] > 0.2  # ours move
        tail_plate = hi[2] < -2.9 and hi[0] - lo[0] > 0.8 and hi[1] < 0.63  # the number plate's black box, painted instead
        badge = hi[2] < -2.9 and hi[0] - lo[0] < 0.07 and abs(lo[0] + hi[0]) < 0.04 and lo[1] > 0.6 and hi[1] < 0.72
        aerial = hi[1] > 1.33 and max(-lo[0], hi[0]) < 0.03  # the real car runs none, and it stood in the roof scoop
        if tail_plate:
            plate.append(p)
        elif not (rub or sill or wiper or badge or aerial):
            trim.append(p)
    out['trim'] = np.concatenate(trim)
    out['plate'] = np.concatenate(plate)
    return out


# Saxo material -> our part material. What is not listed stays behind (its panels, engine, wheels, lamps, glass, badges).
CABIN_KINDS = {
    'r2sax_int_chassis': 'cagedark',
    'r2sax_int_carpet': 'satin',
    'r2sax_plastic_int': 'interior',
    'lkrl_alcantara_new': 'interior',
    'r2sax_seat_cuir': 'interior',
    'r2sax_seat_cuir_a': 'carbonmatte',
    'r2sax_carbon': 'carbonmatte',
    'r2sax_belt': 'flagred',
    'RRpbrCandyRed': 'flagred',
    'r2sax_interior': 'interior',
    'r2sax_interior_a': 'interior',
    'r2sax_interior_b': 'interior',
    'r2sax_shifter_boot': 'rubber',
    'r2sax_steer_stitch': 'flagred',
    'r2sax_gauges': 'gloss',
    'RRpbrMatteBlack': 'trim',
    'bolide_plastic': 'trim',
    'bolide_baremetal': 'satin',
    'RRpbrSteel': 'satin',
    'RRpbrAluminumPolish': 'satin',
    'RRpbrAluminumSemiPolish': 'satin',
}
# loose hardware: only what stands inside the cabin
LOOSE = ('bolide_plastic', 'bolide_baremetal', 'RRpbrSteel', 'RRpbrAluminumPolish', 'RRpbrAluminumSemiPolish', 'RRpbrMatteBlack')


def cabin():
    """{part material: triangles} of the Saxo's race interior, placed in the shell."""
    out = {}
    for mat, t in load(CABIN).items():
        kind = CABIN_KINDS.get(mat)
        if not kind:
            continue
        t = place_cabin(t)
        if mat in LOOSE:
            keep = []
            for p in pieces(t):
                lo, hi = p.reshape(-1, 3).min(0), p.reshape(-1, 3).max(0)
                if lo[0] > -0.7 and hi[0] < 0.7 and hi[1] < 1.1 and lo[2] > -2.45 and hi[2] < -0.34:
                    keep.append(p)
            if not keep:
                continue
            t = np.concatenate(keep)
        out.setdefault(kind, []).append(t)
    return {k: np.concatenate(v) for k, v in out.items()}
