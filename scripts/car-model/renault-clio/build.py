"""
Builds the Renault Clio: the road car's shell (clio.py) opened up for wider wheels, the Maxi kit on it (maxi_kit.py)
and the Saxo's race interior inside, written as a parts STL for stl-to-glb.mjs.

    python3 -I scripts/car-model/renault-clio/build.py [out.stl]
    node scripts/car-model/stl-to-glb.mjs src/games/rally/cars/renault-clio/model.source.json sources/cars/renault-clio/parts.stl

Needs numpy, scipy, shapely, mapbox_earcut. The sources are not in git (rights not confirmed): see clio.py.
The drawing frame has z = 0 at the front axle; the game's z = 0 is the centre of mass, AXLE_F behind it.
The materials and their order are `parts.materials` in model.source.json.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE]
import numpy as np  # noqa: E402

import clio  # noqa: E402
import maxi_kit  # noqa: E402  (puts the Yugo and Norma helpers on the path)
import shell as cut  # noqa: E402
import gaps  # noqa: E402
import lamps  # noqa: E402

FLOOR = 0.18  # metres; the sills end at maxi_kit.LOW
AXLE_F = 0.99  # 60 % of the weight on the front wheels
CONFIG = 'src/games/rally/cars/renault-clio/model.source.json'


def inside(tris, skin):
    """The cabin's part within the shell: triangles across the border are cut ever smaller, or its panels end in shards."""
    kept = []
    for step in range(4):
        ok = fits(tris, skin)
        kept.append(tris[ok])
        rest = tris[~ok]
        cross = np.array([fits(np.repeat(rest[:, i : i + 1], 3, 1), skin) for i in range(3)]).any(0) if len(rest) else np.zeros(0, bool)
        rest = rest[cross]
        if step == 3 or not len(rest):
            break
        a, b, c = np.moveaxis(rest, 1, 0)
        ab, bc, ca = (a + b) / 2, (b + c) / 2, (c + a) / 2
        tris = np.concatenate([np.stack(q, 1) for q in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca))])
    return np.concatenate(kept)


def fits(tris, skin):
    c = tris.mean(1)
    x = np.abs(c[:, 0])
    out = (c[:, 2] < -2.93) | (c[:, 2] > -0.2)
    # by every corner: a triangle with its middle inside can still stand out through a pillar
    v = tris.reshape(-1, 3)
    margin = np.where((v[:, 2] < -2.35) & (v[:, 1] > 0.9), 0.055, 0.014)  # the roof pillars lean in at the hatch
    out |= ((v[:, 1] > 0.3) & (np.abs(v[:, 0]) > skin.x(v[:, 2], v[:, 1]) - margin)).reshape(-1, 3).any(1)
    out |= ((v[:, 1] > 0.75) & (v[:, 1] > skin.y(v[:, 0], v[:, 2]) - 0.012)).reshape(-1, 3).any(1)
    out |= x > 0.775
    out |= ((v[:, 2] < -2.62) & (v[:, 1] < 1.1)).reshape(-1, 3).any(1)  # the kit's bulkhead ends it there
    in_well = (np.hypot(v[:, 2] - maxi_kit.AXLE_R, v[:, 1] - maxi_kit.HUB_Y) < maxi_kit.R_ARCH + 0.06) & (np.abs(v[:, 0]) > 0.44)
    out |= in_well.reshape(-1, 3).any(1)  # the tub's own arches and struts would show round the wheel
    out |= tris[..., 1].min(1) < 0.175  # nothing under the floor
    return ~out


def raised(tris):
    """The road car's floor and sill folds between the wheels, lifted above the kit's lower edge: a rally car's flat guard."""
    tris = tris.copy()
    y, z = tris[..., 1], tris[..., 2]
    y[(y < FLOOR) & (z < -0.33) & (z > -2.12)] = FLOOR
    return tris


def smooth_gap(tris):
    """Without the shell's ragged strip between the quarter panel and the tail lamp: the kit's own runs there."""
    c = np.abs(tris.mean(1))
    return tris[~((c[:, 0] > 0.72) & (c[:, 1] > 0.54) & (c[:, 1] < 0.709) & (c[:, 2] > 2.77) & (c[:, 2] < 2.83) & (tris[..., 2].mean(1) < 0))]


def build():
    names = json.load(open(CONFIG, encoding='utf8'))['parts']['materials']
    src = clio.shell()
    skin = maxi_kit.Skin(src['body'], src['glass'], src['lens'])
    # the hatch's own glass frame (it runs 65 mm inside the hatch's edge) and what the kit covers keep their edges
    frame = lambda y: np.interp(y, [0.8, 0.86, 0.95, 1.07, 1.16, 1.25], [-2.44, -2.8, -2.735, -2.637, -2.557, -2.48])  # noqa: E731
    shut, dark = gaps.darkened(src['body'], src['lens'], skip=lambda p: ((p[:, 2] < frame(p[:, 1])) & (np.abs(p[:, 0]) < 0.6)) | (p[:, 1] < 0.24))
    cut_away = lambda t, inset=0.005: maxi_kit.without_rear_bumper(maxi_kit.without_bumper(maxi_kit.opened(t, inset)))  # noqa: E731
    body = raised(cut_away(shut))
    trim = maxi_kit.without_rear_bumper(maxi_kit.without_bumper(maxi_kit.opened(src['trim'])))
    c = trim.mean(1)
    trim = trim[~((np.abs(c[:, 0]) > 0.39) & (c[:, 1] < 0.545) & (c[:, 2] > 0.42))]  # under the lamps runs the kit's painted strip
    u = src['under']
    under = u[~((u[..., 2].min(1) > 0.36) & (u[..., 1].max(1) > 0.215) & (u[..., 1].mean(1) < 0.52))]  # the plate behind the road car's intakes
    # the panels' edges turned in beside a lamp lie in the dark of the gap
    n = np.cross(body[:, 1] - body[:, 0], body[:, 2] - body[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    c = np.abs(body.mean(1))
    beside = (c[:, 0] > 0.38) & (c[:, 0] < 0.412) & (c[:, 1] > 0.536) & (c[:, 1] < 0.66) & (body[..., 2].mean(1) > 0.45) & (n[:, 0] * np.sign(body[..., 0].mean(1)) > 0.45)
    above = (c[:, 0] > 0.4) & (c[:, 0] < 0.765) & (c[:, 1] > 0.7) & (c[:, 1] < 0.728) & (body[..., 2].mean(1) < -2.76) & (n[:, 1] < -0.45)
    edges, body = body[beside | above], body[~(beside | above)]
    out = {
        'body': [body, maxi_kit.without_rear_bumper(src['plate'])],
        'glass': [src['glass']],
        'trim': [raised(trim), raised(under), smooth_gap(maxi_kit.sunk(cut_away(dark, 0.0005))), smooth_gap(edges)],
        'gloss': [src['exhaust'][src['exhaust'][..., 2].min(1) > -2.85]],  # its end is the kit's wider pipe
        'interior': [maxi_kit.lining(body)],
    }
    for m, t in clio.cabin().items():
        t = inside(t, skin)
        out.setdefault('cabinsatin' if m == 'satin' else m, []).append(t)  # (thinned more than the kit's)
    for m, ts in maxi_kit.build(skin, src).items():
        out.setdefault(m, []).extend(ts)
    tris, part = [], []
    for m, ts in out.items():
        t = np.concatenate([np.asarray(q, np.float32) for q in ts])
        if m in ('body', 'trim', 'cabinsatin', 'cagedark'):
            t = lamps.cleared(t, src, m == 'body').astype(np.float32)
        tris.append(t)
        part.append(np.full(len(t), names.index(m), np.uint16))
    tris, part = np.concatenate(tris), np.concatenate(part)
    tris[:, :, 2] += AXLE_F
    return names, tris, part


if __name__ == '__main__':
    from sdfkit import write_stl

    out = sys.argv[1] if len(sys.argv) > 1 else 'sources/cars/renault-clio/parts.stl'
    names, tris, part = build()
    write_stl(out, tris, part)
    p = tris.reshape(-1, 3)
    print(f'{len(tris)} triangles -> {out}; from {p.min(0).round(3)} to {p.max(0).round(3)}')
    for i, m in enumerate(names):
        print(f'  {m}: {(part == i).sum()}')
