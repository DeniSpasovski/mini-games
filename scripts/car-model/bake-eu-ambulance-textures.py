"""Texture atlas of the European ambulance: the model's own textures, the agency lettering and maker's name taken off.

    python scripts/car-model/bake-eu-ambulance-textures.py <dir>

<dir> holds the extractor output (see bake-eu-ambulance.mjs: eu.json and eu_<i>.png). Writes <dir>/atlas.jpg and
<dir>/atlas.json (`tiles`: per material its `rect` in uv, v down like glTF; the source uv 0..1 covers it). Edits to the
model's textures (generic lettering only, as everywhere in the game): "AMBULANȚA" becomes "AMBULANCE", the Romanian
crew line "EMERGENCY MEDICAL SERVICE", the agency ring round the Star of Life, the purchase note, the plate marks and
the maker's name are painted out. The clear glass and lamp covers are laid over a dark backing (the game draws them
opaque). Needs a bold sans font (Liberation Sans Bold or DejaVu Sans Bold).
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as ndi

D = sys.argv[1]
W, H = 2048, 1024
GUTTER = 8

vehicle = json.load(open(os.path.join(D, 'eu.json')))[0]
image_of = {m['mat']: m['img'] for m in vehicle['mesh']}
FONT = next(
    f
    for f in (
        '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        'C:/Windows/Fonts/arialbd.ttf',
    )
    if os.path.exists(f)
)


def source(mat):
    return Image.open(os.path.join(D, f"eu_{image_of[mat]}.png")).convert('RGBA')


# ---- lettering -----------------------------------------------------------------------------------------------------
# The body texture is mirrored (its uvs are), except the word on the bonnet, which is mirrored writing on the real van.
# `op` turns a box of the texture upright, `back` turns it back.
T = Image.Transpose
FRAMES = {
    'left_up': (T.TRANSVERSE, T.TRANSVERSE),  # reads bottom to top, letter tops to the right (mirrored)
    'left_down': (T.TRANSPOSE, T.TRANSPOSE),  # reads top to bottom, letter tops to the left (mirrored)
    'bonnet': (T.ROTATE_270, T.ROTATE_90),  # reads bottom to top, letter tops to the left
    'flat': (T.FLIP_LEFT_RIGHT, T.FLIP_LEFT_RIGHT),  # reads right to left (mirrored)
}


def inked(rgb, ink):
    """Pixels of a box that carry lettering of the colour `ink` ('orange' or 'blue'), antialiasing included."""
    a = rgb.astype(int)
    if ink == 'orange':
        return (a[..., 0] - a[..., 2] > 40)
    return (a[..., 2] - a[..., 0] > 30)


def paper(rgb, mask):
    clear = rgb[~ndi.binary_dilation(mask, iterations=2)]
    return np.median(clear[clear.sum(1) > 600], axis=0).astype(np.uint8)


def cover(rgb, mask):
    """The pixels to paint over to remove the lettering `mask`: its rim too, but never an orange stripe beside it."""
    a = rgb.astype(int)
    stripe = (a[..., 0] - a[..., 2] > 90) & ~mask
    return ndi.binary_dilation(mask, iterations=2) & ~stripe


def erase(img, box, ink):
    rgb = np.array(img.crop(box))
    mask = inked(rgb, ink)
    if mask.any():
        rgb[cover(rgb, mask)] = paper(rgb, mask)
        img.paste(Image.fromarray(rgb), box[:2])


def rewrite(img, box, ink, frame, text, down=0):
    """Replace the word in `box` by `text`: same length, colour, cap height and slope of the baseline."""
    op, back = FRAMES[frame]
    crop = img.crop(box).transpose(op)
    rgb = np.array(crop)
    mask = inked(rgb, ink)
    xs = np.nonzero(mask)[1]
    x0, x1 = xs.min(), xs.max() + 1
    strong = rgb[mask]
    depth = strong[:, 0].astype(int) - strong[:, 2] if ink == 'orange' else strong[:, 2].astype(int) - strong[:, 0]
    colour = tuple(int(v) for v in np.median(strong[depth >= np.percentile(depth, 60)], axis=0))
    # The baseline: a line through the lowest inked pixel of every column, commas and gaps left out.
    cols = np.arange(x0, x1)[mask[:, x0:x1].any(0)]
    feet = np.array([np.nonzero(mask[:, c])[0].max() for c in cols], float)
    use = np.ones(len(cols), bool)
    for _ in range(4):
        slope, at = np.polyfit(cols[use], feet[use], 1)
        use = np.abs(feet - (slope * cols + at)) < 2.0
    # Cap height: how far the letters reach above that line (a comma below it does not count).
    heads = np.array([np.nonzero(mask[:, c])[0].min() for c in cols], float)
    cap_px = np.percentile(slope * cols + at - heads, 85) + 1
    rgb[cover(rgb, mask)] = paper(rgb, mask)

    # Drawn level at 4x and shrunk, so small letters stay even.
    k = 4
    font = ImageFont.truetype(FONT, 100)
    cap = -font.getbbox('H', anchor='ls')[1]
    size = 100 * cap_px * k / cap
    font = ImageFont.truetype(FONT, round(size))
    widths = [font.getlength(c) for c in text]
    total = (x1 - x0) * k
    gap = (total - sum(widths)) / (len(text) - 1)
    squeeze = 1.0
    if gap < 0.04 * size:
        # (narrow the letters instead of letting them touch)
        gap = 0.06 * size
        squeeze = (total - gap * (len(text) - 1)) / sum(widths)
    height = rgb.shape[0] * k
    word = Image.new('L', (rgb.shape[1] * k, height), 0)
    x = x0 * k
    for c, w in zip(text, widths):
        glyph = Image.new('L', (max(1, round(w)) + 8 * k, height), 0)
        ImageDraw.Draw(glyph).text((4 * k, (slope * x0 + at + 1 + down) * k), c, font=font, fill=255, anchor='ls')
        glyph = glyph.resize((max(1, round(glyph.width * squeeze)), height), Image.LANCZOS)
        word.paste(255, (round(x - 4 * k * squeeze), 0), glyph)
        x += w * squeeze + gap
    # Sheared onto the old baseline (the first letter stays put).
    word = word.transform(word.size, Image.Transform.AFFINE, (1, 0, 0, -slope, 1, slope * x0 * k), Image.BICUBIC)
    alpha = np.asarray(word.resize((rgb.shape[1], rgb.shape[0]), Image.LANCZOS), float)[..., None] / 255
    out = (rgb * (1 - alpha) + np.array(colour) * alpha).round().astype(np.uint8)
    img.paste(Image.fromarray(out).transpose(back), box[:2])


def drop_ring(rgb, box):
    """Paint out the letters round a Star of Life: every blue blob of the box but the largest (the star)."""
    x0, y0, x1, y1 = box
    a = rgb[y0:y1, x0:x1]
    mask = inked(a, 'blue')
    labels, n = ndi.label(mask)
    if n < 2:
        return
    star = 1 + int(np.argmax(ndi.sum(mask, labels, range(1, n + 1))))
    keep = ndi.binary_dilation(ndi.binary_fill_holes(labels == star), iterations=1)
    ring = ndi.binary_dilation(mask & (labels != star), iterations=2) & ~keep
    near = ndi.distance_transform_edt(ndi.binary_dilation(mask, iterations=3), return_indices=True)[1]
    a[ring] = a[near[0], near[1]][ring]


body = source('Body').convert('RGB')
for box, frame in (
    ((33, 150, 85, 400), 'left_up'),
    ((285, 150, 324, 400), 'left_down'),
    ((885, 470, 920, 620), 'left_up'),
    ((845, 690, 885, 890), 'bonnet'),
):
    rewrite(body, box, 'orange', frame, 'AMBULANCE')
# (the second side's line sits 1.5 px lower, clear of its stripe)
for box, down in (((635, 260, 680, 500), 0), ((275, 570, 310, 790), 1.5)):
    rewrite(body, box, 'blue', 'left_up', 'EMERGENCY MEDICAL SERVICE', down)
# The rear doors' line is cut over two pieces of the texture (inside the A): "EMERGENCY MEDICA" + "AL SERVICE".
rewrite(body, (630, 930, 760, 965), 'blue', 'flat', 'EMERGENCY MEDICA')
# (the door edge shows only a sliver of that first A: painted out, the second piece has the whole letter)
left = np.array(body.crop((630, 930, 760, 965)))
inkcols = np.nonzero(inked(left, 'blue').any(0))[0]
gap = next(c for c in range(inkcols[0], inkcols[-1]) if c not in inkcols)
erase(body, (630, 930, 630 + gap, 965), 'blue')
rewrite(body, (900, 915, 925, 1024), 'blue', 'left_up', 'AL SERVICE')
for box in (
    (415, 500, 520, 540),
    (130, 630, 235, 670),
    (925, 915, 962, 1024),
    (800, 220, 835, 270),
    (935, 370, 960, 412),
    (730, 840, 770, 862),
):
    erase(body, box, 'blue')
erase(body, (322, 340, 331, 354), 'orange')  # the tip of the comma under the old T
rgb = np.array(body)
# The maker's small emblem printed on the bonnet, above the grille.
badge = rgb[778:803, 894:919]
badge[:] = np.median(rgb[760:778, 894:919].reshape(-1, 3), axis=0)
for box in ((715, 55, 785, 125), (732, 278, 805, 358), (868, 278, 940, 358)):
    drop_ring(rgb, box)
body = Image.fromarray(rgb)
body.save(os.path.join(D, 'body_edit.png'))

# The maker's name printed on the rear door trim (the only light marks in the top right corner of the plastic).
plastic = np.array(source('Plastic').convert('RGB'))
corner = plastic[0:200, 880:1024]
light = ndi.binary_dilation(corner.mean(2) > 70, iterations=3)
corner[light] = np.median(corner[~light], axis=0)
plastic = Image.fromarray(plastic)

# The tyre maker's lettering on the sidewall: flattened to the rubber's own tone, the tread strip (middle) kept.
tyre = np.array(source('tire').convert('RGB'))
tread = np.zeros(tyre.shape[:2], bool)
tread[190:820, 385:620] = True
tyre[~tread] = np.median(tyre[~tread], axis=0)
tyre = Image.fromarray(tyre)


def over(img, backing):
    a = np.array(img, float)
    k = a[..., 3:4] / 255
    return Image.fromarray((a[..., :3] * k + np.array(backing) * (1 - k)).round().astype(np.uint8))


# The ring round the star on the rear window: everything about the star back to the bare glass.
glass = np.array(source('glass'))
s = glass.shape[0] / 1024
x0, y0, x1, y1 = (int(v * s) for v in (150, 790, 360, 965))
patch = glass[y0:y1, x0:x1]
labels, n = ndi.label((patch[..., 2].astype(int) - patch[..., 0] > 40))
star = 1 + int(np.argmax(ndi.sum(labels > 0, labels, range(1, n + 1))))
keep = ndi.binary_dilation(ndi.binary_fill_holes(labels == star), iterations=1)
patch[~keep] = glass[int(500 * s), int(100 * s)]
glass = over(Image.fromarray(glass), (44, 50, 58))


def flat(c):
    return Image.new('RGB', (8, 8), c)


def mean_of(mat):
    a = np.asarray(source(mat).convert('RGB')).reshape(-1, 3)
    return tuple(int(v) for v in np.median(a, axis=0))


# material: (picture, x, y, size) of its tile.
TILES = {
    'Body': (body, 0, 0, 1008),
    'glass': (glass, 1024, 0, 496),
    'Plastic': (plastic, 1536, 0, 240),
    'tire': (tyre, 1792, 0, 240),
    'Chrome_Matte': (source('Chrome_Matte').convert('RGB'), 1536, 256, 240),
    'Chrome': (source('Chrome').convert('RGB'), 1792, 256, 240),
    'Plastic_white_griofar': (source('Plastic_white_griofar').convert('RGB'), 1536, 512, 240),
    'rubber_exterior': (source('rubber_exterior').convert('RGB'), 1792, 512, 112),
    'tailights': (over(source('tailights'), (170, 10, 10)), 1920, 512, 112),
    'v_interior': (source('v_interior').convert('RGB'), 1024, 512, 240),
    'v_interior_simple': (source('v_interior_simple').convert('RGB'), 1280, 512, 112),
}
FLATS = {
    'underside_and_shades': mean_of('underside_and_shades'),
    'Glass_inside_black': mean_of('Glass_inside_black'),
    'Chrome_red': (205, 14, 14),
    'Fake_tails': mean_of('Fake_tails'),
    # The beacons' blue covers and the black work lights, as the clear material looks over its inside.
    'glass_girofar0': (28, 44, 196),
    'Glass_girofar2': (28, 44, 196),
    'Glass_top_lights': (14, 16, 22),
}

colour = np.zeros((H, W, 3), np.uint8)
tiles = {}


def put(key, img, x, y, size):
    g = GUTTER
    arr = np.asarray(img.resize((size, size), Image.LANCZOS))
    colour[y : y + size + 2 * g, x : x + size + 2 * g] = np.pad(arr, ((g, g), (g, g), (0, 0)), mode='edge')
    tiles[key] = dict(rect=[(x + g) / W, (y + g) / H, (x + g + size) / W, (y + g + size) / H])


for key, (img, x, y, size) in TILES.items():
    put(key, img, x, y, size)
for i, (key, c) in enumerate(FLATS.items()):
    put(key, flat(c), 1024 + i * 64, 768, 32)
tiles['glass.22'] = tiles['glass']

Image.fromarray(colour).save(os.path.join(D, 'atlas.jpg'), quality=90, optimize=True, subsampling=0)
json.dump(dict(tiles=tiles), open(os.path.join(D, 'atlas.json'), 'w'), indent=1)
print('atlas.jpg', os.path.getsize(os.path.join(D, 'atlas.jpg')) // 1024, 'KB')
