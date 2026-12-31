"""Texture atlas of the old farm tractor: the model's own colour images with their shading baked in, its sheet metal painted red.

    python scripts/car-model/bake-old-tractor-textures.py <dir>

<dir> holds the extractor outputs of the GLB (street-pack-extract.py <glb> <dir>/trk.json --images <dir>/trk; see
bake-old-tractor.mjs). Writes <dir>/old-tractor.jpg and <dir>/old-tractor-atlas.json: `tiles` (per source image the
rect it fills, uv with v down like glTF) and `swatches` (per mesh of the model the uv of a flat cell in its mean colour,
for the small parts that are drawn without their texture).
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

D = sys.argv[1]
SIZE = (1536, 1024)
TILE = 512
# source image: its occlusion image, its place in the 3 x 2 grid of tiles (the sixth holds the swatches)
IMAGES = {0: (1, 0, 0), 3: (4, 1, 0), 6: (7, 2, 0), 9: (10, 0, 1), 12: (13, 1, 1)}
SWATCH_AT = (2 * TILE, TILE)
CELL = 32
# Meshes painted red (hood and grille shell, mudguards, grille slats, dash panel), with the light and dark of the source's grey.
PAINT = [68, 71, 108, 140]
RED = np.array([128, 30, 23], float)
GREY = 146.0
# The bare castings and rims, dulled from the source's clean grey.
DULL = np.array([0.8, 0.77, 0.72])
# The lamps: glass drawn as a pale lens.
LENS = (206, 210, 208)

vehicle = json.load(open(os.path.join(D, 'trk.json')))[0]
atlas = np.zeros((SIZE[1], SIZE[0], 3), np.uint8)
tiles, shaded = {}, {}
for i, (ao, gx, gy) in IMAGES.items():
    rgb = np.asarray(Image.open(os.path.join(D, f'trk_{i}.png')).convert('RGB')).astype(float)
    h, w = rgb.shape[:2]
    mask = Image.new('L', (w, h), 0)
    draw = ImageDraw.Draw(mask)
    for k in PAINT:
        m = vehicle['mesh'][k]
        if m['img'] != i:
            continue
        uv = np.array(m['uv']) * [w, h]
        for tri in np.array(m['idx']).reshape(-1, 3):
            draw.polygon([tuple(uv[v]) for v in tri], fill=255, outline=255)
    a = np.asarray(mask.filter(ImageFilter.MaxFilter(3))).astype(float)[..., None] / 255
    # (dark things inside the painted charts, such as the gauges, keep their colour)
    a = a * (rgb.mean(2, keepdims=True) > 105)
    rgb = rgb * DULL * (1 - a) + np.minimum(RED * (rgb.mean(2, keepdims=True) / GREY) ** 1.6, 255) * a
    occ = np.asarray(Image.open(os.path.join(D, f'trk_{ao}.png')).convert('RGB').resize((w, h)))[..., :1] / 255
    rgb = np.clip(rgb * (0.45 + 0.55 * occ), 0, 255).astype(np.uint8)
    shaded[i] = rgb
    atlas[gy * TILE:(gy + 1) * TILE, gx * TILE:(gx + 1) * TILE] = np.asarray(
        Image.fromarray(rgb).resize((TILE, TILE), Image.LANCZOS))
    half = 0.5 / TILE
    tiles[i] = [
        (gx + half) * TILE / SIZE[0], (gy + half) * TILE / SIZE[1],
        (gx + 1 - half) * TILE / SIZE[0], (gy + 1 - half) * TILE / SIZE[1],
    ]

swatches = []
for k, m in enumerate(vehicle['mesh']):
    if m['img'] in shaded:
        img = shaded[m['img']]
        uv = np.array(m['uv'])[np.array(m['idx']).reshape(-1, 3)].mean(1)
        x = np.clip((uv[:, 0] * img.shape[1]).astype(int), 0, img.shape[1] - 1)
        y = np.clip((uv[:, 1] * img.shape[0]).astype(int), 0, img.shape[0] - 1)
        col = img[y, x].mean(0)
    else:
        col = LENS
    x, y = SWATCH_AT[0] + (k % 16) * CELL, SWATCH_AT[1] + (k // 16) * CELL
    atlas[y:y + CELL, x:x + CELL] = col
    swatches.append([(x + CELL / 2) / SIZE[0], (y + CELL / 2) / SIZE[1]])

path = os.path.join(D, 'old-tractor.jpg')
Image.fromarray(atlas).save(path, quality=88, optimize=True)
json.dump(dict(tiles=tiles, swatches=swatches), open(os.path.join(D, 'old-tractor-atlas.json'), 'w'))
print(SIZE, os.path.getsize(path) // 1024, 'KB')
