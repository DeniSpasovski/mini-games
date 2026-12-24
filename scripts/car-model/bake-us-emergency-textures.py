"""Texture atlas of the US police car and ambulance: the pack's own body textures, lamp sheet and lettering decals.

    python scripts/car-model/bake-us-emergency-textures.py <dir>

<dir> holds the extractor output (see bake-us-emergency.mjs: us.json and us_<i>.png). Writes <dir>/atlas.jpg (colour),
<dir>/mask.png (opacity: white, except round the letters of the decal sheets) and <dir>/atlas.json (`tiles`: per
"<vehicle>:<role>" its `rect` in uv, v down like glTF, and the source uv range `lo` / `hi` the tile covers). The body
(glass included: the pack's glass images are copies of the body's) and lamp textures keep their texels; a decal sheet
is cut to the part the model draws, its colours spread into the clear texels so no dark rim shows round the letters.
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

D = sys.argv[1]
ATLAS = 2048
GUTTER = 8
# Body and lamp images are shrunk by their gutters only, so four tiles fill the atlas.
TILE = ATLAS // 2 - 2 * GUTTER
# Decal sheets share the last quarter at this scale of their source texels.
DECAL_SCALE = 0.72

vehicles = {v['name'].split('_')[0]: v for v in json.load(open(os.path.join(D, 'us.json')))}
colour = np.zeros((ATLAS, ATLAS, 3), np.uint8)
mask = np.full((ATLAS, ATLAS), 255, np.uint8)
tiles = {}


def prims(vehicle, role):
    out = []
    for m in vehicles[vehicle]['mesh']:
        mat = m['mat']
        r = 'decal' if 'decal' in mat else 'optics' if 'optics' in mat else 'body'
        if r == role:
            out.append(m)
    return out


def put(key, img, x, y, lo=(0, 0), hi=(1, 1), alpha=None):
    g = GUTTER
    arr = np.asarray(img)
    h, w = arr.shape[:2]
    colour[y:y + h + 2 * g, x:x + w + 2 * g] = np.pad(arr, ((g, g), (g, g), (0, 0)), mode='edge')
    if alpha is not None:
        mask[y:y + h + 2 * g, x:x + w + 2 * g] = np.pad(np.asarray(alpha), g, mode='edge')
    tiles[key] = dict(
        rect=[round(v / ATLAS, 6) for v in (x + g, y + g, x + g + w, y + g + h)],
        lo=[float(v) for v in lo],
        hi=[float(v) for v in hi],
    )


def source(i):
    return Image.open(os.path.join(D, f'us_{i}.png'))


def whole(i):
    return source(i).convert('RGB').resize((TILE, TILE), Image.LANCZOS)


half = ATLAS // 2
police_body = prims('police', 'body')[0]['img']
amb_body = prims('ambulance', 'body')[0]['img']
optics = prims('police', 'optics')[0]['img']
assert optics == prims('ambulance', 'optics')[0]['img']
# The glass must be drawn from the same texels as the body it is mapped into.
for v, body in (('police', police_body), ('ambulance', amb_body)):
    ref = np.asarray(source(body).convert('RGB'))
    for m in prims(v, 'body'):
        assert np.array_equal(ref, np.asarray(source(m['img']).convert('RGB'))), (v, m['node'], m['img'])
put('police:body', whole(police_body), 0, 0)
put('ambulance:body', whole(amb_body), half, 0)
put('police:optics', whole(optics), 0, half)
tiles['ambulance:optics'] = tiles['police:optics']

y = half
for v in ('police', 'ambulance'):
    m = prims(v, 'decal')[0]
    img = np.asarray(source(m['img']).convert('RGBA'))
    h, w = img.shape[:2]
    uv = np.concatenate([np.array(p['uv']) for p in prims(v, 'decal')])
    x0, y0 = np.clip(np.floor(uv.min(0) * (w, h)).astype(int) - 2, 0, None)
    x1, y1 = np.minimum(np.ceil(uv.max(0) * (w, h)).astype(int) + 2, (w, h))
    crop = img[y0:y1, x0:x1]
    _, near = ndi.distance_transform_edt(crop[..., 3] < 128, return_indices=True)
    rgb = Image.fromarray(crop[..., :3][near[0], near[1]])
    a = Image.fromarray(crop[..., 3])
    size = (round((x1 - x0) * DECAL_SCALE), round((y1 - y0) * DECAL_SCALE))
    put(f'{v}:decal', rgb.resize(size, Image.LANCZOS), half, y, (x0 / w, y0 / h), (x1 / w, y1 / h), a.resize(size, Image.LANCZOS))
    y += size[1] + 2 * GUTTER
    assert y <= ATLAS, 'decals do not fit'

Image.fromarray(colour).save(os.path.join(D, 'atlas.jpg'), quality=90, optimize=True, subsampling=0)
Image.fromarray(mask).save(os.path.join(D, 'mask.png'), optimize=True)
json.dump(dict(atlas=ATLAS, tiles=tiles), open(os.path.join(D, 'atlas.json'), 'w'), indent=1)
print('atlas.jpg', os.path.getsize(os.path.join(D, 'atlas.jpg')) // 1024, 'KB; mask.png', os.path.getsize(os.path.join(D, 'mask.png')) // 1024, 'KB')
