"""
Dim the pale wood (stems and twigs) of the rally trees' photo leaf atlases (src/games/rally/trees/leaves/<style>.webp).

  python -I scripts/trees/dim-leaf-stems.py [style ...]       (default: STYLES; run after scripts/trees/bake-leaves.py)

The pack textures draw their stems pale grey-pink, brighter than the leaves, and a sprite tints the whole atlas with its
palette colour: in autumn they glowed gold next to the near black wood of the real branches. A stem texel (wood in
pale: brighter than the style's leaves, red not under green) keeps its hue at STEM_LUM of the
leaves' median luminance and loses STEM_SAT of its colour. Safe to run twice: a dimmed stem is no longer pale.
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'games', 'rally', 'trees', 'leaves')
# Styles whose pack texture has pale stems; serrate / small have dark ones, lobed (oak) pale leaves, pine needles.
STYLES = ['ovate', 'round', 'palmate']
ALPHA_TEST = 0.5
# A stem is this much brighter than the leaves' median (sRGB luminance).
PALE = 1.12
STEM_LUM = 0.5
STEM_SAT = 0.5


def lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


LUM = np.array([0.2126, 0.7152, 0.0722])


def dim(style):
    path = os.path.join(ROOT, f'{style}.webp')
    img = np.array(Image.open(path).convert('RGBA')).astype(np.float64) / 255
    rgb, a = img[..., :3], img[..., 3]
    solid = a >= ALPHA_TEST
    lum = rgb @ LUM
    median = np.median(lum[solid])
    stem = solid & (lum > median * PALE) & (rgb[..., 0] >= rgb[..., 1])
    # The texels round a stem (its anti-aliased rim) go with it; a soft edge keeps no halo.
    soft = np.clip(ndimage.gaussian_filter(ndimage.binary_dilation(stem, iterations=1).astype(np.float64), 0.7), 0, 1)
    soft = np.where(solid | (soft > 0), soft, 0) * (rgb[..., 0] >= rgb[..., 1] * 0.98)
    l = lin(rgb)
    target = STEM_LUM * (lin(np.full(3, median)) @ LUM)
    grey = (l @ LUM)[..., None]
    toned = grey + (l - grey) * (1 - STEM_SAT)
    toned = toned * (target / np.maximum(toned @ LUM, 1e-6))[..., None]
    out = srgb(l + (toned - l) * soft[..., None])
    img[..., :3] = out
    Image.fromarray(np.round(img * 255).astype(np.uint8), 'RGBA').save(path, quality=92, method=6, alpha_quality=100)
    print(f'{style}: median {median:.3f}, {stem.sum() / solid.sum():.1%} of the opaque texels dimmed')


if __name__ == '__main__':
    for s in sys.argv[1:] or STYLES:
        dim(s)
