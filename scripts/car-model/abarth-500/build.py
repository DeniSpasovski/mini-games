"""
Builds the Abarth 500 rally car: the road car's own body, glass, lamps and front seats (source.py) with the rally kit on it
(rally.py), written as a parts STL for stl-to-glb.mjs.

    python3 -I scripts/car-model/abarth-500/build.py [out.stl]
    node scripts/car-model/stl-to-glb.mjs src/games/rally/cars/abarth-500/model.source.json sources/cars/abarth-500/parts.stl

Needs numpy, scipy, shapely, mapbox_earcut. Source (CC BY 4.0, git-ignored): sources/cars/abarth-500/model/. The materials
and their order are `parts.materials` in model.source.json.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402

import source  # noqa: E402  (puts the shared car-model folders on the path)

import rally  # noqa: E402

CONFIG = 'src/games/rally/cars/abarth-500/model.source.json'


def build():
    names = json.load(open(CONFIG, encoding='utf8'))['parts']['materials']
    parts = source.parts()
    skin = source.Skin(parts['body'], parts['glass'])
    out = {m: [t] for m, t in parts.items()}
    for m, ts in rally.build(skin).items():
        out.setdefault(m, []).extend(ts)
    tris, part = [], []
    for m, ts in out.items():
        t = np.concatenate([np.asarray(q, np.float32) for q in ts])
        tris.append(t)
        part.append(np.full(len(t), names.index(m), np.uint16))
    return names, np.concatenate(tris), np.concatenate(part)


if __name__ == '__main__':
    from sdfkit import write_stl

    path = sys.argv[1] if len(sys.argv) > 1 else 'sources/cars/abarth-500/parts.stl'
    names, tris, part = build()
    write_stl(path, tris, part)
    p = tris.reshape(-1, 3)
    print(f'{len(tris)} triangles -> {path}; from {p.min(0).round(3)} to {p.max(0).round(3)}')
    for i, m in enumerate(names):
        print(f'  {m}: {(part == i).sum()}')
