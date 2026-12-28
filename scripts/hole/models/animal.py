"""Animal Island animals: smooth one-piece toy bodies with painted markings. Kit and axes: animal_kit.py.

usage:  pip install bpy scikit-image
        python3 scripts/hole/models/bake.py animal

Families share one generator, so every size of an animal looks the same; `_big` / `_giant` wear a glowing collar and a
barcode tag.
Each builder gets the catalog size scaled to about 2 units (w long, d wide, h high) and fills that box: the game
scales the model to the catalog size, so a shape drawn to other proportions would come out squashed. Legs are parts
of their own.
"""
import math
import os
import re
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bake  # noqa: E402
from animal_kit import (PAINT, PLUSH, Model, Sculpt, above, bands, below, both, either, norm, outward, rgb, rot,  # noqa: E402
                        shade, spot, v)

GLOW = "#5dff8a"
BLACK = "#1c1718"
CREAM = "#fdf3e0"
PINK = "#f4a6b2"

FAMILIES = {}


def family(*names, budget=(1000, 300)):
    def deco(fn):
        for n in names:
            FAMILIES[n] = (fn, budget)
        return fn

    return deco


class Ctx:
    def __init__(self, item, w, d, h, lab, giant):
        self.id, self.w, self.d, self.h, self.lab, self.giant = item, w, d, h, lab, giant
        self.patch = None


def body_tris(m, full):
    """Triangles of the body skin, by detail."""
    return max(60, int((full * 0.44 if m.lod == 0 else full * 0.14) * m.squeeze))


def collar(m, c, x, z, r, tilt=25):
    if c.lab:
        m.around(m.core, (x, 0, z), (0, 90 - tilt, 0), r * 0.13, GLOW)


def lab_patch(c, at, r):
    """Where the number patch (no text) of a lab-grown animal goes; stick_patch lays it on the finished body."""
    if c.lab:
        c.patch = (at, float(np.min(r)) * 0.8)
    return []


def stick_patch(m, c):
    """A small barcode tag draped over the body, as a part of its own so its corners stay square."""
    if not c.patch or m.core is None:
        return
    (x, y, z), h = c.patch
    h *= 0.8
    bars = m.q((1.6, 1, 0.5, 0.6, 1, 0.6, 0.5, 0.6, 1.6), (1.6, 1.4, 1.4, 1.4, 1.6))  # pale, dark, pale, ...
    cuts = np.concatenate([[0], np.cumsum(bars)]) / sum(bars) * 2 - 1
    k, n = len(cuts), m.q(4, 3)
    u, w = np.meshgrid(cuts * 1.2 * h + x, np.linspace(-1, 1, n) * h * 0.8 + y, indexing="ij")
    p = np.stack([u.ravel(), w.ravel(), np.full(k * n, z + h * 2)], 1)
    for _ in range(40):  # drop the grid onto the skin
        p[:, 2] -= np.clip(m.core(p), 0, h * 0.25)
    nrm = m.core.grad(p)
    p = p + nrm * 0.007
    for ink, first in (("#eef0e6", 0), ("#2f3b3a", 1)):
        faces = []
        for a in range(first, k - 1, 2):
            for b in range(n - 1):
                q = a * n + b
                faces += [(q, q + n, q + n + 1), (q, q + n + 1, q + 1)]
        m.add(p, np.array(faces), nrm, ink, "plush")


# ------------------------------------------------------------------------------------------ four legs
def quad(m, c, color, *, leg=0.3, legr=0.16, legc=None, hoof=None, paw=None, head=0.27, headc=None, neck=0.0,
         neckr=0.6, bodyh=0.4, bodyw=0.46, tailroom=0.12, muzzle=(0.45, 0.52), muzzlec=None, nose=BLACK,
         ears="round", earc=None, inner=PINK, earsize=1.0, tail="stub", tailc=None, tailtip=None, horns=None,
         marks=(), legmarks=None, belly=None, eye=0.17, patch=None, hump=0, wool=False, trunk=False, mane=None,
         crest=None, spikes=None, tris=640, mat="plush", facec=None, headmarks=()):
    """A standing chibi animal. Lengths in shares of the height / width; muzzle = (length, radius) in head radii."""
    W, D, H = c.w, c.d, c.h
    wide = {"big": 1.2 if trunk else 1.6, "flop": 1.4}.get(ears, 1.0)
    wide = max(wide, 1.7 if horns == "palm" else 1.35 if mane else 1.0)
    R = min(head * H * 1.08, D * (0.55 if trunk else 0.57) / max(1.0, wide * 0.8))
    side = min(1.0, D * 0.57 / (wide * R))  # ears and antlers tuck in where the item is narrow
    earh = {"long": 1.35, "point": 0.75, "round": 0.4, "big": 0.1, "flop": 0.1, "none": 0.0, "tuft": 0.5}[ears] * R * earsize
    ml, mr = muzzle
    hx = W / 2 - R * max(0.95, 0.62 + ml + mr * 0.4)
    if trunk:
        hx = W / 2 - R * 1.6
    hz = min(H - R * 0.95 - earh * 0.75, H * 0.92 - R * 0.6) if neck == 0 else H - R - earh * 0.7
    bz0 = leg * H * 0.82  # underside of the body
    brz = bodyh * H / 2
    bcz = bz0 + brz
    hz = max(hz, bcz + brz * 0.3)
    x0 = -W / 2 + tailroom * W
    x1 = hx + R * 0.15 - neck * W * 0.12
    bx, brx = (x0 + x1) / 2, (x1 - x0) / 2
    bry = D * bodyw
    s = Sculpt()
    if wool:
        s.ball((bx, 0, bcz), (brx * 0.88, bry * 0.86, brz * 0.88))
        rng = np.random.default_rng(3)
        for i in range(30):
            d = norm(rng.normal(size=3))
            d[2] = abs(d[2]) * (1 if i % 4 else -0.5)
            rr = min(brz, bry) * 0.4
            s.ball((bx + d[0] * brx * 0.78, d[1] * bry * 0.72, bcz + d[2] * brz * 0.75), rr, k=0.03)
    else:
        s.ball((bx, 0, bcz), (brx, bry, brz))
    if hump:
        for i in range(hump):
            hxp = bx + brx * (0.1 if hump == 1 else (0.38 - 0.76 * i))
            s.ball((hxp, 0, bcz + brz * 0.82), (brx * 0.3, bry * 0.55, brz * 0.6), k=0.1)
    head_parts = Sculpt()
    if neck > 0:
        nr = R * neckr
        s.limb((x1 - brx * 0.3, 0, bcz + brz * 0.2), (hx - R * 0.15, 0, hz - R * 0.3), nr * 1.35, nr, k=0.12)
        s.ball((hx, 0, hz), (R, min(R * 1.02, D * 0.5), R * 0.95), k=0.08)
    else:
        s.ball((hx, 0, hz), (R, min(R * 1.08, D * (0.55 if trunk else 0.57)), R * 0.93), k=min(0.14, R * 0.3))
    # muzzle
    mx, mz = hx + R * (0.68 + ml * 0.45), hz - R * 0.28
    if mr > 0 and not trunk:
        s.limb((hx + R * 0.4, 0, hz - R * 0.2), (mx + R * ml * 0.2, 0, mz), R * mr * 1.05, R * mr * 0.8, k=0.07)
    if trunk:
        s.tube([(hx + R * 0.75, 0, hz - R * 0.1), (hx + R * 1.25, 0, hz - R * 0.75), (hx + R * 1.2, 0, max(R * 0.55, hz - R * 1.7)),
                (W / 2 - R * 0.2, 0, max(R * 0.2, hz - R * 2.2))], [R * 0.4, R * 0.3, R * 0.22, R * 0.18], k=0.1)
    paints = []
    if belly:
        paints.append((spot((bx + brx * 0.15, 0, bz0), (brx * 0.95, bry * 0.85, brz * 0.75)), belly))
    if wool:
        paints = []
    if muzzlec and mr > 0:
        paints.append((spot((mx + R * ml * 0.35, 0, mz - R * 0.08), (R * (mr + ml * 0.45), R * mr * 1.45, R * mr * 1.15)), muzzlec))
    geo = (bx, brx, bry, bcz, brz, hx, hz, R, x1)
    for mk in marks(geo) if callable(marks) else marks:
        paints.append(mk)
    for mk in headmarks(geo) if callable(headmarks) else headmarks:
        paints.append(mk)
    if facec:
        # a head in another colour, bulging past the woolly body
        face = both(spot((hx + R * 0.12, 0, hz - R * 0.1), (R * 1.12, R * 1.15, R * 1.02)), above("x", hx - R * 0.55))
        paints.append((face, facec))
    paints += lab_patch(c, (bx - brx * 0.15, 0, bcz + brz), (brx * 0.2, bry * 0.34, brz * 0.45))
    base = headc if headc and neck == 0 and wool else color
    m.blob(s, base, body_tris(m, tris), paints, mat=mat, detail=max(0.045, min(W, H) * 0.035))
    # ---- eyes, nose
    ex = hx + R * 0.8
    m.eye((ex, R * 0.42, hz + R * 0.16), R * eye, look=(1, 0.35, 0.2))
    if nose and not trunk:
        nx = mx + R * ml * 0.2 + R * mr * 0.74
        nz = mz + R * mr * 0.28
        if nose == "pig":
            m.ell((nx, 0, mz), (R * 0.14, R * mr * 0.82, R * mr * 0.66), "#f08d9c", "plush")
            for sd in (1, -1):
                m.ell((nx + R * 0.12, sd * R * mr * 0.28, mz), (R * 0.05, R * 0.08, R * 0.12), "#7a3b46", "plastic", seg=m.q(6, 4), rings=3)
        else:
            m.ell((nx, 0, nz), (R * 0.13, R * 0.2, R * 0.13), nose, "plastic", seg=m.q(8, 5), rings=m.q(5, 3))
    # ---- ears
    ec = earc or color
    for sd in (1, -1):
        if ears == "round":
            at = (hx - R * 0.12, sd * R * 0.68, hz + R * 0.76)
            turn = (sd * 20, 0, -sd * 25)
            m.ell(at, (R * 0.18 * earsize, R * 0.34 * earsize, R * 0.34 * earsize), ec, turn=turn)
            if m.lod == 0 and inner:
                m.ell((at[0] + R * 0.2 * earsize, at[1], at[2]), (R * 0.06, R * 0.2 * earsize, R * 0.2 * earsize), inner,
                      turn=turn, seg=8, rings=4)
        elif ears in ("point", "long", "tuft"):
            L = {"point": 0.95, "long": 1.55, "tuft": 0.6}[ears] * R * earsize
            base_ = v(hx - R * 0.15, sd * R * 0.52, hz + R * 0.62)
            tip = base_ + norm(v(-0.18, sd * (0.42 if ears != "long" else 0.3), 1)) * L
            if ears == "long":
                mid = (base_ + tip) / 2
                m.tube([base_, mid, tip], [R * 0.18, R * 0.26, R * 0.1], ec, sides=m.q(7, 4))
                if m.lod == 0 and inner:
                    f = v(R * 0.17, 0, 0)
                    m.tube([base_ * 0.7 + mid * 0.3 + f, mid + f * 1.15, tip * 0.75 + mid * 0.25 + f * 0.6],
                           [R * 0.08, R * 0.15, R * 0.04], inner, sides=6)
            else:
                m.tube([base_, tip], [R * 0.32 * earsize, R * 0.03], ec, sides=m.q(8, 4), caps=(False, False))
                if m.lod == 0 and inner:
                    f = v(R * 0.16, 0, 0)
                    m.tube([base_ * 0.85 + tip * 0.15 + f, tip * 0.75 + base_ * 0.25 + f * 0.5], [R * 0.17 * earsize, R * 0.02],
                           inner, sides=6, caps=(False, False))
        elif ears == "big" and trunk:
            at = (hx - R * 0.55, sd * R * 0.92, hz + R * 0.12)
            turn = (sd * 68, 0, -sd * 8)
            m.ell(at, (R * 0.16, R * 0.95, R * 1.05), ec, mat=mat, turn=turn, seg=m.q(16, 8), rings=m.q(9, 5))
            m.ell((at[0] + R * 0.13, at[1] + sd * R * 0.1, at[2]), (R * 0.1, R * 0.66, R * 0.76), inner, mat=mat, turn=turn,
                  seg=m.q(14, 7), rings=m.q(7, 4))
        elif ears == "big":
            at = (hx - R * 0.3, sd * R * 1.05 * side, hz + R * 0.1)
            turn = (sd * (28 + (1 - side) * 90), 0, 0)
            m.ell(at, (R * 0.13, R * 0.72 * earsize, R * 0.85 * earsize), ec, mat=mat, turn=turn, seg=m.q(14, 7), rings=m.q(8, 4))
            if inner:
                m.ell(v(*at) + rot(*turn) @ v(R * 0.05 + 0.004, sd * R * 0.04, 0), (R * 0.17, R * 0.46 * earsize, R * 0.58 * earsize), inner,
                      mat=mat, turn=turn, seg=m.q(12, 6), rings=m.q(6, 3))
        elif ears == "flop":
            at = (hx - R * 0.2, sd * R * 1.15 * side, hz + R * 0.3)
            m.ell(at, (R * 0.22, R * 0.5 * earsize * side, R * 0.17), ec, turn=(sd * (14 + (1 - side) * 90), 0, sd * 24))
    # ---- horns
    hc = "#f6e7c4"
    for sd in (1, -1):
        top = v(hx - R * 0.05, sd * R * 0.4, hz + R * 0.82)
        if horns == "horns":
            m.tube([top, top + v(-0.06, sd * 0.36, 0.34) * R, top + v(0.06, sd * 0.4, 0.74) * R],
                   [R * 0.19, R * 0.14, R * 0.02], hc, "plastic", sides=m.q(6, 4))
        elif horns == "curl":
            m.tube([top, top + v(-0.35, sd * 0.3, 0.3) * R, top + v(-0.8, sd * 0.45, 0.05) * R],
                   [R * 0.17, R * 0.12, R * 0.02], "#d8c39a", "plastic", sides=m.q(6, 4))
        elif horns == "long":
            m.tube([top, top + v(-0.3, sd * 0.2, 0.8) * R, top + v(-0.75, sd * 0.3, 1.45) * R],
                   [R * 0.13, R * 0.09, R * 0.01], "#4a3a30", "plastic", sides=m.q(6, 4))
        elif horns == "ossicone":
            tip = top + v(-0.1, sd * 0.1, 0.62) * R
            m.tube([top, tip], [R * 0.11, R * 0.1], color, sides=m.q(6, 4), caps=(False, False))
            m.ell(tip, R * 0.17, "#7a4a22", seg=m.q(8, 5), rings=m.q(5, 3))
        elif horns == "antlers":
            a = top + v(-0.15, sd * 0.3, 0.55) * R
            b = a + v(-0.1, sd * 0.35, 0.5) * R
            m.tube([top, a, b], [R * 0.11, R * 0.09, R * 0.02], "#e9d5ac", sides=m.q(5, 3))
            m.tube([a, a + v(0.35, sd * 0.02, 0.38) * R], [R * 0.08, R * 0.02], "#e9d5ac", sides=m.q(5, 3))
        elif horns == "palm":
            at = top + v(-0.15, sd * 0.85 * side, 0.25) * R
            m.tube([top, at], [R * 0.11, R * 0.09], "#e9d5ac", sides=m.q(5, 3))
            m.ell(at + v(0, sd * 0.2 * side, 0.08) * R, (R * 0.82, R * 0.7 * side, R * 0.11), "#e9d5ac", "matte", turn=(sd * -20, 0, sd * 25))
            for t in (-0.3, 0.1, 0.45) if m.lod == 0 else (0.1,):
                m.tube([at + v(t, sd * 0.5 * side, 0.15) * R, at + v(t * 1.2, sd * 0.72 * side, 0.5) * R], [R * 0.09, R * 0.02], "#e9d5ac", sides=m.q(5, 3))
        elif horns in ("tusks", "bigtusks"):
            big = horns == "bigtusks"
            a = v(hx + R * (0.75 if big else mx / R - hx / R), sd * R * (0.5 if big else mr * 0.9), hz - R * (0.45 if big else 0.4))
            m.tube([a, a + v(0.55, sd * 0.1, -0.35) * R, a + v(1.0 if big else 0.55, sd * 0.14, -0.15 if big else 0.25) * R],
                   [R * 0.13, R * 0.09, R * 0.015], "#fff6e0", "plastic", sides=m.q(6, 4))
    if horns == "rhino":
        a = v(mx + R * mr * 0.5, 0, mz + R * mr * 0.55)
        m.tube([a, a + v(0.14, 0, 0.45) * R, a + v(0.05, 0, 0.85) * R], [R * 0.27, R * 0.15, R * 0.02], "#f2e6cc", "plastic")
        m.tube([a + v(-0.55, 0, 0.12) * R, a + v(-0.55, 0, 0.5) * R], [R * 0.16, R * 0.02], "#f2e6cc", "plastic", sides=m.q(6, 4))
    # ---- mane / crest / spikes
    if mane:
        ms = Sculpt()
        n = 11
        yr = max(0.7, min(1.08, D * 0.52 / R - 0.42))
        for i in range(n):
            t = i / n * 2 * math.pi
            q = 1.1 if i % 2 else 0.9
            ms.ball((hx - R * (0.25 if i % 2 else 0.4), math.cos(t) * R * yr * q, hz + math.sin(t) * R * 1.06 * q), (R * 0.44, R * 0.48, R * 0.48), k=0.04)
        ms.ball((hx - R * 0.5, 0, hz), (R * 0.55, R * min(1.0, yr), R * 1.0), k=0.1)
        ms.ball((hx + R * 0.62, 0, hz - R * 0.1), (R * 0.82, R * 0.9, R * 0.9), k=0.04, cut=True)
        dk = [(bands(lambda p: np.arctan2(p[:, 2] - hz, p[:, 1]), 2 * math.pi / 5.5, 0.45), shade(mane, -0.18))]
        m.blob(ms, mane, body_tris(m, int(tris * 0.55)), dk, core=False, detail=R * 0.12)
    if crest:
        pts = [(hx + R * 0.3, 0, hz + R * 0.88), (hx - R * 0.55, 0, hz + R * 0.82)]
        if neck > 0:
            back = v(x1 - brx * 0.55, 0, bcz + brz * 0.98)
            pts.append((v(*pts[1]) + back) / 2 + v(-R * neckr * 0.75, 0, R * neckr * 0.25))
            pts.append(back)
        else:
            pts.append((hx - R * 1.1, 0, bcz + brz))
        m.tube(pts, [R * 0.1, R * 0.19, R * 0.18, R * 0.1][-len(pts):], crest, sides=m.q(6, 4))
    if spikes:
        rng = np.random.default_rng(11)
        pts = []
        for i in range(400):
            d = norm(rng.normal(size=3))
            if d[2] < -0.05 or d[0] > 0.45:
                continue
            if all(np.linalg.norm(d - e) > (0.34 if m.lod == 0 else 0.66) for e in pts):
                pts.append(d)
        for i, d in enumerate(pts):
            p = v(bx, 0, bcz) + d * v(brx, bry, brz) * 0.92
            out = norm(d + v(-0.55, 0, 0.1))
            m.tube([p, p + out * min(brz, bry) * 0.55], [min(brz, bry) * 0.17, 0.005], spikes[i % 2], "matte",
                   sides=m.q(4, 3), caps=(False, False))
    # ---- legs (their own parts, so they can swing)
    lr = legr * D
    lc = legc or color
    top = bcz - brz * 0.12
    for sx in (x1 - brx * 0.42, x0 + brx * 0.38):
        for sd in (1, -1):
            y = sd * min(bry * 0.56, D * 0.5 - lr)
            foot = (sx + lr * 0.12, y, lr * 0.5)
            stripes = legmarks(top) if legmarks else None
            if m.lod == 0:
                zs = [top, top * 0.6 + lr * 0.3, lr * 1.0, 0.02]
                rs = [lr * 0.8, lr * 1.02, lr * 0.94, lr * 1.0]
                xs = [sx, sx, sx + lr * 0.06, sx + lr * 0.12]
                if stripes:
                    zs = [top, top * 0.78, top * 0.62, top * 0.46, lr * 1.25, lr * 0.55, 0.02]
                    rs = [lr * 0.8, lr * 1.08, lr * 0.98, lr * 0.92, lr * 0.9, lr * 1.06, lr * 0.86]
                    xs = [sx] * 5 + [sx + lr * 0.1, sx + lr * 0.12]
                m.tube([(x, y, z) for x, z in zip(xs, zs)], rs, lc, mat=mat, sides=5,
                       stripe=(stripes, {1, 3}) if stripes else None)
                if hoof:
                    m.tube([(foot[0], y, lr * 0.7), (foot[0], y, 0.0)], [lr * 1.18, lr * 1.22], hoof, "plastic", sides=5, caps=(False, True))
                elif paw:
                    m.ell((foot[0] + lr * 0.3, y, lr * 0.45), (lr * 1.3, lr * 1.3, lr * 0.55), paw, mat, seg=8, rings=4)
            else:
                zs = [top, lr * 1.0, 0.0]
                p = m.tube([(sx, y, top), (sx, y, lr), (sx + lr * 0.1, y, 0.0)], [lr * 0.85, lr * 0.95, lr * 0.95], lc, mat=mat,
                           sides=4)
                if hoof or paw:
                    low = p.v[p.f].mean(1)[:, 2] < lr
                    p.rgb[low] = [int((hoof or paw)[i:i + 2], 16) for i in (1, 3, 5)]
    # ---- tail
    tc = tailc or color
    tz = bcz + brz * 0.35
    tx = x0 + brx * 0.08
    end = -W / 2
    if tail == "stub":
        m.ell((tx - brz * 0.12, 0, tz), (brz * 0.24, brz * 0.24, brz * 0.24), tc, mat, seg=m.q(8, 5), rings=m.q(6, 3))
    elif tail == "bushy":
        r = min(brz * 0.55, bry * 0.95)
        pts = [(tx + 0.02, 0, bcz), ((tx + end) / 2, 0, bcz + brz * 0.15), (end + r * 0.75, 0, bcz + brz * 0.55),
               (end + r * 0.45, 0, bcz + brz * 1.05)]
        rs = [r * 0.45, r * 0.95, r * 0.9, r * 0.25]
        m.tube(pts, rs, tc, sides=m.q(10, 5), stripe=(tailtip, {2, 3}) if tailtip else None)
    elif tail in ("long", "tuft"):
        r = lr * (0.5 if tail == "long" else 0.32)
        if tail == "long":
            pts = [(tx, 0, tz - brz * 0.1), ((tx + end) / 2, 0, bcz - brz * 0.1), (end + r, 0, bcz + brz * 0.25), (end + r * 1.4, 0, bcz + brz * 0.95)]
            rs = [r, r * 0.9, r * 0.85, r * 0.75]
        else:
            pts = [(tx, 0, tz), (end + W * 0.04, 0, tz - brz * 0.1), (end + W * 0.015, 0, max(r * 3, bcz - brz * 0.7))]
            rs = [r, r * 0.8, r * 0.7]
        m.tube(pts, rs, tc, mat=mat, sides=m.q(7, 4), stripe=(tailtip, {1, 3, 5} if tail == "long" else {9}) if tailtip and tail == "long" else None)
        if tail == "tuft":
            m.ell(v(*pts[-1]), (r * 2.0, r * 2.0, r * 2.6), tailtip or shade(tc, -0.3), seg=m.q(8, 5), rings=m.q(6, 3))
    elif tail == "curl":
        r = brz * 0.3
        pts = [(tx + 0.05, 0, bcz - brz * 0.3), (end + r, 0, bcz), (end + r * 1.0, 0, bcz + brz * 1.1), (tx - brx * 0.05, 0, H * 0.8), (end + r * 1.4, 0, H - r)]
        m.tube(pts, [r * 0.5, r * 0.95, r * 1.15, r * 1.05, r * 0.6], tc, sides=m.q(9, 5))
    elif tail == "pig":
        r = lr * 0.22
        pts = [(tx + 0.02, 0, tz)]
        for i in range(1, 8):
            a = i / 7 * 2.6 * math.pi
            pts.append((tx - 0.03 - i / 7 * (tx - end - r), math.sin(a) * r * 2.2, tz + (1 - math.cos(a)) * r * 1.6))
        m.tube(pts if m.lod == 0 else pts[::2], [r] * len(pts if m.lod == 0 else pts[::2]), tc, sides=m.q(5, 3))
    elif tail == "flat":
        m.ell(((tx + end) / 2, 0, max(brz * 0.18, bz0 * 0.6)), ((tx - end) / 2 + brx * 0.1, bry * 0.75, brz * 0.13), tc, "matte", seg=m.q(12, 6), rings=m.q(6, 3))
    collar(m, c, hx - R * (1.0 if neck == 0 else 0.55), hz - R * (0.3 if neck == 0 else 0.95),
           R * (0.98 if neck == 0 else neckr * 1.12), tilt=25 if neck == 0 else 40)


def stripes_on(c, color, n=6):
    """Wavy stripes across the back, rings round the face's sides."""

    def fn(geo):
        bx, brx, bry, bcz, brz, hx, hz, R, x1 = geo
        period = brx * 2 / n
        body = both(bands(lambda p: p[:, 0] - bx + 0.35 * period * np.sin(p[:, 2] * 7 / max(brz, 0.2)), period, 0.42),
                    above("z", bcz - brz * 0.35), below("x", hx - R * 0.75), above("x", bx - brx * 0.95))
        brow = both(bands(lambda p: p[:, 1], R * 0.42, 0.38), lambda p: R * 0.62 - np.abs(p[:, 1]), above("z", hz + R * 0.48),
                    above("x", hx - R * 0.2), below("x", hx + R * 0.72))
        cheek = both(bands(lambda p: p[:, 2] - hz + np.abs(p[:, 1]) * 0.5, R * 0.42, 0.4), lambda p: np.abs(p[:, 1]) - R * 0.68,
                     above("x", hx - R * 0.45), below("x", hx + R * 0.55), below("z", hz + R * 0.55), above("z", hz - R * 0.6))
        return [(body, color), (brow, color)]

    return fn


def dots(color, count, size, seed=5, on_head=False):
    """Round spots spread over the back and sides."""

    def fn(geo):
        bx, brx, bry, bcz, brz, hx, hz, R, x1 = geo
        rng = np.random.default_rng(seed)
        picks = []
        for _ in range(600):
            d = norm(rng.normal(size=3))
            if d[2] < -0.35:
                continue
            if all(np.linalg.norm(d - e) > 2.2 / math.sqrt(count) for e in picks):
                picks.append(d)
            if len(picks) >= count:
                break
        r = size * min(brz, bry)
        out = [spot((bx + d[0] * brx, d[1] * bry, bcz + d[2] * brz), r * (0.8 + 0.4 * ((i * 37) % 10) / 10)) for i, d in enumerate(picks)]
        if on_head:
            out += [spot((hx - R * 0.5, sd * R * 0.6, hz + R * 0.6), r * 0.7) for sd in (1, -1)]
        return [(either(*out), color)]

    return fn


def net(color, cell, seed=5):
    """Giraffe patches: cells with a pale net between them."""

    def fn(geo):
        bx, brx, bry, bcz, brz, hx, hz, R, x1 = geo
        rng = np.random.default_rng(seed)
        seeds = [v(0, 0, -9)]
        for q in rng.uniform((bx - brx, -bry * 1.2, bcz - brz), (hx, bry * 1.2, hz + R), (4000, 3)):
            if min(np.linalg.norm(q - s) for s in seeds) > cell:
                seeds.append(q)
        seeds = np.array(seeds[1:])

        def mask(p):
            d = np.partition(np.linalg.norm(p[:, None] - seeds[None], axis=2), 1, axis=1)
            gap = d[:, 1] - d[:, 0] - cell * 0.22
            return np.minimum.reduce([gap, (hx + R * 0.1) - p[:, 0], p[:, 2] - (bcz - brz * 0.45)])

        return [(mask, color)]

    return fn


def cowpatch(color):
    def fn(geo):
        bx, brx, bry, bcz, brz, hx, hz, R, x1 = geo
        marks = [spot((bx - brx * 0.45, bry * 0.55, bcz + brz * 0.75), (brx * 0.42, bry * 0.7, brz * 0.7)),
                 spot((bx + brx * 0.25, -bry * 0.7, bcz + brz * 0.55), (brx * 0.38, bry * 0.65, brz * 0.75)),
                 spot((bx - brx * 0.6, -bry * 0.55, bcz + brz * 0.2), (brx * 0.3, bry * 0.6, brz * 0.5)),
                 spot((bx + brx * 0.45, bry * 0.75, bcz), (brx * 0.25, bry * 0.5, brz * 0.45)),
                 spot((hx + R * 0.45, -R * 0.65, hz + R * 0.35), R * 0.55)]
        return [(either(*marks), color)]

    return fn


def mask_face(color, wide=0.3, high=0.26):
    """Dark patches round the eyes."""

    def fn(geo):
        bx, brx, bry, bcz, brz, hx, hz, R, x1 = geo
        return [(spot((hx + R * 0.82, R * 0.44, hz + R * 0.1), (R * 0.34, R * wide, R * high), turn=(0, 0, 30), mirror=True), color)]

    return fn


def combine(*fns):
    return lambda geo: [mk for f in fns for mk in f(geo)]


def saddle(color, x=0.0, size=0.6, up=0.9):
    def fn(geo):
        bx, brx, bry, bcz, brz, hx, hz, R, x1 = geo
        return [(spot((bx + x * brx, 0, bcz + brz * up), (brx * size, bry * 1.3, brz * 0.8)), color)]

    return fn


def _quad(name, budget, **kw):
    color = kw.pop("color")
    FAMILIES[name] = (lambda m, c: quad(m, c, color(c) if callable(color) else color, **kw), budget)


ANIMAL_B, CRITTER_B = (1050, 300), (800, 240)

_quad("fox", CRITTER_B, color="#ee6f1f", head=0.3, leg=0.3, legr=0.17, legc="#3a241c", belly=CREAM, muzzle=(0.55, 0.42),
      muzzlec=CREAM, ears="point", earsize=1.05, tail="bushy", tailtip=CREAM, tailroom=0.3, eye=0.18,
      headmarks=lambda g: [(spot((g[5] + g[7] * 0.55, g[7] * 0.65, g[6] - g[7] * 0.4), g[7] * 0.55, mirror=True), CREAM)])
_quad("raccoon", CRITTER_B, color="#8d8f98", head=0.33, leg=0.24, legc="#3b3a42", belly="#c9cad0", muzzle=(0.3, 0.45),
      muzzlec="#eceaf0", ears="round", earc="#55545c", tail="bushy", tailtip="#2e2d34", tailroom=0.28,
      headmarks=combine(mask_face("#2e2d34", 0.42, 0.3),
                        lambda g: [(both(spot((g[5] + g[7] * 0.6, 0, g[6] + g[7] * 0.55), (g[7] * 0.45, g[7] * 0.7, g[7] * 0.12))), "#eceaf0")]))
_quad("wolf", ANIMAL_B, color="#8b929c", head=0.27, leg=0.4, legr=0.17, belly="#dfe1e6", muzzle=(0.6, 0.44), muzzlec="#e8e9ee",
      ears="point", tail="bushy", tailtip="#e8e9ee", tailroom=0.25, marks=saddle("#666d78", -0.1, 0.75))
FAMILIES["deer"] = (lambda m, c: quad(m, c, "#c07c46", head=0.19, leg=0.46, legr=0.13, neck=0.1, hoof="#4a3a34", belly="#f4e2c4",
                                      muzzle=(0.55, 0.5), muzzlec="#f4e2c4", ears="point", earsize=1.1,
                                      horns="antlers" if c.v == 1 else None, tail="stub", tailc=CREAM,
                                      marks=dots("#f6e8cf", 12, 0.17, seed=2), tailroom=0.1), ANIMAL_B)
_quad("goat", ANIMAL_B, color="#ece6da", head=0.26, leg=0.34, legr=0.14, hoof="#4a3a34", muzzle=(0.4, 0.5), muzzlec="#d8cbb8",
      nose="#7a4a4a", ears="flop", horns="curl", tail="stub", marks=saddle("#a9896a", -0.3, 0.55), tailroom=0.1, crest="#c7bcaa")


def _sheep(m, c, color, face, **kw):
    quad(m, c, color, facec=face, head=0.3, leg=0.3, legr=0.13, legc=face, hoof="#2c2526", muzzle=(0.2, 0.55), nose=PINK,
         ears="flop", earc=face, horns=None, tail="stub", wool=True, bodyh=0.56, bodyw=0.5, tailroom=0.1, **kw)
    W, D, H = c.w, c.d, c.h
    R = min(0.3 * H, D * 0.52)
    hx = W / 2 - R * 0.95
    top = min(H - R * 0.95, H * 0.92 - R * 0.6)
    # the woolly forelock
    for y, z, q in ((0, 0.86, 0.4), (0.34, 0.74, 0.3), (-0.34, 0.74, 0.3)):
        m.ell((hx - R * 0.1, y * R, top + z * R), R * q, color, seg=m.q(9, 5), rings=m.q(6, 3))


FAMILIES["sheep"] = (lambda m, c: _sheep(m, c, PAINT, "#4a4148", tris=950), (1300, 330))
FAMILIES["lamb"] = (lambda m, c: _sheep(m, c, "#fffaf0", "#4a4148", tris=850), (1200, 320))

_quad("pig", ANIMAL_B, color="#f7a8b4", head=0.36, leg=0.24, legr=0.15, hoof="#8a5a60", muzzle=(0.2, 0.5), nose="pig",
      ears="point", earsize=0.8, earc="#ee8f9e", inner="#fbc4cc", tail="pig", bodyh=0.58, tailroom=0.1)
_quad("boar", ANIMAL_B, color="#6b533f", head=0.34, leg=0.26, legr=0.14, hoof="#2c2420", muzzle=(0.45, 0.5), muzzlec="#8a6e58",
      nose="pig", ears="point", horns="tusks", tail="tuft", crest="#3a2a20", bodyh=0.54, tailroom=0.1)
_quad("warthog", ANIMAL_B, color="#9a8270", head=0.36, leg=0.28, legr=0.13, hoof="#3a2e28", muzzle=(0.45, 0.6), muzzlec="#ab9482",
      nose="pig", ears="point", earsize=0.8, horns="tusks", tail="tuft", tailtip="#4a3328", crest="#5a3a28", bodyh=0.5, tailroom=0.12)
FAMILIES["cow"] = (lambda m, c: quad(m, c, "#fffdf8", head=0.28, leg=0.32, legr=0.15, hoof="#4a3a34", muzzle=(0.3, 0.62),
                                     muzzlec="#f5a9ae", nose=None, ears="flop", earc="#2c2526", horns="horns", tail="tuft",
                                     tailtip="#2c2526", bodyh=0.46, tailroom=0.09,
                                     marks=cowpatch(["#2c2526", "#8a4f2c", "#2c2526"][c.v]), tris=700), (1100, 320))
_quad("horse", ANIMAL_B, color=PAINT, head=0.19, leg=0.45, legr=0.13, neck=0.18, neckr=0.62, hoof="#3a2c24", muzzle=(0.75, 0.55),
      muzzlec="#d9b89a", nose=None, ears="point", inner="#c89a80", tail="bushy", tailc="#3a2c24", crest="#3a2c24", tailroom=0.14,
      headmarks=lambda g: [(both(spot((g[5] + g[7] * 0.8, 0, g[6] + g[7] * 0.3), (g[7] * 0.6, g[7] * 0.18, g[7] * 0.75))), "#fbf4e6")])
_quad("zebra", ANIMAL_B, color="#fffdf8", head=0.22, leg=0.4, legr=0.14, neck=0.1, neckr=0.66, hoof="#2a262c", muzzle=(0.6, 0.55),
      muzzlec="#3a343c", nose=None, ears="point", inner="#8a7a80", tail="tuft", tailtip="#26232b", crest="#26232b",
      marks=stripes_on(None, "#26232b", 7), legmarks=lambda t: "#26232b", tailroom=0.1, tris=800)
_quad("camel", ANIMAL_B, color="#e3ae66", head=0.17, leg=0.44, legr=0.13, neck=0.17, neckr=0.55, hoof="#a9763e", muzzle=(0.6, 0.62),
      muzzlec="#f4d8a8", nose="#6d4322", ears="round", earsize=0.8, tail="tuft", tailtip="#8a5a28", hump=2, bodyh=0.3, tailroom=0.08,
      crest="#a8702f")
_quad("lion", ANIMAL_B, color="#f2ba58", head=0.3, leg=0.3, legr=0.18, belly="#fbe2b0", muzzle=(0.28, 0.52), muzzlec="#fdf0d2",
      nose="#7a3b2c", ears="round", tail="tuft", tailtip="#a85a20", mane="#b85c1e", tailroom=0.18)
_lion = FAMILIES["lion"]


def _lioness(m, c):
    if c.v == 0:
        _lion[0](m, c)
    else:
        quad(m, c, "#eab466", head=0.3, leg=0.32, legr=0.18, belly="#fbe2b0", muzzle=(0.3, 0.52), muzzlec="#fdf0d2", nose="#7a3b2c",
             ears="round", tail="tuft", tailtip="#a85a20", tailroom=0.18)


FAMILIES["lion"] = (_lioness, ANIMAL_B)
_quad("tiger", ANIMAL_B, color="#f4861c", head=0.33, leg=0.3, legr=0.19, belly=CREAM, muzzle=(0.28, 0.5), muzzlec=CREAM,
      nose="#d9766d", ears="round", earc="#2b1a12", inner=CREAM, tail="long", tailtip="#2b1a12", tailroom=0.22,
      marks=stripes_on(None, "#2b1a12", 6), legmarks=lambda t: "#2b1a12", tris=800,
      headmarks=lambda g: [(spot((g[5] + g[7] * 0.55, g[7] * 0.62, g[6] - g[7] * 0.38), g[7] * 0.45, mirror=True), CREAM)])
_quad("leopard", ANIMAL_B, color="#edbc52", head=0.3, leg=0.3, legr=0.17, belly=CREAM, muzzle=(0.28, 0.48), muzzlec=CREAM,
      nose="#d9766d", ears="round", tail="long", tailtip="#4a2e18", tailroom=0.25,
      marks=dots("#4a2e18", 20, 0.24, seed=9, on_head=True), tris=750)
_quad("bear", ANIMAL_B, color="#8a5430", head=0.33, leg=0.28, legr=0.2, muzzle=(0.34, 0.52), muzzlec="#dcae7c", ears="round",
      inner="#dcae7c", tail="stub", bodyh=0.52, bodyw=0.48, tailroom=0.07)
_quad("panda", ANIMAL_B, color="#fbf8f2", head=0.36, leg=0.28, legr=0.2, legc="#231f22", muzzle=(0.22, 0.5), ears="round",
      earc="#231f22", inner=None, earsize=1.15, tail="stub", bodyh=0.52, bodyw=0.48, tailroom=0.07, eye=0.15,
      headmarks=mask_face("#231f22", 0.34, 0.3),
      marks=lambda g: [(both(lambda p: g[1] * 0.26 - np.abs(p[:, 0] - (g[0] + g[1] * 0.3)), below("x", g[5] - g[7] * 0.5)), "#231f22")])
_quad("rhino", ANIMAL_B, color="#9aa0ab", mat="matte", head=0.33, leg=0.28, legr=0.19, hoof="#d8cfc4", muzzle=(0.55, 0.62),
      muzzlec="#8b919d", nose=None, ears="point", earsize=0.8, horns="rhino", tail="tuft", bodyh=0.55, bodyw=0.47, tailroom=0.08)
_quad("hippo", ANIMAL_B, color="#9d87b5", mat="matte", head=0.36, leg=0.22, legr=0.2, belly="#cdb6d0", hoof="#e6d6e6",
      muzzle=(0.4, 0.8), muzzlec="#bda8cc", nose=None, ears="round", earsize=0.7, tail="stub", bodyh=0.6, bodyw=0.5, tailroom=0.05,
      horns="tusks", headmarks=lambda g: [(spot((g[5] + g[7] * 1.6, g[7] * 0.4, g[6] + g[7] * 0.05), g[7] * 0.16, mirror=True), "#4d3e60")])
_quad("elephant", ANIMAL_B, color="#9ea8bc", mat="matte", head=0.36, leg=0.3, legr=0.21, hoof="#e8ded6", muzzle=(0.3, 0.4),
      nose=None, trunk=True, ears="big", inner="#f0b2ba", horns="bigtusks", tail="tuft", bodyh=0.56, bodyw=0.5, tailroom=0.08,
      eye=0.12)
_quad("giraffe", ANIMAL_B, color="#f6c65c", head=0.11, leg=0.36, legr=0.13, neck=0.4, neckr=0.62, hoof="#6b4326", muzzle=(0.65, 0.6),
      muzzlec="#fbe6b4", nose=None, ears="flop", earsize=1.15, horns="ossicone", tail="tuft", tailtip="#8a4218", crest="#8a4218",
      marks=net("#a85a22", 0.26), bodyh=0.2, tailroom=0.1, eye=0.24, tris=1000)
_quad("moose", ANIMAL_B, color="#6e4f34", head=0.23, leg=0.42, legr=0.13, hoof="#2c2420", muzzle=(0.7, 0.66), muzzlec="#9a7a5a",
      nose=None, ears="point", horns="palm", tail="stub", hump=1, bodyh=0.36, tailroom=0.07)
_quad("bison", ANIMAL_B, color="#6e4a32", head=0.3, leg=0.26, legr=0.14, hoof="#241c18", muzzle=(0.35, 0.55), muzzlec="#4a3426",
      ears="round", earsize=0.7, horns="horns", tail="tuft", hump=1, mane="#4a2f20", bodyh=0.5, tailroom=0.1)
_quad("antelope", ANIMAL_B, color="#d59a5a", head=0.2, leg=0.46, legr=0.12, neck=0.09, hoof="#3a2c24", belly=CREAM, muzzle=(0.55, 0.46),
      muzzlec=CREAM, ears="point", earsize=1.1, horns="long", tail="tuft", tailtip="#2c2420", bodyh=0.28, tailroom=0.1,
      marks=lambda g: [(both(lambda p: g[4] * 0.14 - np.abs(p[:, 2] - (g[3] - g[4] * 0.05)), below("x", g[8] - g[1] * 0.5),
                             lambda p: np.abs(p[:, 1]) - g[2] * 0.5), "#5a3420")])
_quad("alpaca", ANIMAL_B, color=PAINT, head=0.2, leg=0.34, legr=0.14, neck=0.22, neckr=0.82, legc="#d9c3a4", hoof="#4a3a34",
      muzzle=(0.35, 0.55), muzzlec="#ecd9bd", ears="point", inner="#c89a80", tail="stub", bodyh=0.34, tailroom=0.08,
      headmarks=lambda g: [])
_alp = FAMILIES["alpaca"]


def _alpaca(m, c):
    _alp[0](m, c)
    R = min(0.2 * c.h, c.d * 0.52)
    hz = c.h - R - 0.45 * R * 0.7
    hx = c.w / 2 - R * max(0.95, 0.62 + 0.35 + 0.55 * 0.4)
    m.ell((hx - R * 0.15, 0, hz + R * 0.8), (R * 0.6, R * 0.6, R * 0.45), PAINT, seg=m.q(10, 5), rings=m.q(6, 3))


FAMILIES["alpaca"] = (_alpaca, ANIMAL_B)
_quad("otter", CRITTER_B, color="#8a5f3c", head=0.42, leg=0.2, legr=0.17, belly="#e2c9a4", muzzle=(0.2, 0.55), muzzlec="#e2c9a4",
      ears="round", earsize=0.65, tail="long", tailroom=0.32, bodyh=0.45)
_quad("beaver", CRITTER_B, color="#83542c", head=0.4, leg=0.18, legr=0.17, belly="#c49a6c", muzzle=(0.2, 0.55), muzzlec="#c49a6c",
      ears="round", earsize=0.65, tail="flat", tailc="#4a352a", tailroom=0.32, bodyh=0.55, paw="#3a2a1e")


def _beaver(m, c, base=FAMILIES["beaver"]):
    base[0](m, c)
    R = min(0.4 * c.h, c.d * 0.52)
    hx = c.w / 2 - R * max(0.95, 0.62 + 0.2 + 0.55 * 0.4)
    hz = min(c.h - R * 0.95 - 0.4 * R * 0.65 * 0.75, c.h * 0.92 - R * 0.6)
    m.ell((hx + R * 1.22, 0, hz - R * 0.72), (R * 0.07, R * 0.17, R * 0.2), "#fff6e0", "plastic", seg=m.q(8, 5), rings=3)


FAMILIES["beaver"] = (_beaver, CRITTER_B)
_quad("mouse", (640, 200), color=lambda c: "#f7f4f4" if c.lab else PAINT, head=0.4, leg=0.16, legr=0.14, belly=None, muzzle=(0.5, 0.38),
      muzzlec="#f4ece8", nose="#f07f92", ears="big", earsize=0.85, inner=PINK, tail="long", tailc="#f2a3ad", tailroom=0.36,
      bodyh=0.6, paw="#f2a3ad", tris=420, eye=0.19)
_quad("hedgehog", (900, 300), color="#e9c9a0", head=0.34, leg=0.14, legr=0.14, muzzle=(0.55, 0.4), ears="round", earsize=0.8,
      tail="none", spikes=("#5a3c28", "#a07c58"), bodyh=0.68, bodyw=0.48, tailroom=0.1, paw="#c79e74", tris=320, eye=0.18,
      marks=lambda g: [(both(above("z", g[3] - g[4] * 0.3), below("x", g[5] - g[7] * 0.25)), "#7a573a")])

# ------------------------------------------------------------------------------------------ sitting and standing small ones


def sitter(m, c, color, *, belly, head=0.3, ears="round", tail=None, hands=None, feet=None, muzzlec=None, nose=BLACK, tris=520,
           upright=1.0, facec=None):
    """Sitting upright: round belly, hind feet forward, hands in front; the head on top."""
    W, D, H = c.w, c.d, c.h
    R = min(head * H * 1.06, D * 0.6, W * 0.3)
    earh = {"long": 1.3, "point": 0.6, "round": 0.25, "roo": 0.95, "side": 0.0}[ears] * R
    hz = H - R - earh
    back = -W / 2 + W * (0.3 if tail in ("s", "curl", "roo") else 0.1)
    hx = W / 2 - R * 1.25
    br = min(hz * 0.55, D * 0.46)
    bx = max(back + br, hx - R * 0.95)
    s = Sculpt()
    long_ = max(1.05, min(1.6, (hx - back) / br * 1.25))
    s.ball((bx, 0, br * 1.08), (br * long_, br, br * 1.0))
    s.limb((bx, 0, br * 1.2), (hx - R * 0.15, 0, hz - R * 0.5), br * 0.7, R * 0.45, k=0.08)
    s.ball((hx, 0, hz), (R, min(R * 1.08, D * 0.56), R * 0.94), k=0.06)
    s.ball((hx + R * 0.72, 0, hz - R * 0.28), (R * 0.45, R * 0.56, R * 0.38), k=0.07)
    paints = [(spot((bx + br * 0.85, 0, br * 1.1), (br * 0.65, br * 0.72, br * 1.15)), belly)]
    if muzzlec:
        paints.append((spot((hx + R * 0.95, 0, hz - R * 0.35), (R * 0.52, R * 0.66, R * 0.44)), muzzlec))
    if facec:
        face = either(spot((hx + R * 0.82, R * 0.3, hz + R * 0.1), R * 0.5, mirror=True),
                      spot((hx + R * 0.9, 0, hz - R * 0.38), (R * 0.62, R * 0.8, R * 0.52)))
        paints.append((face, facec))
    paints += lab_patch(c, (bx - br * 0.7, 0, br * 1.7), br * 0.45)
    m.blob(s, color, body_tris(m, tris), paints, detail=R * 0.12)
    m.eye((hx + R * 0.82, R * 0.4, hz + R * 0.1), R * 0.17, look=(1, 0.3, 0.2))
    m.ell((hx + R * 1.17, 0, hz - R * 0.18), (R * 0.1, R * 0.15, R * 0.1), nose, "plastic", seg=m.q(8, 5), rings=m.q(5, 3))
    fc, hc = feet or shade(color, -0.12), hands or shade(color, -0.12)
    for sd in (1, -1):
        fy = sd * min(br * 0.75, D * 0.5 - br * 0.25)
        # thigh, long foot forward, short arm
        m.ell((bx + br * 0.05, sd * br * 0.72, br * 0.72), (br * 0.72, br * 0.36, br * 0.62), shade(color, -0.09), seg=m.q(10, 6), rings=m.q(7, 4))
        m.tube([(bx + br * 0.1, fy, br * 0.2), (min(W / 2 - br * 0.2, bx + br * 1.25), fy, br * 0.17)], [br * 0.2, br * 0.19], fc,
               sides=m.q(7, 4))
        sh = v(bx + br * 0.55, sd * br * 0.8, br * 1.6)
        hand = v(min(W / 2 - br * 0.15, bx + br * 1.15), sd * br * 0.34, br * 1.1)
        m.tube([sh, (sh + hand) / 2 + v(br * 0.12, sd * br * 0.12, 0), hand], [br * 0.2, br * 0.17, br * 0.16], hc, sides=m.q(7, 4))
        if ears == "round":
            at = (hx - R * 0.15, sd * R * 0.74, hz + R * 0.7)
            m.ell(at, (R * 0.16, R * 0.34, R * 0.34), color, turn=(sd * 20, 0, -sd * 25))
            if m.lod == 0:
                m.ell((at[0] + R * 0.12, at[1], at[2]), (R * 0.08, R * 0.2, R * 0.2), PINK, turn=(sd * 20, 0, -sd * 25), seg=8, rings=4)
        elif ears == "side":
            at = (hx - R * 0.05, sd * min(R * 1.06, D * 0.5 - R * 0.12), hz)
            m.ell(at, (R * 0.14, R * 0.34, R * 0.36), facec or color, turn=(sd * 25, 0, 0))
        else:
            L = {"long": 1.6, "point": 0.8, "roo": 1.15}[ears] * R
            a = v(hx - R * 0.2, sd * R * 0.42, hz + R * 0.66)
            tip = a + norm(v(-0.25, sd * 0.28, 1)) * L
            mid = (a + tip) / 2
            m.tube([a, mid, tip], [R * 0.2, R * (0.27 if ears != "point" else 0.22), R * 0.06], color, sides=m.q(7, 4))
            if m.lod == 0:
                f = v(R * 0.18, 0, 0)
                m.tube([a * 0.7 + mid * 0.3 + f, mid + f, tip * 0.7 + mid * 0.3 + f * 0.6], [R * 0.08, R * 0.14, R * 0.03],
                       PINK, sides=6)
    end = -W / 2
    if tail == "puff":
        m.ell((bx - br * 1.05, 0, br * 0.8), br * 0.36, "#fffaf2", seg=m.q(10, 6), rings=m.q(7, 4))
    elif tail == "s":
        r = min(br * 0.62, D * 0.46)
        m.tube([(bx - br * 0.8, 0, br * 0.5), (end + r, 0, br * 1.0), (end + r * 1.05, 0, br * 2.1), (end + r * 1.7, 0, H * 0.82),
                (end + r * 0.95, 0, H - r * 0.55)], [r * 0.4, r * 0.85, r * 1.0, r * 0.92, r * 0.45], shade(color, 0.06),
               sides=m.q(10, 5), stripe=("#ffc98a", {3, 4}))
    elif tail == "curl":
        r = br * 0.17
        pts = [(bx - br * 0.8, 0, br * 0.6), (end + r * 3, 0, br * 0.45), (end + r, 0, br * 1.3), (end + r * 1.6, 0, br * 2.1),
               (end + r * 4, 0, br * 2.0), (end + r * 3.6, 0, br * 1.55)]
        m.tube(pts, [r, r, r * 0.95, r * 0.9, r * 0.85, r * 0.7], color, sides=m.q(7, 4))
    elif tail == "roo":
        m.tube([(bx - br * 0.6, 0, br * 0.7), ((bx + end) / 2 - br * 0.3, 0, br * 0.28), (end + br * 0.2, 0, br * 0.2)],
               [br * 0.45, br * 0.26, br * 0.09], color, sides=m.q(9, 5))
    collar(m, c, hx - R * 0.35, hz - R * 0.72, R * 0.82, tilt=20)


FAMILIES["rabbit"] = (lambda m, c: sitter(m, c, "#d3b28c", belly="#fff7ea", head=0.27, ears="long", tail="puff",
                                          nose="#ef8895", muzzlec="#fffaf2", feet="#fff1dc", hands="#e4caa8"), (850, 260))
FAMILIES["squirrel"] = (lambda m, c: sitter(m, c, "#e0672a", belly="#fbe8cf", head=0.33, ears="point", tail="s",
                                            muzzlec="#fbe8cf", tris=420), (850, 260))
FAMILIES["monkey"] = (lambda m, c: sitter(m, c, PAINT, belly="#f0c79a", head=0.3, ears="side", tail="curl", facec="#f0c79a",
                                          hands="#f0c79a", feet="#f0c79a", nose="#6b3b22"), (900, 280))
FAMILIES["kangaroo"] = (lambda m, c: sitter(m, c, "#dba06a", belly="#f6dfbe", head=0.19, ears="roo", tail="roo",
                                            muzzlec="#f6dfbe", feet="#b9804c", tris=600), ANIMAL_B)
FAMILIES["meerkat"] = (lambda m, c: sitter(m, c, "#d9b27e", belly="#f3e0bc", head=0.19, ears="side", tail="curl",
                                           muzzlec="#f3e0bc", nose="#3a2418", tris=420), (650, 220))


@family("seal", budget=(850, 260))
def seal(m, c):
    W, D, H = c.w, c.d, c.h
    R = min(H * 0.36, D * 0.4)
    hx, hz = W / 2 - R * 1.25, H - R
    s = Sculpt()
    s.tube([(-W / 2 + W * 0.14, 0, D * 0.07), (-W * 0.22, 0, H * 0.2), (W * 0.02, 0, H * 0.33), (hx - R * 0.5, 0, H * 0.45), (hx, 0, hz - R * 0.2)],
           [D * 0.1, D * 0.24, D * 0.43, D * 0.4, R * 0.85], k=0.12)
    s.ball((hx, 0, hz), (R, R, R * 0.96), k=0.1)
    s.ball((hx + R * 0.82, R * 0.24, hz - R * 0.28), (R * 0.34, R * 0.34, R * 0.28), k=0.05, mirror=True)
    marks = [(spot((hx - R * 0.2, 0, H * 0.14), (R * 1.7, D * 0.34, H * 0.3)), "#dfe5ea"),
             (spot((hx + R * 0.95, 0, hz - R * 0.3), (R * 0.45, R * 0.7, R * 0.4)), "#e8edf0"),
             (either(*[spot((W * x, D * y, H * z), H * r) for x, y, z, r in
                       ((-0.12, 0.2, 0.55, 0.09), (-0.22, -0.16, 0.42, 0.1), (-0.02, -0.22, 0.6, 0.08), (0.02, 0.24, 0.62, 0.07))]), "#66717f")]
    m.blob(s, "#8f9bab", body_tris(m, 560), marks, detail=R * 0.14)
    m.eye((hx + R * 0.76, R * 0.46, hz + R * 0.18), R * 0.2)
    m.ell((hx + R * 1.14, 0, hz - R * 0.12), (R * 0.12, R * 0.2, R * 0.13), BLACK, "plastic", seg=m.q(8, 5), rings=m.q(5, 3))
    for sd in (1, -1):
        m.ell((-W / 2 + W * 0.1, sd * D * 0.2, D * 0.06), (W * 0.11, D * 0.13, D * 0.05), "#7d8999", turn=(-sd * 32, 0, 0))
        m.ell((hx - R * 0.6, sd * D * 0.38, D * 0.07), (W * 0.075, D * 0.16, D * 0.055), "#7d8999", turn=(sd * 20, 0, 0))
        if m.lod == 0:
            for dz in (-0.3, -0.48):
                a = v(hx + R * 0.95, sd * R * 0.42, hz + R * dz)
                m.tube([a, a + v(0.05, sd * 0.75, 0.02) * R], [R * 0.02, R * 0.008], "#4c545e", "plastic", sides=3, caps=(False, False))
    collar(m, c, hx - R * 0.45, hz - R * 0.65, R * 0.95)


@family("gorilla", budget=(1100, 320))
def gorilla(m, c):
    W, D, H = c.w, c.d, c.h
    fur, skin = PAINT, "#8a8290"
    R = min(H * 0.21, D * 0.32)
    hx, hz = W / 2 - R * 1.5, H - R * 1.35
    s = Sculpt()
    s.ball((W * 0.04, 0, H * 0.54), (W * 0.27, D * 0.4, H * 0.27), turn=(0, 28, 0))
    s.ball((-W * 0.2, 0, H * 0.4), (W * 0.22, D * 0.33, H * 0.22), k=0.14)
    s.ball((hx, 0, hz), (R, R, R), k=0.12)
    s.ball((hx - R * 0.25, 0, hz + R * 0.62), (R * 0.75, R * 0.6, R * 0.6), k=0.14)
    face = either(spot((hx + R * 0.86, R * 0.3, hz + R * 0.12), R * 0.45, mirror=True),
                  spot((hx + R * 0.9, 0, hz - R * 0.4), (R * 0.55, R * 0.72, R * 0.5)))
    s.ball((hx + R * 0.75, 0, hz - R * 0.35), (R * 0.45, R * 0.64, R * 0.42), k=0.06)
    silver = spot((-W * 0.1, 0, H * 0.82), (W * 0.24, D * 0.34, H * 0.2))
    m.blob(s, fur, body_tris(m, 620), [(silver, "#9aa0ae"), (face, skin, "matte")] + lab_patch(c, (-W * 0.32, 0, H * 0.62), H * 0.09), detail=R * 0.14)
    m.eye((hx + R * 0.93, R * 0.34, hz + R * 0.12), R * 0.15, look=(1, 0.2, 0.15))
    m.tube([(hx + R * 0.95, -R * 0.55, hz + R * 0.36), (hx + R * 1.05, 0, hz + R * 0.42), (hx + R * 0.95, R * 0.55, hz + R * 0.36)],
           [R * 0.11, R * 0.13, R * 0.11], "#3a3840", "matte", sides=m.q(7, 4))
    for sd in (1, -1):
        m.ell((hx + R * 1.2, sd * R * 0.14, hz - R * 0.2), (R * 0.07, R * 0.09, R * 0.08), BLACK, "plastic", seg=6, rings=3)
        m.ell((hx - R * 0.05, sd * R * 0.98, hz + R * 0.05), (R * 0.14, R * 0.2, R * 0.24), skin, "matte", seg=m.q(8, 5), rings=m.q(5, 3))
        r = D * 0.15
        y = sd * (D * 0.5 - r)
        # arms down to the knuckles, short bent legs
        m.tube([(W * 0.08, sd * D * 0.3, H * 0.66), (W * 0.25, y, H * 0.36), (W * 0.33, y, r * 0.8)], [r * 1.15, r * 0.88, r * 0.8], fur,
               sides=m.q(9, 5))
        m.ell((W * 0.34, y, r * 0.55), (r * 1.0, r * 0.95, r * 0.6), skin, "matte", seg=m.q(8, 5), rings=m.q(6, 3))
        m.tube([(-W * 0.24, sd * D * 0.24, H * 0.38), (-W * 0.14, sd * D * 0.3, H * 0.2), (-W * 0.2, sd * D * 0.3, r * 0.6)],
               [r * 1.25, r * 0.95, r * 0.7], fur, sides=m.q(9, 5))
        m.ell((-W * 0.15, sd * D * 0.3, r * 0.42), (r * 1.15, r * 0.85, r * 0.45), skin, "matte", seg=m.q(8, 5), rings=m.q(6, 3))
    collar(m, c, hx - R * 0.5, hz - R * 0.55, R * 1.12, tilt=30)


# ------------------------------------------------------------------------------------------ hoppers and reptiles
@family("frog", budget=(1000, 300))
def frog(m, c):
    W, D, H = c.w, c.d, c.h
    green, dk = PAINT, "#3f8f22"
    R = H * 0.19
    s = Sculpt()
    s.ball((-W * 0.1, 0, H * 0.36), (W * 0.32, D * 0.33, H * 0.3), turn=(0, 16, 0))
    s.ball((W * 0.17, 0, H * 0.52), (W * 0.25, D * 0.37, H * 0.23), k=0.14)
    for sd in (1, -1):
        s.ball((W * 0.18, sd * D * 0.21, H - R * 1.05), R * 0.98, k=0.08)
        s.ball((-W * 0.17, sd * D * 0.33, H * 0.27), (W * 0.23, D * 0.15, H * 0.2), k=0.05)
    spots = either(*[spot((W * x, D * y, H * 0.64), W * r) for x, y, r in
                     ((-0.12, 0.14, 0.07), (-0.27, -0.1, 0.085), (0.0, -0.18, 0.055), (-0.3, 0.19, 0.055))])
    m.blob(s, green, body_tris(m, 640), [(spot((W * 0.28, 0, H * 0.2), (W * 0.27, D * 0.32, H * 0.3)), "#f3f0b4"), (spots, dk)],
           mat="plastic", detail=H * 0.07)
    m.eye((W * 0.2, D * 0.215, H - R * 0.92), R * 0.82, look=(1, 0.15, 0.3), white=True)
    for sd in (1, -1):
        m.tube([(-W * 0.43, sd * D * 0.43, H * 0.14), (W * 0.1, sd * D * 0.42, H * 0.07)], [H * 0.09, H * 0.065], green, "plastic",
               sides=m.q(7, 4))
        m.tube([(W * 0.18, sd * D * 0.27, H * 0.33), (W * 0.29, sd * D * 0.31, H * 0.07)], [H * 0.11, H * 0.07], green, "plastic",
               sides=m.q(7, 4))
        for hand, (x, y) in enumerate(((W * 0.29, D * 0.31), (W * 0.1, D * 0.45))):
            for dy in (-0.09, 0.0, 0.09) if m.lod == 0 else (0.0,):
                tip = (x + W * 0.14, sd * (y + D * dy), H * 0.035)
                m.tube([(x, sd * y, H * (0.055 + dy * 0.2)), tip], [H * 0.052, H * 0.042], green, "plastic", sides=m.q(5, 3))
        m.ell((W * 0.34, sd * D * 0.27, H * 0.55), (W * 0.025, D * 0.055, H * 0.05), "#f59a8a", seg=m.q(8, 5), rings=3)
    m.tube([(W * 0.39, -D * 0.19, H * 0.52), (W * 0.418, 0, H * 0.47), (W * 0.39, D * 0.19, H * 0.52)], [H * 0.015, H * 0.02, H * 0.015],
           "#2c5c18", "plastic", sides=m.q(5, 3))
    collar(m, c, -W * 0.03, H * 0.4, D * 0.34, tilt=8)


@family("tortoise", budget=(1000, 300))
def tortoise(m, c):
    W, D, H = c.w, c.d, c.h
    skin = "#8fbc4c"
    sx, rx, ry, rz = -W * 0.08, W * 0.36, D * 0.46, H * 0.72
    base = H * 0.24
    s = Sculpt()
    s.ball((sx, 0, base), (rx, ry, rz))
    s.ball((sx, 0, base - rz), (rx * 1.6, ry * 1.6, rz), k=0.02, cut=True)
    dirs = [(0, 0, 1)]
    dirs += [(0.74 * math.cos((i + 0.5) / 6 * 6.2832), 0.74 * math.sin((i + 0.5) / 6 * 6.2832), 0.67) for i in range(6)]
    dirs += [(0.98 * math.cos(i / 11 * 6.2832), 0.98 * math.sin(i / 11 * 6.2832), 0.18) for i in range(11)]
    dirs = np.array(dirs)

    def gap(p):
        q = norm((p - v(sx, 0, base)) / v(rx, ry, rz))
        d = np.partition(np.linalg.norm(q[:, None] - dirs[None], axis=2), 1, axis=1)
        return d[:, 1] - d[:, 0]

    marks = [(lambda p: gap(p) - 0.2, "#d99a44")] + ([(lambda p: 0.09 - gap(p), "#5a3a1c")] if m.lod == 0 else [])
    marks += lab_patch(c, (sx - rx * 0.4, 0, base + rz), rz * 0.25)
    m.blob(s, "#96642e", body_tris(m, 1100), marks, mat="plastic", detail=H * 0.07)
    m.ring((sx, 0, base + H * 0.015), (rx * 0.99, ry * 0.99), H * 0.075, "#c98f45")
    R = min(H * 0.25, D * 0.2)
    hx, hz = W / 2 - R * 1.05, H * 0.55
    h = Sculpt()
    h.limb((sx + rx * 0.7, 0, H * 0.3), (hx - R * 0.3, 0, hz - R * 0.2), R * 0.66, R * 0.66)
    h.ball((hx, 0, hz), (R, R * 0.98, R * 0.92), k=0.1)
    m.blob(h, skin, body_tris(m, 180), [(spot((hx + R * 0.3, 0, hz - R * 0.75), (R * 1.1, R * 0.9, R * 0.5)), "#d3dc8a")], mat="plastic",
           core=False, detail=R * 0.2)
    m.eye((hx + R * 0.66, R * 0.55, hz + R * 0.28), R * 0.24, look=(1, 0.5, 0.2))
    if m.lod == 0:
        m.tube([(hx + R * 0.8, -R * 0.5, hz - R * 0.2), (hx + R * 0.98, 0, hz - R * 0.32), (hx + R * 0.8, R * 0.5, hz - R * 0.2)],
               [R * 0.04, R * 0.05, R * 0.04], "#4d6a22", "plastic", sides=5)
    r = H * 0.14
    for x in (sx + rx * 0.62, sx - rx * 0.68):
        for sd in (1, -1):
            m.tube([(x, sd * ry * 0.62, H * 0.32), (x + W * 0.04, sd * (D * 0.5 - r), r * 0.9), (x + W * 0.05, sd * (D * 0.5 - r), 0)],
                   [r * 1.1, r * 1.0, r * 0.82], skin, "plastic", sides=m.q(8, 5), caps=(False, True))
    m.tube([(sx - rx * 0.9, 0, H * 0.26), (-W / 2, 0, H * 0.14)], [r * 0.45, r * 0.08], skin, "plastic", sides=m.q(6, 4))
    collar(m, c, hx - R * 0.75, hz - R * 0.28, R * 0.85, tilt=10)


@family("crocodile", budget=(1150, 340))
def crocodile(m, c):
    W, D, H = c.w, c.d, c.h
    green, cream = "#57a640", "#e3e79c"
    R = min(H * 0.3, D * 0.3)
    hx = W * 0.22
    s = Sculpt()
    s.tube([(-W / 2 + W * 0.02, 0, H * 0.45), (-W * 0.36, 0, H * 0.27), (-W * 0.22, 0, H * 0.33), (-W * 0.04, 0, H * 0.42), (W * 0.1, 0, H * 0.45)],
           [H * 0.05, H * 0.13, D * 0.18, min(D * 0.33, H * 0.36), min(D * 0.3, H * 0.34)], k=0.1)
    s.ball((hx, 0, H * 0.52), (R * 1.3, R * 1.12, R * 0.92), k=0.1)
    s.limb((hx, 0, H * 0.48), (W / 2 - R * 0.65, 0, H * 0.42), R * 0.82, R * 0.58, k=0.08)
    s.ball((W / 2 - R * 0.55, 0, H * 0.45), (R * 0.55, R * 0.72, R * 0.46), k=0.06)
    for sd in (1, -1):
        s.ball((hx - R * 0.1, sd * R * 0.62, H * 0.75), R * 0.45, k=0.07)
    marks = [(both(below("z", H * 0.33), above("x", -W * 0.3)), cream)]
    marks += [(both(bands(lambda p: p[:, 0], W * 0.085, 0.3), above("z", H * 0.56), below("x", hx - R)), "#3d8030")]
    marks += lab_patch(c, (-W * 0.06, 0, H * 0.82), H * 0.15)
    m.blob(s, green, body_tris(m, 620), marks, mat="plastic", detail=H * 0.09)
    m.eye((hx + R * 0.05, R * 0.66, H - R * 0.45), R * 0.42, look=(1, 0.55, 0.35), white=True, iris="#2a1c08")
    for sd in (1, -1):
        m.ell((W / 2 - R * 0.35, sd * R * 0.3, H * 0.45 + R * 0.42), (R * 0.12, R * 0.12, R * 0.09), "#24501c", "plastic", seg=6, rings=3)
        for i in range(5 if m.lod == 0 else 3):
            x = hx + R * 0.85 + i * (W / 2 - R * 1.6 - hx) / (4 if m.lod == 0 else 2)
            y = sd * R * (0.76 - i * (0.05 if m.lod == 0 else 0.1))
            m.tube([(x, y, H * 0.36), (x, y * 1.03, H * 0.36 - R * 0.3)], [R * 0.1, R * 0.01], "#ffffff", "plastic", sides=4, caps=(False, False))
        for x in (W * 0.05, -W * 0.2):
            m.tube([(x, sd * D * 0.24, H * 0.34), (x + W * 0.02, sd * D * 0.4, H * 0.14), (x + W * 0.045, sd * D * 0.41, H * 0.06)],
                   [H * 0.14, H * 0.1, H * 0.07], green, "plastic", sides=m.q(7, 4))
            for dy in (-0.07, 0.0, 0.07) if m.lod == 0 else (0.0,):
                m.tube([(x + W * 0.04, sd * D * 0.41, H * 0.05), (x + W * 0.08, sd * D * (0.42 + dy), H * 0.04)], [H * 0.055, H * 0.035],
                       green, "plastic", sides=m.q(5, 3))
    n = 9 if m.lod == 0 else 5
    for i in range(n):
        x = W * 0.08 - i * W * 0.47 / n
        z = np.interp(x, [-W * 0.36, -W * 0.22, -W * 0.04, W * 0.1], [H * 0.38, H * 0.33 + D * 0.17, H * 0.72, H * 0.74])
        for sd in (1, -1) if i < n * 0.65 else (0,):
            p = v(x, sd * D * 0.11, z - H * 0.03)
            m.tube([p, p + v(-W * 0.012, sd * D * 0.01, H * 0.17)], [H * 0.075, H * 0.012], "#2f7a2a", "plastic", sides=m.q(5, 4),
                   caps=(False, False))
    collar(m, c, hx - R * 1.15, H * 0.47, R * 1.08, tilt=0)


# ------------------------------------------------------------------------------------------ birds
def bird(m, c, color, *, beak, legc, belly=None, headc=None, legs=0.16, neck=0.0, head=0.24, upright=False, wing=None, tail="fan",
         tailc=None, comb=None, beakl=0.7, beakh=0.32, marks=(), bigeyes=False, tufts=False, mat="plush", tris=480, patch=None):
    W, D, H = c.w, c.d, c.h
    R = min(head * H, D * 0.5, W * 0.3)
    legz = legs * H
    hz = H - R * (1.5 if comb else 1.05 if tufts else 1.0)
    if neck > 0:
        brz = min((H - legz) * 0.22, D * 0.5)
        brx, bry = W * 0.33, D * 0.46
        bcz = legz + brz * 0.85
        hx = W / 2 - R * (1 + beakl * 0.75)
        bx = -W * 0.07
    elif upright:
        brz = (hz - legz) * 0.58
        brx, bry = max(min(W * 0.36, D * 0.5), W * 0.4), D * 0.43
        bcz = legz + brz * 0.82
        hx = min(W / 2 - R * (1.0 + beakl * 0.5), R * 0.3)
        bx = hx - R * 0.15
    else:
        hx = W / 2 - R * (1.0 + beakl * 0.6)
        brz = min((hz - legz) * 0.48, D * 0.46)
        brx, bry = (hx + R * 0.3 - (-W / 2 + W * 0.14)) / 2, D * 0.46
        bx = -W / 2 + W * 0.14 + brx
        bcz = legz + brz * 0.86
    s = Sculpt()
    s.ball((bx, 0, bcz), (brx, bry, brz), turn=None if upright else (0, 8, 0))
    if neck > 0:
        nr = R * 0.5
        base = (bx + brx * 0.6, 0, bcz + brz * 0.3)
        mid = (bx + brx * 0.95, 0, (bcz + hz) / 2)
        s.tube([base, mid, (hx - R * 0.15, 0, hz - R * 0.35)], [nr * 1.5, nr * 0.9, nr * 0.95], k=0.1)
        s.ball((hx, 0, hz), (R, R * 0.96, R * 0.95), k=0.05)
    else:
        if not upright:
            s.limb((bx + brx * 0.45, 0, bcz + brz * 0.2), (hx, 0, hz - R * 0.3), min(brz, bry) * 0.62, R * 0.72, k=0.12)
        s.ball((hx, 0, hz), (R, min(R * 1.04, D * 0.5), R * 0.97), k=0.14 if upright else 0.08)
    paints = []
    if belly:
        paints.append((spot((bx + brx * 0.75, 0, bcz - brz * 0.1), (brx * 0.62, bry * 0.82, brz * 0.95)), belly))
    if headc:
        paints.append((above("z", hz - R * 0.75) if neck == 0 else either(above("z", hz - R * 0.8), both(above("x", bx + brx * 0.6), above("z", bcz + brz * 0.5))), headc))
    geo = (bx, brx, bry, bcz, brz, hx, hz, R)
    paints += marks(geo) if marks else []
    paints += lab_patch(c, (bx - brx * 0.5, 0, bcz + brz * 0.8), brz * 0.4)
    m.blob(s, color, body_tris(m, tris), paints, mat=mat, detail=R * 0.13)
    # beak
    bz = hz - R * 0.14
    bc = beak
    a = v(hx + R * 0.82, 0, bz)
    if beakh > 0.5:  # hooked
        m.tube([a, a + v(beakl * 0.62, 0, 0.0) * R, a + v(beakl * 0.72, 0, -0.55) * R], [R * 0.4, R * 0.3, R * 0.05], bc, "plastic")
        m.tube([a + v(0, 0, -0.35) * R, a + v(beakl * 0.35, 0, -0.5) * R], [R * 0.2, R * 0.08], "#2a2320", "plastic")
    else:
        flat = beakh < 0.2
        if flat:
            m.ell(a + v(beakl * 0.45, 0, -0.1) * R, (R * beakl * 0.6, R * 0.46, R * 0.13), bc, "plastic", seg=m.q(10, 6), rings=m.q(6, 3))
        else:
            m.tube([a, a + v(beakl, 0, -0.08) * R], [R * beakh, R * 0.025], bc, "plastic", sides=m.q(8, 4), caps=(False, False))
    if bigeyes:
        m.eye((hx + R * 0.8, R * 0.42, hz + R * 0.1), R * 0.34, look=(1, 0.22, 0.12), white=True, iris="#2a1a08")
    else:
        m.eye((hx + R * 0.74, R * 0.56, hz + R * 0.2), R * 0.18, look=(1, 0.6, 0.2))
    if comb:
        for x, z, q in ((0.3, 0.92, 0.24), (-0.05, 1.05, 0.34), (-0.42, 0.9, 0.26))[:comb]:
            m.ell((hx + x * R, 0, hz + z * R), (R * q, R * 0.13, R * q * 1.25), "#e3211f", "plastic", seg=m.q(8, 5), rings=m.q(5, 3))
        m.ell((hx + R * 0.75, 0, hz - R * 0.65), (R * 0.15, R * 0.14, R * 0.3), "#e3211f", "plastic", seg=m.q(8, 5), rings=m.q(5, 3))
    if tufts:
        for sd in (1, -1):
            p = v(hx - R * 0.1, sd * R * 0.55, hz + R * 0.6)
            m.tube([p, p + v(-0.1, sd * 0.42, 0.75) * R], [R * 0.3, R * 0.02], shade(color, -0.25), sides=m.q(6, 4), caps=(False, False))
    # wings
    wc = wing or shade(color, -0.12)
    for sd in (1, -1):
        if upright:
            m.ell((bx - brx * 0.05, sd * (bry * 0.86), bcz - brz * 0.05), (brx * 0.52, bry * 0.18, brz * 0.58), wc, mat,
                  turn=(0, -28, -sd * 8), seg=m.q(10, 6), rings=m.q(7, 4))
        else:
            m.ell((bx - brx * 0.1, sd * bry * 0.84, bcz + brz * 0.12), (brx * 0.7, bry * 0.22, brz * 0.52), wc, mat,
                  turn=(sd * -6, -10, 0), seg=m.q(12, 6), rings=m.q(7, 4))
            if patch and m.lod == 0:
                m.ell((bx - brx * 0.28, sd * (bry * 1.1), bcz + brz * 0.1), (brx * 0.32, bry * 0.08, brz * 0.2), patch, mat,
                      turn=(sd * -6, -12, 0), seg=8, rings=4)
    # tail
    tc = tailc or shade(color, -0.15)
    tx, tz = bx - brx * 0.85, bcz + brz * 0.15
    end = -W / 2
    if tail == "fan":
        m.tube([(tx, 0, tz), (end, 0, tz + brz * 0.5)], [brz * 0.45, brz * 0.1], tc, mat, sides=m.q(8, 4))
    elif tail == "plume":
        for i, (dx, dz, y) in enumerate(((0.0, 1.55, 0), (0.0, 1.05, 0.38), (0.0, 1.05, -0.38), (0.0, 0.5, 0))[: m.q(4, 3)]):
            a = v(tx, y * bry, tz)
            top = v(end + brz * 0.5, y * bry * 1.6, tz + brz * dz)
            m.tube([a, v((tx + top[0]) / 2, top[1] * 0.8, top[2] + brz * 0.15), top, v(end + brz * 0.1, top[1] - brz * 0.12, top[2] - brz * 0.55)],
                   [brz * q * (1 - 0.13 * i) for q in (0.26, 0.26, 0.22, 0.05)], ["#12594a", "#1f3f7a"][i % 2], mat, sides=m.q(6, 4))
    elif tail == "long":
        m.tube([(tx, 0, bcz - brz * 0.3), ((tx + end) / 2, 0, legz * 0.8), (end, 0, H * 0.02)], [brz * 0.3, brz * 0.2, brz * 0.07],
               tc, mat, sides=m.q(7, 4))
    elif tail == "puff":
        for y in (-0.4, 0.0, 0.4):
            m.ell((tx - brx * 0.05, y * bry, tz + brz * (0.4 - abs(y) * 0.4)), (brx * 0.3, bry * 0.32, brz * 0.4), tc if y else "#f4f4f0",
                  seg=m.q(9, 5), rings=m.q(6, 3))
    # legs
    lr = max(R * 0.12, min(W, H) * 0.018)
    for sd in (1, -1):
        y = sd * bry * 0.42
        foot = bx + (brx * 0.12 if upright or neck else -brx * 0.02)
        m.tube([(foot, y, bcz - brz * 0.7), (foot + (lr * 0.8 if neck else 0), y, legz * 0.45), (foot, y, lr)], [lr * 1.25, lr, lr], legc,
               "plastic", sides=m.q(6, 3), caps=(False, False))
        toe = max(lr * 3.0, W * 0.09)
        # middle toe as a pad (its sloped faces never lie in the leg's planes), side toes as tubes
        m.ell((foot + toe * 0.5, y, lr * 0.75), (toe * 0.62, lr * 1.25, lr * 0.75), legc, "plastic", seg=m.q(8, 4), rings=m.q(4, 2))
        for dy in (-0.75, 0.75) if m.lod == 0 else ():
            m.tube([(foot + toe * 0.35, y, lr * (0.8 + 0.3 * dy)), (foot + toe, y + dy * toe * 0.7, lr * (0.6 + 0.2 * dy))],
                   [lr * 0.68, lr * 0.45], legc, "plastic", sides=m.q(5, 3), caps=(False, True))
    collar(m, c, hx - R * 0.2, hz - R * 0.8, R * 0.85, tilt=12)


def _bird(name, budget, **kw):
    color = kw.pop("color")
    FAMILIES[name] = (lambda m, c: bird(m, c, color, **kw), budget)


_bird("chick", (650, 220), color="#ffd43a", beak="#f5812a", legc="#f5812a", upright=True, head=0.31, legs=0.12, tail="none",
      belly="#ffe884", beakl=0.5, tris=380)
_bird("hen", (850, 260), color="#c98148", beak="#f7b626", legc="#f0a820", head=0.21, legs=0.2, comb=3, tail="fan", wing="#a8622f",
      belly="#e2a86c")
_bird("rooster", (1000, 300), color="#c2501c", headc="#f08a22", beak="#f7c14a", legc="#f0b030", head=0.19, legs=0.24, comb=3,
      tail="plume", wing="#1d4a3c")
_bird("duck", (800, 250), color="#a58058", headc="#17824f", beak="#f8b526", legc="#f08a1d", head=0.27, legs=0.1, beakh=0.15,
      beakl=0.8, patch="#2f5fd0", wing="#8b8f98", tailc="#3a2c24",
      marks=lambda g: [(both(lambda p: g[7] * 0.14 - np.abs(p[:, 2] - (g[6] - g[7] * 0.82)), above("x", g[0])), "#ffffff")])
_bird("duckling", (600, 220), color="#ffd83c", beak="#f5812a", legc="#f5812a", head=0.31, legs=0.09, beakh=0.15, beakl=0.65,
      belly="#ffea8c", tail="fan", tris=340)
_bird("seagull", (800, 250), color="#ffffff", beak="#f9b81f", legc="#f2a43a", head=0.24, legs=0.24, wing="#9aa7b8", patch="#22252c",
      tail="fan", tailc="#eef1f5")
_bird("penguin", (800, 250), color="#2a3044", beak="#f79a24", legc="#f79a24", upright=True, head=0.25, legs=0.06, tail="none",
      wing="#20253a", mat="plush",
      marks=lambda g: [(spot((g[0] + g[1] * 0.85, 0, g[3]), (g[1] * 0.75, g[2] * 0.72, g[4] * 1.0)), "#ffffff"),
                       (spot((g[5] + g[7] * 0.82, g[7] * 0.4, g[6]), g[7] * 0.52, mirror=True), "#ffffff"),
                       (spot((g[5] + g[7] * 0.7, 0, g[6] - g[7] * 0.82), (g[7] * 0.45, g[7] * 0.7, g[7] * 0.2)), "#ffc93c")])
_bird("parrot", (900, 280), color=PAINT, beak="#f3e4c4", legc="#8a8f95", upright=True, head=0.24, legs=0.1, beakh=0.6, beakl=0.55,
      tail="long", tailc="#2456c9", wing="#2456c9",
      marks=lambda g: [(spot((g[5] + g[7] * 0.72, g[7] * 0.52, g[6] + g[7] * 0.08), g[7] * 0.5, mirror=True), "#fff6ee")])
_bird("flamingo", (850, 260), color="#f7849f", beak="#2b2326", legc="#e56f8c", head=0.105, legs=0.48, neck=1, beakh=0.6, beakl=0.9,
      tail="fan", wing="#f06488")
_bird("heron", (850, 260), color="#9ba7b8", headc="#f4f4f2", beak="#f2c230", legc="#8a7550", head=0.12, legs=0.42, neck=1,
      beakh=0.24, beakl=1.6, tail="fan", wing="#6d7a8c")
_bird("ostrich", (1000, 300), color="#3a3f4a", headc="#f0cdb4", beak="#e8a878", legc="#eab89a", head=0.105, legs=0.42, neck=1,
      beakh=0.3, beakl=0.8, tail="puff", wing="#2a2e38")
_bird("owl", (900, 280), color="#8a5a34", belly="#f0dcb8", beak="#f2ab2e", legc="#f2ab2e", upright=True, head=0.29, legs=0.08,
      beakl=0.4, bigeyes=True, tufts=True, wing="#6b4124", tail="none",
      marks=lambda g: [(spot((g[5] + g[7] * 0.82, g[7] * 0.42, g[6] + g[7] * 0.05), g[7] * 0.5, mirror=True), "#f7e8cc"),
                       (both(bands(lambda p: p[:, 2], g[4] * 0.3, 0.3), bands(lambda p: p[:, 1] + p[:, 2] * 1.7, g[2] * 0.5, 0.4),
                             above("x", g[0] + g[1] * 0.45), below("z", g[3] + g[4] * 0.35)), "#8a5a34")])


# ------------------------------------------------------------------------------------------ bugs and crabs
def bug_legs(m, xs, y0, y1, z0, r, color, lift=0.6):
    """Jointed legs: out and up to the knee, down to the ground. xs = hip positions."""
    n = len(xs)
    for i, x in enumerate(xs):
        spread = (i - (n - 1) / 2) * (y1 - y0) * 0.55
        for sd in (1, -1):
            a = v(x, sd * y0, z0)
            b = v(x + spread * 0.5, sd * (y0 + (y1 - y0) * 0.62), z0 * (1 + lift))
            d = v(x + spread, sd * y1, r)
            m.tube([a, b, d], [r * 1.25, r * 1.1, r * 0.8], color, "plastic", sides=m.q(5, 3), caps=(False, True))


def antennae(m, x, y, z, dx, dy, dz, r, color, knob=1.9):
    for sd in (1, -1):
        a = v(x, sd * y, z)
        mid = a + v(dx * 0.35, sd * dy * 0.5, dz * 0.75)
        tip = a + v(dx, sd * dy, dz)
        m.tube([a, mid, tip], [r, r * 0.85, r * 0.75], color, "plastic", sides=m.q(5, 3), caps=(False, False))
        if knob:
            m.ell(tip, r * knob, color, "plastic", seg=m.q(7, 4), rings=m.q(5, 3))


def ant(m, c, soldier=False):
    W, D, H = c.w, c.d, c.h
    col = "#b03a2e" if c.lab else "#a5432a" if soldier else "#5a3a30"
    dk = shade(col, -0.35)
    R = min(H * 0.34, D * 0.34) * (1.15 if soldier else 1)
    hx, hz = W / 2 - R * 1.55, H * 0.56
    m.ell((hx, 0, hz), (R, R * 1.05, R * 0.95), col, "plastic", seg=m.q(14, 7), rings=m.q(9, 5))
    m.ell((hx - R * 1.45, 0, H * 0.46), (R * 0.72, R * 0.62, R * 0.62), dk, "plastic", seg=m.q(10, 6), rings=m.q(7, 4))
    ax = -W / 2 + W * 0.2
    m.ell((ax, 0, H * 0.52), (W * 0.19, D * 0.3, H * 0.32), col, "plastic", turn=(0, -8, 0), seg=m.q(14, 7), rings=m.q(9, 5))
    m.tube([(ax + W * 0.1, 0, H * 0.5), (hx - R * 1.45, 0, H * 0.46)], [R * 0.3, R * 0.34], dk, "plastic", sides=m.q(7, 4),
           caps=(False, False))
    m.eye((hx + R * 0.74, R * 0.52, hz + R * 0.28), R * 0.3, look=(1, 0.5, 0.25), white=True)
    antennae(m, hx + R * 0.35, R * 0.4, hz + R * 0.7, R * 1.2, R * 0.65, H - hz - R * 0.8, R * 0.09, dk)
    if soldier:
        for sd in (1, -1):
            a = v(hx + R * 0.7, sd * R * 0.45, hz - R * 0.45)
            m.tube([a, a + v(0.7, sd * 0.35, -0.1) * R, a + v(1.15, -sd * 0.12, -0.15) * R], [R * 0.2, R * 0.14, R * 0.02], "#2c1c18",
                   "plastic", sides=m.q(6, 4))
    hips = [hx - R * 1.9, hx - R * 1.4, hx - R * 0.9]
    bug_legs(m, hips, R * 0.4, D * 0.5 - R * 0.08, H * 0.38, R * 0.11, dk, lift=0.55)
    if c.lab:
        m.ring((hx - R * 0.95, 0, H * 0.5), (R * 0.5, R * 0.5), R * 0.13, GLOW, turn=(0, 75, 0), glow=True)


FAMILIES["ant"] = (lambda m, c: ant(m, c), (620, 190))
FAMILIES["ant_soldier"] = (lambda m, c: ant(m, c, True), (680, 200))


def dome_face(m, W, D, H, R, hx, hz, color, iris=None):
    m.ell((hx, 0, hz), (R, R * 1.15, R * 0.95), color, "plastic", seg=m.q(12, 6), rings=m.q(8, 4))
    m.eye((hx + R * 0.72, R * 0.55, hz + R * 0.3), R * 0.34, look=(1, 0.4, 0.3), white=True)


@family("ladybug", budget=(720, 220))
def ladybug(m, c):
    W, D, H = c.w, c.d, c.h
    rx, ry, rz = W * 0.37, D * 0.45, H * 0.82
    sx, z0 = -W * 0.08, H * 0.18
    s = Sculpt()
    s.ball((sx, 0, z0), (rx, ry, rz))
    s.ball((sx, 0, z0 - rz), (rx * 1.6, ry * 1.6, rz), k=0.02, cut=True)
    black = "#1c1417"
    spots = []
    for x, y, r in ((0.42, 0.45, 0.2), (-0.12, 0.55, 0.24), (-0.6, 0.35, 0.19), (0.05, 0.0, 0.0)):
        if r:
            z = z0 + rz * math.sqrt(max(0, 1 - x * x - y * y))
            spots.append(spot((sx + x * rx, y * ry, z), r * ry, mirror=True))
    marks = [(both(lambda p: rz * 0.035 - np.abs(p[:, 1]), above("x", sx - rx * 1.1)), black), (either(*spots), black),
             (above("x", sx + rx * 0.72), black)]
    m.blob(s, PAINT, body_tris(m, 620), marks, mat="plastic", detail=H * 0.07)
    R = H * 0.3
    hx, hz = W / 2 - R * 1.35, H * 0.42
    dome_face(m, W, D, H, R, hx, hz, black)
    antennae(m, hx + R * 0.4, R * 0.4, hz + R * 0.7, R * 0.75, R * 0.55, H - hz - R * 0.75, R * 0.09, black)
    bug_legs(m, [sx - rx * 0.55, sx, sx + rx * 0.55], D * 0.3, D * 0.5 - H * 0.02, H * 0.22, H * 0.055, black, lift=0.3)


@family("beetle", budget=(800, 240))
def beetle(m, c):
    W, D, H = c.w, c.d, c.h
    rx, ry, rz = W * 0.34, D * 0.4, H * 0.76
    sx, z0 = -W * 0.14, H * 0.2
    black = "#232028"
    s = Sculpt()
    s.ball((sx, 0, z0), (rx, ry, rz))
    s.ball((sx + rx * 0.72, 0, z0), (rx * 0.5, ry * 0.82, rz * 0.82), k=0.02)
    s.ball((sx, 0, z0 - rz), (rx * 1.7, ry * 1.6, rz), k=0.02, cut=True)
    marks = [(both(lambda p: rz * 0.03 - np.abs(p[:, 1]), below("x", sx + rx * 0.55)), black),
             (lambda p: rz * 0.05 - np.abs(p[:, 0] - (sx + rx * 0.55)), black),
             ]
    marks += lab_patch(c, (sx - rx * 0.5, 0, z0 + rz), rz * 0.3)
    m.blob(s, PAINT, body_tris(m, 420), marks, mat="plastic", detail=H * 0.07)
    R = H * 0.27
    hx, hz = W / 2 - R * 1.8, H * 0.4
    dome_face(m, W, D, H, R, hx, hz, black)
    for sd in (1, -1):
        a = v(hx + R * 0.7, sd * R * 0.4, hz - R * 0.2)
        m.tube([a, a + v(0.75, sd * 0.45, 0.05) * R, a + v(1.25, -sd * 0.05, 0.2) * R], [R * 0.2, R * 0.13, R * 0.02], black, "plastic",
               sides=m.q(6, 4))
    antennae(m, hx + R * 0.3, R * 0.75, hz + R * 0.6, R * 0.7, R * 0.7, H - hz - R * 0.75, R * 0.09, black)
    bug_legs(m, [sx - rx * 0.6, sx, sx + rx * 0.65], D * 0.28, D * 0.5 - H * 0.03, H * 0.24, H * 0.07, black, lift=0.3)
    collar(m, c, hx - R * 0.5, hz, R * 1.2, tilt=0)


@family("grasshopper", budget=(760, 220))
def grasshopper(m, c):
    W, D, H = c.w, c.d, c.h
    green, dk = "#7ec83c", "#4f9a2c"
    R = min(H * 0.27, D * 0.4)
    hx, hz = W / 2 - R * 1.5, H * 0.56
    s = Sculpt()
    s.limb((-W * 0.3, 0, H * 0.4), (W * 0.08, 0, H * 0.44), R * 0.5, R * 0.82)
    s.ball((hx, 0, hz), (R * 0.95, R, R * 1.05), k=0.08)
    s.ball((W * 0.1, 0, H * 0.48), (R * 1.0, R * 0.92, R * 0.92), k=0.06)
    m.blob(s, green, body_tris(m, 320), [(below("z", H * 0.34), "#d4ee8a")], mat="plastic", detail=R * 0.2)
    for sd in (1, -1):
        m.ell((-W * 0.2, sd * R * 0.45, H * 0.62), (W * 0.28, R * 0.28, R * 0.18), "#a8dc58", "plastic", turn=(sd * -3, 6, 0), seg=m.q(9, 4), rings=m.q(5, 2))
        knee = v(-W * 0.3, sd * D * 0.38, H * 0.9)
        m.tube([(-W * 0.04, sd * R * 0.8, H * 0.4), v(-W * 0.18, sd * D * 0.36, H * 0.65), knee], [R * 0.34, R * 0.24, R * 0.13], green, "plastic", sides=m.q(6, 4))
        m.tube([knee, (-W * 0.45, sd * D * 0.45, R * 0.12), (-W * 0.3, sd * D * 0.47, R * 0.1)], [R * 0.13, R * 0.11, R * 0.09], dk, "plastic", sides=m.q(5, 3))
    bug_legs(m, [W * 0.04, hx - R * 0.6], R * 0.5, D * 0.46, H * 0.34, R * 0.11, dk, lift=0.25)
    m.eye((hx + R * 0.55, R * 0.66, hz + R * 0.35), R * 0.34, look=(1, 0.7, 0.25), white=True)
    antennae(m, hx + R * 0.45, R * 0.35, hz + R * 0.85, R * 1.3, R * 0.7, H - hz - R * 0.9, R * 0.07, dk)
    collar(m, c, hx - R * 0.6, hz - R * 0.1, R * 0.95)


@family("caterpillar", budget=(800, 240))
def caterpillar(m, c):
    W, D, H = c.w, c.d, c.h
    R = min(H * 0.43, D * 0.5)
    step = (W - R * 2.3) / 4
    for i in range(4):
        x = -W / 2 + R * 0.95 + i * step
        r = R * (0.82 + 0.06 * i)
        z = r + R * 0.22 + (R * 0.2 if i == 2 else 0)
        m.ell((x, 0, z), (max(r, step * 0.66), r, r), shade(PAINT, -0.14) if i % 2 else PAINT, seg=m.q(11, 6), rings=m.q(8, 4))
        for sd in (1, -1):
            m.ell((x, sd * r * 0.6, R * 0.18), (R * 0.22, R * 0.2, R * 0.18), "#e8662f", "plastic", seg=m.q(7, 4), rings=3)
        if m.lod == 0:
            m.ell((x, 0, z + r * 0.94), (r * 0.22, r * 0.22, r * 0.09), "#ffd84a", seg=8, rings=4)
    hx, hz = W / 2 - R * 1.02, R * 1.3
    m.ell((hx, 0, hz), (R, R * 1.06, R * 1.02), PAINT, seg=m.q(14, 7), rings=m.q(9, 5))
    m.eye((hx + R * 0.8, R * 0.42, hz + R * 0.18), R * 0.3, look=(1, 0.3, 0.2), white=True)
    for sd in (1, -1):
        m.ell((hx + R * 0.82, sd * R * 0.72, hz - R * 0.28), (R * 0.1, R * 0.15, R * 0.12), "#f58a6a", seg=m.q(7, 4), rings=3)
    antennae(m, hx + R * 0.1, R * 0.4, hz + R * 0.88, R * 0.25, R * 0.4, max(R * 0.3, H - hz - R * 0.95), R * 0.08, "#e8662f", knob=2.3)


@family("snail", budget=(900, 280))
def snail(m, c):
    W, D, H = c.w, c.d, c.h
    body = "#f0cf98"
    R = min(H * 0.2, D * 0.36)
    hx, hz = W / 2 - R * 1.1, H * 0.46
    s = Sculpt()
    s.tube([(-W / 2 + R * 0.4, 0, R * 0.25), (-W * 0.15, 0, R * 0.6), (W * 0.16, 0, R * 0.66), (hx - R * 0.35, 0, H * 0.24), (hx, 0, hz - R * 0.2)],
           [R * 0.28, R * 0.72, R * 0.8, R * 0.8, R * 0.86], k=0.1)
    s.ball((hx, 0, hz), (R * 1.05, D * 0.5, R), k=0.1)
    m.blob(s, body, body_tris(m, 300), [(below("z", R * 0.35), "#d9a866")], mat="plastic", detail=R * 0.25)
    # the shell: a wound tube of growing girth, seen from the sides and from above
    sr = min(W * 0.29, (H - R * 0.5) * 0.48)
    cx, cz = -W * 0.12, H - sr
    sh = Sculpt()
    sh.ball((cx, 0, cz), (sr * 1.05, min(D * 0.45, sr * 0.62), sr))

    def turns(p):
        x, z = p[:, 0] - cx, p[:, 2] - cz
        r = np.hypot(x, z) / sr
        return np.arctan2(z, x) / 6.2832 + r * 2.4 - p[:, 1] * 0.0

    m.blob(sh, "#d27c3c", body_tris(m, 420), [(bands(turns, 1.0, 0.34), "#8a451f")], mat="plastic", core=False, detail=sr * 0.11)
    m.ring((cx, 0, cz), (sr * 0.6, sr * 0.6), sr * 0.085, "#f0b070", turn=(0, 0, 90))
    for sd in (1, -1):
        base = v(hx + R * 0.15, sd * R * 0.5, hz + R * 0.7)
        tip = v(hx + R * 0.45, sd * R * 0.8, H - R * 0.36)
        m.tube([base, (base + tip) / 2 + v(R * 0.12, 0, 0), tip], [R * 0.19, R * 0.14, R * 0.14], body, "plastic", sides=m.q(7, 4), caps=(False, False))
        m.eye(tip + v(0, 0, R * 0.08), R * 0.3, look=(1, sd * 0.2, 0.25), white=True, pair=False)
        m.ell((hx + R * 0.9, sd * R * 0.66, hz - R * 0.1), (R * 0.12, R * 0.2, R * 0.14), "#f0906e", seg=m.q(7, 4), rings=3)
    m.tube([(hx + R * 0.94, -R * 0.36, hz - R * 0.2), (hx + R * 1.06, 0, hz - R * 0.38), (hx + R * 0.94, R * 0.36, hz - R * 0.2)],
           [R * 0.045, R * 0.06, R * 0.045], "#7a3a20", "plastic", sides=m.q(5, 3))
    collar(m, c, hx - R * 0.25, hz - R * 0.75, R * 1.02, tilt=15)


@family("butterfly", budget=(900, 280))
def butterfly(m, c):
    W, D, H = c.w, c.d, c.h
    body = "#5a3b4e"
    bz = H * 0.3
    m.ell((-W * 0.04, 0, bz), (W * 0.24, D * 0.075, D * 0.075), body, seg=m.q(10, 6), rings=m.q(7, 4))
    R = D * 0.12
    hx = W / 2 - R * 2.1
    m.ell((hx, 0, bz + R * 0.3), R, body, seg=m.q(12, 7), rings=m.q(8, 4))
    m.eye((hx + R * 0.72, R * 0.45, bz + R * 0.65), R * 0.36, look=(1, 0.3, 0.45), white=True)
    antennae(m, hx + R * 0.3, R * 0.35, bz + R * 1.0, R * 1.5, R * 1.0, H - bz - R * 1.1, R * 0.09, "#2b1720")
    # wings: flat shaped panels raised from the back, a dark rim round the colour
    lift = math.atan2(H * 0.5, D * 0.5)
    fore = [(0.04, 0.02), (0.2, 0.2), (0.4, 0.44), (0.3, 0.5), (0.1, 0.45), (-0.04, 0.26), (-0.04, 0.03)]
    hind = [(-0.05, 0.02), (-0.08, 0.24), (-0.2, 0.37), (-0.37, 0.34), (-0.42, 0.2), (-0.28, 0.06)]
    for sd in (1, -1):
        def place(q, up):
            return v(q[0] * W, sd * (q[1] * D * math.cos(0.3) + D * 0.015), bz + q[1] * D * math.tan(lift) * 0.92 + up)

        for layer, outline in enumerate((fore, hind)):
            low = -H * 0.09 * layer
            pts = outline if m.lod else smooth_loop(outline)[:]
            mid = np.mean(pts, 0)
            panel(m, [place(q, low) for q in pts], "#2b1720", H * 0.02)
            panel(m, [place(mid + (q - mid) * 0.74, low + H * 0.075) for q in np.array(pts)], PAINT, H * 0.02, under=False)
            if m.lod == 0:
                panel(m, [place(mid + (q - mid) * 0.34, low + H * 0.15) for q in np.array(pts)], "#ffd23f", H * 0.02, under=False)
        if m.lod == 0:
            for q in ((0.34, 0.45), (0.2, 0.47), (-0.36, 0.3), (-0.26, 0.33)):
                m.ell(place(q, H * 0.09 - (0 if q[0] > 0 else H * 0.09)), (W * 0.018, W * 0.018, H * 0.018), "#fff7ea", "plastic", seg=6, rings=3)


def smooth_loop(pts, n=2):
    """A closed smooth curve through 2D points."""
    p, out = np.array(pts, float), []
    for i in range(len(p)):
        a, b, c, d = (p[(i + k - 1) % len(p)] for k in range(4))
        for t in np.arange(n) / n:
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    return out


def panel(m, ring, color, thick, under=True):
    """A thin flat plate with the outline `ring` (3D points)."""
    ring = np.array(ring)
    n = len(ring)
    mid = ring.mean(0)
    normal = norm(np.cross(ring, np.roll(ring, -1, 0)).sum(0))
    if normal[2] < 0:
        normal = -normal
        ring = ring[::-1]
    off = normal * thick / 2
    for side, sign in ((off, 1), (-off, -1))[: 2 if under else 1]:
        verts = np.vstack([ring + side, mid + side])
        faces = np.array([(n, i, (i + 1) % n) for i in range(n)])
        nrm = np.tile(normal * sign, (n + 1, 1))
        m.add(verts, outward(verts, faces, nrm), nrm, color, "plastic")
    verts = np.vstack([ring + off, ring - off])
    faces = np.array([f for i in range(n) for f in ((i, n + i, (i + 1) % n), ((i + 1) % n, n + i, n + (i + 1) % n))])
    nrm = np.tile(norm(ring - mid), (2, 1))
    m.add(verts, outward(verts, faces, nrm), nrm, color, "plastic")


@family("bee", budget=(900, 280))
def bee(m, c):
    W, D, H = c.w, c.d, c.h
    yellow, dk = "#ffc21f", "#33221a"
    R = min(H * 0.33, D * 0.3)
    hx, hz = W / 2 - R * 1.3, H * 0.52
    s = Sculpt()
    s.ball((-W * 0.14, 0, H * 0.45), (W * 0.29, D * 0.33, H * 0.33))
    s.ball((hx, 0, hz), (R, R * 1.05, R), k=0.06)
    band = [(both(bands(lambda p: p[:, 0] + W * 0.02, W * 0.22, 0.46), below("x", hx - R * 0.85)), dk)]
    m.blob(s, yellow, body_tris(m, 240), band, detail=R * 0.18)
    m.tube([(-W * 0.4, 0, H * 0.45), (-W / 2, 0, H * 0.43)], [R * 0.22, R * 0.02], dk, "plastic", sides=m.q(6, 4))
    m.eye((hx + R * 0.76, R * 0.46, hz + R * 0.2), R * 0.26, look=(1, 0.4, 0.25), white=True)
    antennae(m, hx + R * 0.3, R * 0.4, hz + R * 0.8, R * 0.8, R * 0.5, H - hz - R * 0.85, R * 0.08, dk)
    for sd in (1, -1):
        m.ell((-W * 0.04, sd * D * 0.34, H * 0.83), (W * 0.14, D * 0.2, H * 0.05), "#dff4ff", "plastic", turn=(-sd * 28, 0, -sd * 22), seg=m.q(12, 5), rings=m.q(5, 2))
        m.ell((-W * 0.2, sd * D * 0.27, H * 0.78), (W * 0.1, D * 0.13, H * 0.04), "#dff4ff", "plastic", turn=(sd * 28, 0, -sd * 18), seg=m.q(10, 5), rings=m.q(5, 3))
    bug_legs(m, [-W * 0.25, -W * 0.08, W * 0.09], D * 0.18, D * 0.36, H * 0.2, R * 0.09, dk, lift=0.1)


@family("spider", budget=(900, 260))
def spider(m, c):
    W, D, H = c.w, c.d, c.h
    body, dk = "#6d4a72", "#43304a"
    R = H * 0.34
    m.ell((-W * 0.16, 0, H * 0.58), (W * 0.23, D * 0.22, H * 0.4), body, seg=m.q(14, 7), rings=m.q(9, 5))
    hx = W * 0.14
    m.ell((hx, 0, H * 0.52), (R * 1.05, R * 1.1, R), body, seg=m.q(14, 7), rings=m.q(9, 5))
    if m.lod == 0:
        m.ell((-W * 0.2, 0, H * 0.96), (W * 0.08, D * 0.06, H * 0.05), "#f4c0e0", seg=8, rings=4)
    m.eye((hx + R * 0.82, R * 0.42, H * 0.62), R * 0.36, look=(1, 0.3, 0.3), white=True)
    for i, (x, far) in enumerate(((0.12, 0.42), (0.04, 0.12), (-0.05, -0.16), (-0.12, -0.42))):
        for sd in (1, -1):
            a = v(W * x, sd * D * 0.14, H * 0.46)
            b = v(W * (x + far * 0.55), sd * D * 0.35, H * 0.8)
            d = v(W * (x + far), sd * D * 0.49, H * 0.04)
            m.tube([a, b, d], [H * 0.075, H * 0.065, H * 0.045], dk, "plastic", sides=m.q(5, 3), caps=(False, True))


@family("dragonfly", budget=(700, 200))
def dragonfly(m, c):
    W, D, H = c.w, c.d, c.h
    blue = "#2f8fe0"
    R = H * 0.34
    hx, z = W / 2 - R * 1.6, H * 0.5
    m.tube([(W * 0.12, 0, z), (-W * 0.12, 0, z), (-W * 0.34, 0, z), (-W / 2, 0, z)], [R * 0.62, R * 0.42, R * 0.34, R * 0.3], blue,
           "plastic", sides=m.q(8, 4), stripe=("#1f4f9a", {1, 3}))
    m.ell((W * 0.2, 0, z), (W * 0.1, R * 0.82, R * 0.74), "#2fb8a8", "plastic", seg=m.q(10, 6), rings=m.q(7, 4))
    m.ell((hx, 0, z + R * 0.1), (R * 0.95, R * 1.1, R * 0.9), "#1f4f9a", "plastic", seg=m.q(10, 6), rings=m.q(7, 4))
    m.eye((hx + R * 0.45, R * 0.72, z + R * 0.45), R * 0.55, look=(1, 0.6, 0.4), white=True)
    for sd in (1, -1):
        for x, yaw, ln in ((W * 0.22, 14, 0.49), (W * 0.09, -20, 0.43)):
            a = math.radians(yaw)
            at = (x + math.sin(a) * D * ln * 0.5, sd * D * ln * 0.55, z + R * 1.6)
            m.ell(at, (W * 0.065, D * ln * 0.5, H * 0.04), "#cfeeff", "plastic", turn=(-sd * yaw, 0, -sd * 4), seg=m.q(12, 6), rings=m.q(4, 3))


@family("crab", budget=(900, 260))
def crab(m, c):
    W, D, H = c.w, c.d, c.h
    red, dk = "#ea4a30", "#c2301e"
    rx, ry, rz = W * 0.3, D * 0.33, H * 0.36
    z = H * 0.4
    s = Sculpt()
    s.ball((-W * 0.08, 0, z), (rx, ry, rz))
    bumps = either(*[spot((-W * 0.08 + x * rx, y * ry, z + rz * 0.92), rz * r) for x, y, r in
                     ((-0.25, 0.3, 0.3), (-0.4, -0.2, 0.22), (0.15, -0.45, 0.2))])
    m.blob(s, red, body_tris(m, 300), [(below("z", z - rz * 0.35), "#ffb08a"), (bumps, "#ff8a66")], mat="plastic", detail=rz * 0.14)
    for sd in (1, -1):
        stalk = v(W * 0.1, sd * D * 0.11, z + rz * 0.7)
        top = v(W * 0.13, sd * D * 0.13, H - H * 0.17)
        m.tube([stalk, top], [H * 0.055, H * 0.05], red, "plastic", sides=m.q(7, 4), caps=(False, False))
        m.eye(top, H * 0.14, look=(1, sd * 0.1, 0.3), white=True, pair=False)
        shoulder = v(W * 0.04, sd * ry * 0.85, z)
        elbow = v(W * 0.2, sd * D * 0.42, z + H * 0.05)
        claw = v(W * 0.33, sd * D * 0.34, z + H * 0.12)
        m.tube([shoulder, elbow, claw], [H * 0.09, H * 0.085, H * 0.09], dk, "plastic", sides=m.q(7, 4))
        for side, size in ((0.62, 1.0), (-0.55, 0.72)):
            m.tube([claw, claw + v(W * 0.075, sd * side * D * 0.1, H * 0.03), claw + v(W * 0.165, sd * side * D * 0.015, H * 0.06)],
                   [H * 0.15 * size, H * 0.12 * size, H * 0.012], red, "plastic", sides=m.q(7, 4))
        for i, x in enumerate((0.0, -0.13, -0.26)):
            m.tube([(W * x, sd * ry * 0.8, z - rz * 0.1), (W * (x - 0.01 * i), sd * D * 0.43, z + H * 0.02),
                    (W * (x - 0.03 * i), sd * D * 0.49, H * 0.03)], [H * 0.075, H * 0.065, H * 0.025], dk, "plastic", sides=m.q(6, 3),
                   caps=(False, True))
    if m.lod == 0:
        m.tube([(W * 0.21, -D * 0.09, z), (W * 0.235, 0, z - H * 0.05), (W * 0.21, D * 0.09, z)], [H * 0.02, H * 0.025, H * 0.02],
               "#5e120c", "plastic", sides=5)


# ------------------------------------------------------------------------------------------ registry
ALIAS = {"lab_mouse": "mouse", "chicken_giant": "hen", "elephant_calf": "elephant", "giraffe_calf": "giraffe"}
# triangles (full, simple) by catalog group; `_big` sizes a little more than their herd
BUDGETS = {"bugs": (480, 135), "critters": (510, 155), "animals": (620, 190), "big": (700, 230), "giants": (1020, 310)}
# patterns that need more triangles to read
EXTRA = {"tortoise": 1.7, "ladybug": 1.45}
# the colour of a painted part on the sizes that come in one colour only
PLAIN = {"ladybug": "#e0261c", "beetle": "#2f9e62", "caterpillar": "#8fd13f", "butterfly": "#ff8a1f", "mouse": "#a3a5b0",
         "frog": "#5fb832", "monkey": "#7a4a2a", "parrot": "#e42a26", "sheep": "#fffaf0", "alpaca": "#fbf3e4", "horse": "#9a5a32",
         "gorilla": "#3a3f4a"}


GROUPS = {}


def catalog():
    """(id, w, d, h, variants, painted) of every item in the catalog."""
    src = open(os.path.join(bake.ROOT, "src/games/hole/items/catalog-animal.ts")).read()
    out = []
    GROUPS.clear()
    pat = re.compile(r"def\(\s*'(\w+)',\s*'[^']*',\s*'(\w+)',\s*([\d.]+),\s*([\d.]+),\s*([\d.]+),")
    for hit in pat.finditer(src):
        item = hit.group(1)
        GROUPS[item] = hit.group(2)
        tail = src[hit.end():src.find("\n  def(", hit.end())]
        var = re.search(r"variants:\s*(\d+)", tail)
        out.append((item, float(hit.group(3)), float(hit.group(4)), float(hit.group(5)), int(var.group(1)) if var else 1, "paints:" in tail))
    return out


def resolve(item):
    """(family, lab) of an item id, or None."""
    if item in ALIAS:
        return ALIAS[item], item.startswith("lab_") or item.endswith("_giant")
    if item in FAMILIES:
        return item, False
    hit = re.match(r"^(.*)_(big|giant)$", item)
    if hit and hit.group(1) in FAMILIES:
        return hit.group(1), True
    return None


def make(item, w, d, h, variant, painted, lod):
    """The model of an item at a level of detail."""
    fam, lab = resolve(item)
    giant = item.endswith("_giant")
    fn = FAMILIES[fam][0]
    budget = [n * EXTRA.get(fam, 1) for n in BUDGETS["big" if item.endswith("_big") else GROUPS[item]]]
    k = 2 / max(w, h)
    c = Ctx(item, w * k, d * k, h * k, lab, giant)
    c.v = variant
    m = Model(lod)
    # giants are seen large: rounder parts
    if giant:
        m.round = (10, 6)
    fn(m, c)
    stick_patch(m, c)
    # markings add triangles along their borders: a coarser skin where the whole is over the budget
    for squeeze in (0.75, 0.56, 0.42):
        if m.tris() <= budget[lod] * 1.08:
            break
        again = Model(lod)
        again.round, again.squeeze = m.round, squeeze
        fn(again, c)
        stick_patch(again, c)
        m = again
    if not painted:
        for p in m.parts:
            on = p.look[:, 0] == 1
            if on.any():
                p.rgb[on] = rgb(PLAIN[fam])
                p.look[on, 0] = 0
    return m


def builder(item, w, d, h, variant, painted):
    full = []

    def build(lod):
        if not full:
            full.append(make(item, w, d, h, variant, painted, 0).finish())
        if not lod:
            return full[0]
        out = make(item, w, d, h, variant, painted, lod).finish()
        # the far model fills the same box as the near one, so it neither shrinks nor grows on the switch
        a, b = (np.array([c[0] for c in corners]) for corners in (out, full[0]))
        scale = (b.max(0) - b.min(0)) / np.maximum(a.max(0) - a.min(0), 1e-9)
        pos = b.min(0) + (a - a.min(0)) * scale
        return [(tuple(float(x) for x in q), *c[1:]) for q, c in zip(pos, out)]

    return build


def _models():
    out = {}
    shared = {}
    for item, w, d, h, variants, painted in sorted(catalog(), key=lambda c: -c[1]):
        hit = resolve(item)
        if not hit:
            continue
        for var in range(variants):
            # ids that look the same share one mesh: the game scales it to each size
            if item.endswith("_calf"):  # a calf is its grown-up, smaller
                out[item] = out[item[: -len("_calf")]]
                continue
            alike = shared.setdefault((hit, var, painted), [])
            found = next((b for dw, hw, b in alike if abs(dw / (d / w) - 1) < 0.22 and abs(hw / (h / w) - 1) < 0.22), None)
            if not found:
                found = builder(item, w, d, h, var, painted)
                alike.append((d / w, h / w, found))
            # variant 1 of the deer wears the antlers, variant 0 of the lion the mane
            out[f"{item}#{var}" if variants > 1 else item] = found
    return out


def _share_baked(plain=bake.bake_model, done={}):
    def bake_model(build, keep, blob):
        if build not in done:
            done[build] = plain(build, keep, blob)
        return done[build]

    return bake_model


def _add_once(self, payload, plain=bake.Blob.add, seen={}):
    if payload not in seen:
        seen[payload] = plain(self, payload)
    return seen[payload]


bake.Blob.add = _add_once
# the builders give ready triangle corners (with their own vertex colours), not Blender objects
bake.bake_model = _share_baked()
bake.build_corners = lambda build, lod, keep: build(lod)

MODELS = _models()
