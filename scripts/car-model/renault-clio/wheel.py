"""
The Renault Clio's own rally wheel, built in code: a 17" sixteen-spoke rim with a dished face, four studs and a centre cap,
plus the plain tyre the converter measures against. Axle = z, outer face at z max, metres.

    python3 -I scripts/car-model/renault-clio/wheel.py
    node scripts/car-model/wheel-stl-to-glb.mjs sources/cars/renault-clio/rim.stl sources/cars/renault-clio/tyre.stl \
        public/models/cars/renault_clio_wheel.glb --keep --barrel 0.208

Needs numpy, scipy, shapely.
"""

import os
import sys

import numpy as np
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, '..', 'yugo-rally'), os.path.join(HERE, '..', 'norma-m20-fc')]
from kit import dense, facing, sheet, strip  # noqa: E402
from sdfkit import write_stl  # noqa: E402
from solids import lathe  # noqa: E402

V = np.array
BARREL = 0.208  # bead seat radius
WIDTH = 0.2
SPOKES = 16
FACE = 0.074  # where the spokes' outer ends stand (z); the lip is at WIDTH / 2
DISH = 0.03  # how far the hub stands back from them


def dish(r):
    """z of the face at radius r."""
    t = np.clip((r - 0.055) / (0.186 - 0.055), 0, 1)
    return FACE - DISH * (1 - t) ** 1.6 + 0.006 * np.sin(np.pi * t)


def turned(profile, sides=96, ref_out=True):
    """A shell of revolution round z through [(z, r), ...]."""
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    rows = [np.column_stack([r * np.cos(a), r * np.sin(a), np.full(sides, z)]) for z, r in profile]

    def ref(c):
        out = np.column_stack([c[:, 0], c[:, 1], np.zeros(len(c))])
        return out if ref_out else -out

    return strip(rows, ref, True)


def face():
    disc = Point(0, 0).buffer(0.19, 64)
    windows = []
    for i in range(SPOKES):
        a0 = 2 * np.pi * (i + 0.5) / SPOKES
        # a window between two spokes: wide at the rim, narrow at the hub
        pts = []
        for r, half in ((0.086, 0.0105), (0.12, 0.0165), (0.15, 0.022), (0.178, 0.027)):
            pts.append((r, half))
        right = [(r * np.cos(a0) + h * np.sin(a0), r * np.sin(a0) - h * np.cos(a0)) for r, h in pts]
        left = [(r * np.cos(a0) - h * np.sin(a0), r * np.sin(a0) + h * np.cos(a0)) for r, h in pts]
        windows.append(Polygon(right + left[::-1]).buffer(-0.004).buffer(0.004, 8))
    poly = disc.difference(unary_union(windows))
    holes = [V(h.coords)[:-1] for h in poly.interiors]
    ring = V(poly.exterior.coords)[:-1]
    out = []
    for off, face_to in ((0.0, 1), (-0.016, -1)):
        place = lambda q, off=off: np.column_stack([q, dish(np.hypot(q[:, 0], q[:, 1])) + off])  # noqa: E731
        out.append(sheet(ring, place, (0, 0, face_to), 0.0065, holes))
    for h in holes:
        e = dense(h, 0.006, True)
        mid = e.mean(0)
        r = np.hypot(e[:, 0], e[:, 1])
        rows = []
        for dz, grow in ((0.0, 0.0), (-0.002, -0.0016), (-0.016, -0.0016)):
            q = e + (mid - e) / np.linalg.norm(mid - e, axis=1, keepdims=True) * -grow
            rows.append(np.column_stack([q, dish(r) + dz]))
        out.append(strip(rows, lambda c, m=mid: np.column_stack([m - c[:, :2], np.zeros(len(c))]), True))
    return np.concatenate(out)


def rim():
    h = WIDTH / 2
    parts = [face()]
    # barrel and lips: outside, then what one sees inside it
    parts.append(turned([(-h + 0.003, 0.222), (-h + 0.009, 0.222), (-h + 0.016, BARREL), (-0.03, BARREL - 0.012), (0.02, BARREL - 0.012), (h - 0.014, BARREL), (h - 0.006, 0.222), (h + 0.004, 0.222)]))
    parts.append(turned([(-h + 0.003, 0.212), (-h + 0.014, 0.196), (-0.03, 0.182), (0.02, 0.182), (FACE - 0.02, 0.19)], ref_out=False))
    # the outer lip, stepping down to the face
    a = np.linspace(0, 2 * np.pi, 96, endpoint=False)

    def circle(z, r):
        return np.column_stack([r * np.cos(a), r * np.sin(a), np.full(96, z)])

    lip = [circle(h + 0.004, 0.222), circle(h + 0.006, 0.216), circle(h + 0.002, 0.204), circle(FACE + 0.008, 0.199), circle(FACE, 0.188), circle(FACE - 0.004, 0.186)]
    parts.append(strip(lip, (0, 0, 1), True))
    # hub: cap, studs
    z0 = dish(0.04)
    parts.append(lathe((0, 0, z0 - 0.02), (0, 0, 1), [(0, 0.066), (0.021, 0.066), (0.026, 0.058), (0.027, 0.03)], sides=48))
    parts.append(lathe((0, 0, z0 + 0.004), (0, 0, 1), [(0, 0.028), (0.014, 0.027), (0.021, 0.018), (0.023, 0.006)], sides=32))
    for i in range(4):
        t = np.pi / 4 + i * np.pi / 2
        c = (0.05 * np.cos(t), 0.05 * np.sin(t), z0 + 0.004)
        parts.append(lathe(c, (0, 0, 1), [(0, 0.0125), (0.006, 0.0125), (0.008, 0.009), (0.016, 0.008), (0.018, 0.005)], sides=6))
    return np.concatenate(parts)


def tyre():
    h = WIDTH / 2
    return turned([(-h + 0.01, BARREL), (-h, 0.26), (-h + 0.02, 0.3), (h - 0.02, 0.3), (h, 0.26), (h - 0.01, BARREL)], sides=64)


if __name__ == '__main__':
    for name, tris in (('rim', rim()), ('tyre', tyre())):
        path = f'sources/cars/renault-clio/{name}.stl'
        write_stl(path, tris, np.zeros(len(tris), np.uint16))
        print(f'{len(tris)} triangles -> {path}')
