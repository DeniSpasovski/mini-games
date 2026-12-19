"""
DEM mosaic: projected 1 m GeoTIFF tiles (zips of them too, e.g. the Thuringia DGM1) -> one north-up WGS84 GeoTIFF for a
bake config's `dem.file` (bake.py geotiff_sampler).

    python scripts/realmap/dem_mosaic.py <out.tif> <epsg> <cell m> <tile.zip|tile.tif> ...

The tiles are placed by their ModelTiepoint / ModelPixelScale tags (CRS `epsg`, metres), mosaicked, then sampled
bilinearly on a WGS84 grid of about `cell` m. Heights stay as they are (the tiles' own height datum).
"""

import io
import math
import sys
import zipfile

import numpy as np
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import map_coordinates


def tiles(paths):
    for p in paths:
        if p.endswith('.zip'):
            z = zipfile.ZipFile(p)
            for n in z.namelist():
                if n.lower().endswith(('.tif', '.tiff')):
                    yield Image.open(io.BytesIO(z.read(n)))
        else:
            yield Image.open(p)


def main():
    out, epsg, cell, paths = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), sys.argv[4:]
    parts = []
    for im in tiles(paths):
        sx, sy = im.tag_v2[33550][:2]
        tie = im.tag_v2[33922]
        x0, y1 = tie[3] - tie[0] * sx, tie[4] + tie[1] * sy  # outer corner of pixel (0, 0)
        parts.append((x0, y1, sx, sy, np.asarray(im, np.float32)))
    sx, sy = parts[0][2], parts[0][3]
    X0 = min(p[0] for p in parts)
    Y1 = max(p[1] for p in parts)
    X1 = max(p[0] + p[4].shape[1] * sx for p in parts)
    Y0 = min(p[1] - p[4].shape[0] * sy for p in parts)
    cols, rows = round((X1 - X0) / sx), round((Y1 - Y0) / sy)
    a = np.full((rows, cols), np.nan, np.float32)
    for x0, y1, _, _, v in parts:
        i, j = round((x0 - X0) / sx), round((Y1 - y1) / sy)
        a[j : j + v.shape[0], i : i + v.shape[1]] = v
    a[a < -1000] = np.nan
    print(f'  {len(parts)} tiles, {cols} x {rows} px, {np.isnan(a).mean():.2%} empty')
    # the WGS84 box inside the mosaic
    inv = Transformer.from_crs(epsg, 4326, always_xy=True)
    fwd = Transformer.from_crs(4326, epsg, always_xy=True)
    lon, lat = inv.transform([X0, X1, X0, X1], [Y0, Y0, Y1, Y1])
    lon0, lon1 = max(lon[0], lon[2]), min(lon[1], lon[3])
    lat0, lat1 = max(lat[0], lat[1]), min(lat[2], lat[3])
    dy = cell / 111132.0
    dx = cell / (111320.0 * math.cos(math.radians((lat0 + lat1) / 2)))
    nc, nr = int((lon1 - lon0) / dx), int((lat1 - lat0) / dy)
    glon, glat = np.meshgrid(lon0 + (np.arange(nc) + 0.5) * dx, lat1 - (np.arange(nr) + 0.5) * dy)
    ex, ny = fwd.transform(glon, glat)
    # (pixel centres: a's cell (j, i) is centred at X0 + (i + 0.5) sx, Y1 - (j + 0.5) sy)
    ci, cj = (ex - X0) / sx - 0.5, (Y1 - ny) / sy - 0.5
    filled = np.where(np.isnan(a), np.nanmean(a), a)
    g = map_coordinates(filled, [cj, ci], order=1, mode='nearest').astype(np.float32)
    print(f'  WGS84 {nc} x {nr} px of {dx:.2e} x {dy:.2e} deg, heights {np.nanmin(g):.1f} .. {np.nanmax(g):.1f} m')
    im = Image.fromarray(g, mode='F')
    im.save(out, tiffinfo={33550: (dx, dy, 0.0), 33922: (0.0, 0.0, 0.0, lon0, lat1, 0.0)})
    print(f'  -> {out}')


if __name__ == '__main__':
    main()
