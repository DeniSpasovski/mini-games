"""
Builds the Zastava Yugo Rally: the Yugo's own body (shell.py) opened up for wider wheels, with the rally kit on it (kit.py),
written as a parts STL for stl-to-glb.mjs.

    python3 -I scripts/car-model/yugo-rally/build.py [out.stl]
    node scripts/car-model/stl-to-glb.mjs src/games/rally/cars/yugo-rally/model.source.json sources/cars/yugo-rally/parts.stl

Needs numpy, scipy, shapely, mapbox_earcut, scikit-image. The drawing frame has z = 0 at the front axle; the game's z = 0 is the centre of mass,
AXLE_F behind it. The materials and their order are `parts.materials` in model.source.json.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, '..', 'norma-m20-fc')]
import numpy as np  # noqa: E402
from shapely import contains, distance, points  # noqa: E402
from shapely.geometry import Polygon  # noqa: E402

import kit  # noqa: E402
import shell  # noqa: E402

AXLE_F = 0.9  # 58 % of the weight on the front wheels
CONFIG = 'src/games/rally/cars/yugo-rally/model.source.json'


def opened(tris):
    """The painted body without what lies under the flares (their mouths stay) and in the wheels' way."""
    for rear in (False, True):
        ring, _ = kit.flare_outline(rear)
        hub = kit.AXLE_R if rear else 0.0
        poly = Polygon(ring).buffer(-0.012)
        near = lambda t, h=hub: (np.abs(t[..., 0]).max(1) > 0.45) & (np.hypot(t[..., 2] - h, t[..., 1] - kit.HUB_Y).min(1) < 0.42)  # noqa: E731
        tris = shell.refine(tris, 0.03, near)

        def round_hub(p, h=hub):
            side = np.abs(p[:, 0]) - 0.46
            return np.minimum(kit.R_ARCH + 0.004 - np.hypot(p[:, 2] - h, p[:, 1] - kit.HUB_Y), side)

        a = near(tris)
        gone, kept = shell.split(tris[a], round_hub)
        tris = np.concatenate([tris[~a], kept])
        # what the flare covers, cut along its outline; the bumper's ends stand outside the front flare
        c = tris.mean(1)
        (z0, y0), (z1, y1) = ring.min(0), ring.max(0)
        around = (np.abs(c[:, 0]) > 0.6) & (tris[..., 2].max(1) > z0) & (tris[..., 2].min(1) < z1) & (tris[..., 1].max(1) > y0) & (tris[..., 1].min(1) < y1)
        if not rear:
            around &= (np.abs(c[:, 0]) < kit.OUT_F(c[:, 2]) + 0.001) & ~((c[:, 2] > 0.3) & (c[:, 1] > 0.33) & (c[:, 1] < 0.485))

        def beneath(p, poly=poly):
            q = points(p[:, 2], p[:, 1])
            return distance(q, poly.exterior) * np.where(contains(poly, q), 1, -1)

        _, kept = shell.split(tris[around], beneath)
        tris = np.concatenate([tris[~around], kept])
        # old arch lips that would hang in the wheel well
        c = tris.mean(1)
        up = np.clip((c[:, 1] - kit.HUB_Y) / kit.R_ARCH, 0, 1)
        lips = np.hypot(c[:, 2] - hub, c[:, 1] - kit.HUB_Y) < kit.R_ARCH + 0.03 + 0.085 * up**2
        tris = tris[~(lips & (np.abs(c[:, 0]) > 0.45) & (np.abs(c[:, 0]) < 0.8))]
        del gone
    c = tris.mean(1)
    # the front panel under the bumper makes way for the apron and its intercooler
    low = (c[:, 2] > 0.3) & (c[:, 1] < 0.33) & (np.abs(c[:, 0]) < 0.7) & (c[:, 2] < 0.64)
    # the source's lip under the tail lamps cuts straight across the round bumper corner
    y = tris[..., 1]
    chip = (np.abs(c[:, 0]) > 0.6) & (c[:, 2] < -2.58) & (y.min(1) > 0.46) & (y.min(1) < 0.47) & (y.max(1) > 0.48) & (y.max(1) < 0.485)
    return tris[~low & ~chip]


def build():
    names = json.load(open(CONFIG, encoding='utf8'))['parts']['materials']
    parts = shell.parts()
    parts['body'] = shell.close_strip(parts['body'])
    skin = shell.Skin(parts['body'], parts['glass'])
    del parts['lens'], parts['headrim']
    parts['body'] = opened(parts['body'])
    lining = kit.lining(parts['body'])
    parts['body'] = shell.seal(parts['body'])
    out = {m: [t] for m, t in parts.items()}
    out.setdefault('interior', []).extend([lining, kit.bumper_shelf(parts['body'])])
    for m, ts in kit.build(skin).items():
        out.setdefault(m, []).extend(ts)
    tris, part = [], []
    for m, ts in out.items():
        t = np.concatenate([np.asarray(q, np.float32) for q in ts])
        tris.append(t)
        part.append(np.full(len(t), names.index(m), np.uint16))
    tris, part = np.concatenate(tris), np.concatenate(part)
    tris[:, :, 2] += AXLE_F
    return names, tris, part


if __name__ == '__main__':
    from sdfkit import write_stl

    out = sys.argv[1] if len(sys.argv) > 1 else 'sources/cars/yugo-rally/parts.stl'
    names, tris, part = build()
    write_stl(out, tris, part)
    p = tris.reshape(-1, 3)
    print(f'{len(tris)} triangles -> {out}; from {p.min(0).round(3)} to {p.max(0).round(3)}')
    for i, m in enumerate(names):
        print(f'  {m}: {(part == i).sum()}')
