"""Bake the shade inside a head lamp into its own source texture (ambient occlusion from the model's geometry).

    python scripts/car-model/bake-lamp-ao.py <car>/model.source.json <source.glb>

Run after glb-src-parts.py, which writes the lamp sheet fresh from the source (running this twice on one sheet would shade it
twice). A lamp's reflector bowls sit deep in the body; the game has no ambient occlusion on cars, so without this every bowl is
as bright as the lens and the lamp reads flat. For each `srcParts.parts` entry named in `lampAo.parts`, every texel of its
triangles (x > 0 side: both lamps share the UVs) casts rays over its hemisphere against the source geometry round the lamp
(cover glass left out); the sheet's colour is multiplied by `floor + (1 - floor) * open ** power`. Config:

    "lampAo": {"parts": ["src:lamp:<car>_lamps.png:mirror"], "skip": ["Vitre"], "floor": 0.25, "power": 1.0}

`lampLight` bakes how a tail lamp's bulb lights its lens, for `LENS_LIGHT` in part-materials.ts (else the whole lens glows
evenly, like a sticker): bright next to the `bulb` (full within `near` metres of it), `fill` = the reflector's even light over
the lens below `top` (y), `leak` = what reaches the rest of the red cover:

    "lampLight": {"part": "src:tail:<car>_lamps.png", "out": "<car>_glow.png", "bulb": [x, y, z], "near": 0.04,
                  "top": 0.98, "fill": 0.2, "leak": 0.04}
"""
import importlib.util
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('g2s', os.path.join(HERE, 'glb-to-parts-stl.py'))
g2s = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g2s)

RAYS = 64
REACH = 0.3  # metres: how far a surface still shades
RES = 256  # AO resolution, scaled up to the sheet


def hemisphere(n):
    """`n` cosine-weighted directions about +z (a fixed spiral, so the bake is repeatable)."""
    i = np.arange(n) + 0.5
    r = np.sqrt(i / n)
    a = i * np.pi * (3 - np.sqrt(5))
    return np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1)


def open_share(points, normals, tris):
    """Share of the hemisphere round each normal that no triangle blocks within REACH."""
    base = hemisphere(RAYS)
    v0 = tris[:, 0]
    e1 = tris[:, 1] - v0
    e2 = tris[:, 2] - v0
    centre = tris.mean(1)
    radius = np.linalg.norm(tris - centre[:, None], axis=2).max(1)
    out = np.ones(len(points))
    # Points are handled in small cubes of space, so each only tests the triangles within reach.
    cell = np.floor(points / 0.06).astype(int)
    _, group = np.unique(cell, axis=0, return_inverse=True)
    for g in range(group.max() + 1):
        ids = np.nonzero(group.ravel() == g)[0]
        mid = points[ids].mean(0)
        spread = np.linalg.norm(points[ids] - mid, axis=1).max()
        near = np.linalg.norm(centre - mid, axis=1) < radius + spread + REACH
        a, b, c = v0[near], e1[near], e2[near]
        if not len(a):
            continue
        for chunk in np.array_split(ids, max(1, len(ids) // 24)):
            n = normals[chunk]
            helper = np.where(np.abs(n[:, :1]) < 0.9, [1.0, 0, 0], [0, 1.0, 0])
            t = np.cross(helper, n)
            t /= np.linalg.norm(t, axis=1, keepdims=True)
            s = np.cross(n, t)
            d = base[None, :, 0:1] * t[:, None] + base[None, :, 1:2] * s[:, None] + base[None, :, 2:3] * n[:, None]
            o = (points[chunk] + n * 0.0015)[:, None, None]  # (p, 1, 1, 3)
            dd = d[:, :, None]  # (p, r, 1, 3)
            h = np.cross(dd, c[None, None])
            det = (h * b[None, None]).sum(-1)
            ok = np.abs(det) > 1e-12
            inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
            sv = o - a[None, None]
            u = (sv * h).sum(-1) * inv
            q = np.cross(sv, b[None, None])
            v = (dd * q).sum(-1) * inv
            dist = (c[None, None] * q).sum(-1) * inv
            hit = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (dist > 1e-4) & (dist < REACH)
            out[chunk] = 1 - hit.any(-1).mean(-1)
    return out


def texels(part, placed, uvs, ahead):
    """The sheet's texels on one lamp part (x > 0 side): (covered, position, face normal), RES x RES each."""
    covered = np.zeros((RES, RES), bool)
    pos = np.zeros((RES, RES, 3))
    nor = np.zeros((RES, RES, 3))
    for (node, _, tris), uv_tris in zip(placed, uvs):
        if node != part['node']:
            continue
        for c, t in zip(tris, uv_tris):
            m = c.mean(0)
            if m[0] <= 0 or any(not part[k][0] <= m[i] <= part[k][1] for i, k in enumerate('xyz') if k in part):
                continue
            uv = (t - np.floor(t.mean(0))) * RES
            lo = np.clip(np.floor(uv.min(0)).astype(int) - 1, 0, RES - 1)
            hi = np.clip(np.ceil(uv.max(0)).astype(int) + 1, 0, RES - 1)
            xs, ys = np.meshgrid(np.arange(lo[0], hi[0] + 1) + 0.5, np.arange(lo[1], hi[1] + 1) + 0.5)
            (ax, ay), (bx, by), (cx, cy) = uv
            area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
            if abs(area) < 1e-9:
                continue
            w1 = ((xs - ax) * (cy - ay) - (cx - ax) * (ys - ay)) / area
            w2 = ((bx - ax) * (ys - ay) - (xs - ax) * (by - ay)) / area
            inside = (w1 >= -0.02) & (w2 >= -0.02) & (w1 + w2 <= 1.02)
            px, py = xs[inside].astype(int), ys[inside].astype(int)
            point = c[0] + w1[inside, None] * (c[1] - c[0]) + w2[inside, None] * (c[2] - c[0])
            face = np.cross(c[1] - c[0], c[2] - c[0])
            face /= np.linalg.norm(face) + 1e-12
            if ahead and face[2] < -0.2:  # a head lamp is seen from ahead
                face = -face
            covered[py, px] = True
            pos[py, px] = point
            nor[py, px] = face
    return covered, pos, nor


def grow(values, covered):
    """Grow the islands a few texels, in place (mip levels and bilinear taps reach past their edges)."""
    filled = covered.copy()
    for _ in range(4):
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            take = np.roll(filled, (dy, dx), (0, 1)) & ~filled
            values[take] = np.roll(values, (dy, dx), (0, 1))[take]
            filled |= take


def bake_light(part, light, placed, uvs):
    """`lampLight`: how much of its bulb each texel of a tail lamp shows, as a grey sheet (see the header)."""
    covered, pos, nor = texels(part, placed, uvs, ahead=False)
    to = np.array(light['bulb'], float) - pos
    d = np.linalg.norm(to, axis=2)
    # The lens spreads the light, so a face turned away from the bulb still shows most of it.
    facing = 0.6 + 0.4 * np.abs((to * nor).sum(2)) / np.maximum(d, 1e-6)
    spot = np.minimum(1, (light['near'] / np.maximum(d, 1e-6)) ** 2) * facing
    fade = np.clip((light['top'] - pos[:, :, 1]) / 0.02, 0, 1)
    level = np.where(covered, light['leak'] + light['fill'] * fade + spot, 0)
    level /= level.max()
    grow(level, covered)
    out = 'public/models/cars/' + light['out']
    Image.fromarray((level ** (1 / 2.2) * 255).round().astype(np.uint8)).save(out, 'PNG', optimize=True)
    print(f'{out}: {covered.sum()} texels lit, mean {level[covered].mean():.2f}')


def main():
    cfg_path, src_path = sys.argv[1], sys.argv[2]
    cfg = json.load(open(cfg_path, encoding='utf-8'))
    ao_cfg = cfg['lampAo']
    g, bins = g2s.load_glb(src_path)
    scale = cfg.get('scale', 1.0)
    offset = np.array(cfg.get('offset', [0, 0, 0]), float)
    skip = set(ao_cfg.get('skip', []))
    placed = [(node, mat, tris * scale + offset) for node, mat, _, tris in g2s.primitives(g, bins)]
    uvs = g2s.primitive_uvs(g, bins)
    light = cfg.get('lampLight')
    for part in cfg['srcParts']['parts']:
        if light and part['material'] == light['part']:
            bake_light(part, light, placed, uvs)
    occluders = np.concatenate([tris for node, mat, tris in placed if mat not in skip and node not in skip])
    for part in cfg['srcParts']['parts']:
        if part['material'] not in ao_cfg['parts']:
            continue
        sheet = 'public/models/cars/' + part['material'].split(':')[2]  # src:<kind>:<file>[:<option>]
        img = Image.open(sheet)
        covered, pos, nor = texels(part, placed, uvs, ahead=True)
        tail = np.zeros((RES, RES), bool)
        # A tail lamp on the same sheet keeps its texels as they are.
        for other in cfg['srcParts']['parts']:
            if other['material'].startswith('src:tail:') and other['material'].split(':')[2] == part['material'].split(':')[2]:
                tail |= texels(other, placed, uvs, ahead=False)[0]
        share = np.ones((RES, RES))
        share[covered] = open_share(pos[covered], nor[covered], occluders)
        grow(share, covered)
        share[tail] = 1
        k = ao_cfg.get('floor', 0.25) + (1 - ao_cfg.get('floor', 0.25)) * share ** ao_cfg.get('power', 1.0)
        mask = Image.fromarray((np.clip(k, 0, 1) * 255).astype(np.uint8)).resize(img.size, Image.BILINEAR)
        mask = np.asarray(mask.filter(ImageFilter.GaussianBlur(1.2)), float) / 255
        rgba = np.asarray(img.convert('RGBA'), float)
        rgba[:, :, :3] *= mask[:, :, None]
        out = Image.fromarray(rgba.round().astype(np.uint8))
        out = out if 'A' in img.getbands() else out.convert('RGB')
        out.quantize(256, method=Image.Quantize.MEDIANCUT if out.mode == 'RGB' else Image.Quantize.FASTOCTREE).save(
            sheet, 'PNG', optimize=True
        )
        print(f'{sheet}: {covered.sum()} texels shaded, open share {share[covered].mean():.2f} mean')


if __name__ == '__main__':
    main()
