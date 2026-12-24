"""
Bake The Jackie's paving (engine/paving/nyc/*.webp) from ambientCG (CC0) scans: street and parkway asphalt, sidewalk
flags, worn road paint, zebra crossing, and the atlas of street wear (repair patches, manhole, utility hatch, potholes,
spalls) that world/v2/mesh-wear.ts lays on the roads.

usage: python3 -I scripts/asphalt/bake-ambientcg.py [dir with <id>/<id>_1K-JPG_<map>.jpg] [out dir]

The default input is sources/textures/ambientcg/ (git-ignored). Each id is the "1K-JPG" zip of
https://ambientcg.com/view?id=<id> unpacked into its own folder:
Asphalt023L Asphalt033 Road009B Road009C AsphaltDamageSet001 AsphaltDamageSet002 RoadLines007 ManholeCover007
ManholeCover009 Concrete047A
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'sources', 'textures', 'ambientcg')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'src', 'games', 'rally', 'engine', 'paving', 'nyc')
LUMA = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
rng = np.random.default_rng(2024)


def load(pid, kind='Color', size=None, mode='RGB'):
    path = os.path.join(SRC, pid, f'{pid}_1K-JPG_{kind}.jpg')
    if not os.path.exists(path):
        raise SystemExit(f'missing {path}')
    im = Image.open(path).convert(mode)
    if size:
        im = im.resize(size, Image.LANCZOS)
    return np.asarray(im, dtype=np.float32)


def blur(a, radius):
    """Gaussian blur of a 2D array, wrapping round the tile edges."""
    r = int(np.ceil(radius * 2.5))
    im = Image.fromarray(np.pad(a, r, mode='wrap').clip(0, 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32)[r:-r, r:-r]


def noise(w, h, cells):
    """Smooth tileable value noise 0..1."""
    g = rng.random((cells, cells)).astype(np.float32)
    g = np.pad(g, ((0, 1), (0, 1)), mode='wrap')
    ys = np.arange(h) * cells / h
    xs = np.arange(w) * cells / w
    iy, ix = ys.astype(int), xs.astype(int)
    fy, fx = ys - iy, xs - ix
    fy, fx = (fy * fy * (3 - 2 * fy))[:, None], (fx * fx * (3 - 2 * fx))[None, :]
    a, b = g[iy][:, ix], g[iy][:, ix + 1]
    c, d = g[iy + 1][:, ix], g[iy + 1][:, ix + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def aggregate(pid, size, scan_px):
    """A scan's grain over a `size` px tile at `scan_px` per scan copy: three turned, shifted copies blended by a soft
    random mask so the scan's own period does not show; returned as its luminance over its local mean."""
    scan = load(pid, size=(scan_px, scan_px)) @ LUMA
    layers = []
    for k in range(3):
        turned = np.rot90(scan, k)
        reps = size // scan_px + 2
        big = np.tile(turned, (reps, reps))
        oy, ox = rng.integers(0, scan_px, 2)
        layers.append(big[oy:oy + size, ox:ox + size])
    w = np.stack([noise(size, size, 7) for _ in range(3)])
    w = np.exp(9 * w)
    w /= w.sum(0)
    lum = sum(w[k] * layers[k] for k in range(3))
    return lum / np.maximum(blur(lum, 24), 1)


def road_wear(size):
    """Road009B's worn surface (sealed seams, cracks, faded spots) as a gain around 1; its painted centre line is
    covered with the asphalt beside it."""
    lum = load('Road009B', size=(size, size)) @ LUMA
    rgb = load('Road009B', size=(size, size))
    s = size / 1024
    a, b, f = int(470 * s), int(556 * s), int(24 * s)
    patch = np.roll(lum, int(190 * s), axis=1)
    mask = np.zeros((size, size), np.float32)
    mask[:, a:b] = 1
    mask = blur(mask * 255, f / 3) / 255
    mask = np.maximum(mask, (rgb[..., 0] - rgb[..., 2] > 25).astype(np.float32))
    lum = lum * (1 - mask) + patch * mask
    # (its pale spots held down: bright ones read as a repeating pattern down the lane)
    return np.clip(lum / np.maximum(blur(lum, 90), 1), 0.7, 1.07)


def seams(size, count, seed):
    """Crack sealing: wandering bands of tar, mostly along the lane, a few across; a gain (1 = none)."""
    r = np.random.default_rng(seed)
    im = Image.new('L', (size * 2, size * 2), 0)
    d = ImageDraw.Draw(im)
    for k in range(count):
        across = k % 3 == 2
        x, y = r.uniform(0, size * 2), r.uniform(0, size * 2)
        heading = (0 if across else np.pi / 2) + r.uniform(-0.2, 0.2)
        pts = [(x, y)]
        for _ in range(int(r.integers(10, 34))):
            heading += r.uniform(-0.45, 0.45) + (0 if across else (np.pi / 2 - heading) * 0.25)
            x, y = x + np.cos(heading) * 22, y + np.sin(heading) * 22
            pts.append((x, y))
        width = int(r.integers(5, 10))
        for ox in (-size * 2, 0, size * 2):
            for oy in (-size * 2, 0, size * 2):
                d.line([(px + ox, py + oy) for px, py in pts], fill=int(r.uniform(150, 255)), width=width, joint='curve')
    a = np.asarray(im.resize((size, size), Image.LANCZOS), np.float32) / 255
    return 1 - a * (0.18 + 0.1 * noise(size, size, 40))


def tile(base_id, size, mean, tint, grain, wear, wear_k):
    lum = 1 + (aggregate(base_id, size, 320) - 1) * grain
    lum = lum * (1 + (wear - 1) * wear_k)
    # a slow tone change, so the 8 m tile has no flat look
    lum *= 0.95 + 0.1 * noise(size, size, 4)
    lum *= mean / lum.mean()
    return (lum[..., None] * np.array(tint, np.float32)).clip(0, 255)


def save(a, name, mode='RGB', q=86):
    os.makedirs(OUT, exist_ok=True)
    im = Image.fromarray(np.asarray(a).clip(0, 255).astype(np.uint8), mode)
    path = os.path.join(OUT, f'{name}.webp')
    if mode == 'RGBA':
        im.save(path, 'WEBP', quality=q, alpha_quality=90, method=6)
    else:
        im.save(path, 'WEBP', quality=q, method=6)
    print(f'{name}.webp {im.size[0]}x{im.size[1]} {os.path.getsize(path) // 1024} KB')


def streets():
    wear = road_wear(1024)
    # (tones from the parkway drive video: mid grey, warm enough to stay grey under the sky's blue fill light)
    street = tile('Asphalt023L', 1024, 84, (1.035, 1.0, 0.935), 1.1, wear, 1.3)
    save(street * seams(1024, 5, 7)[..., None], 'street')
    park = tile('Asphalt033', 1024, 85, (1.035, 1.0, 0.93), 0.9, np.flip(np.roll(wear, 371, axis=0), axis=1), 1.0)
    park *= seams(1024, 2, 19)[..., None]
    # transverse joints every 4 m, a dark sealed line with a pale arris
    for y in (0, 512):
        rows = np.arange(y - 2, y + 3) % 1024
        park[rows] *= 0.8
        park[(y + 4) % 1024] *= 1.05
    save(park, 'parkway')


def sidewalk():
    """3 x 3 m, 2 x 2 flags of 1.5 m (NYC's 5 ft flags), a concrete scan with sawn joints."""
    n = 512
    lum = load('Concrete047A', size=(n, n)) @ LUMA
    lum = lum / lum.mean() * 156
    lum = 156 + (lum - 156) * 0.9
    for sy in (0, 1):
        for sx in (0, 1):
            lum[sy * 256:(sy + 1) * 256, sx * 256:(sx + 1) * 256] *= 1 + rng.uniform(-0.05, 0.05)
    for at in (0, 256):
        for d in (-1, 0, 1):
            lum[(at + d) % n, :] *= 0.55
            lum[:, (at + d) % n] *= 0.55
        lum[(at + 2) % n, :] *= 1.1
        lum[:, (at + 2) % n] *= 1.1
    # gum and oil spots
    spots = Image.new('L', (n, n), 0)
    d = ImageDraw.Draw(spots)
    for _ in range(90):
        x, y, r = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(1.2, 3.2)
        d.ellipse([x - r, y - r, x + r, y + r], fill=int(rng.uniform(50, 110)))
    lum *= 1 - np.asarray(spots, np.float32) / 255 * 0.7
    save(lum[..., None] * np.array((1.015, 1.0, 0.965), np.float32), 'sidewalk')


def paint_wear(w, h):
    """Alpha 0..1 of worn paint: how much of RoadLines007's line is left at each metre of its length (its chips and
    bald stretches), a ragged edge, and the road's stones showing through at their tips."""
    line = load('RoadLines007', 'Opacity', mode='L')[:, 47:61].mean(axis=1) / 255
    # (smoothed along the line: its row by row breaks would read as a bar code)
    line = np.convolve(np.pad(line, 24, mode='wrap'), np.ones(49) / 49, mode='valid')
    cover = np.interp(np.arange(h) * len(line) / h, np.arange(len(line)), line)[:, None]
    stone = load('Asphalt023L', size=(512, 512)) @ LUMA
    stone = np.tile(stone, (h // 512 + 1, w // 512 + 1))[:h, :w]
    tips = (stone > np.percentile(stone, 87)).astype(np.float32)
    worn = noise(w, h, 9)
    u = (np.arange(w) + 0.5) / w
    edge = np.minimum(u, 1 - u)[None, :] * w / 6 - (noise(w, h, 48) - 0.35) * 1.4
    chips = np.clip((noise(w, h, 22) + cover - 0.55) * 3, 0, 1)
    a = chips * np.clip(edge, 0, 1)
    return a * (1 - tips * (0.35 + 0.65 * worn)) * (0.72 + 0.28 * noise(w, h, 40))


def paint():
    # a lane line: u across it, v along 4 m
    w, h = 64, 1024
    a = paint_wear(w, h)
    shade = 214 + 14 * (noise(w, h, 30) - 0.5)
    save(np.dstack([shade, shade, shade - 7, a * 250]), 'paint', 'RGBA', 90)
    # a zebra crossing: eight bars over its 4 m width (u), the same wear turned along each bar
    w, h = 512, 256
    a = np.zeros((h, w), np.float32)
    for i in range(8):
        bar = paint_wear(64, 512)
        a[:, i * 64 + 9:i * 64 + 55] = np.asarray(
            Image.fromarray((bar * 255).astype(np.uint8)).resize((46, h), Image.BILINEAR), np.float32) / 255
    shade = 222 + 14 * (noise(w, h, 24) - 0.5)
    save(np.dstack([shade, shade, shade - 7, a * 245]), 'crosswalk', 'RGBA', 90)


# The wear atlas: 4 x 2 cells of 512 px (world/v2/mesh-wear.ts `CELL` names them in this order).
def cell_rgba(rgb, alpha):
    """Fit a cut-out (rgb, alpha 0..255) into a 512 cell, stretched to it, with an empty 4 px rim."""
    im = Image.fromarray(np.dstack([rgb, alpha]).clip(0, 255).astype(np.uint8), 'RGBA').resize((504, 504), Image.LANCZOS)
    out = Image.new('RGBA', (512, 512), (0, 0, 0, 0))
    out.paste(im, (4, 4))
    return np.asarray(out, np.float32)


def patch(x0, y0, x1, y1):
    """A repair patch of Road009C (box in px of its 1024 map), its edge ragged and its sealed seam kept."""
    rgb = load('Road009C')[y0:y1, x0:x1]
    h, w = rgb.shape[:2]
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).rectangle([9, 9, w - 10, h - 10], fill=255)
    a = np.asarray(m.filter(ImageFilter.GaussianBlur(3)), np.float32)
    a = np.where(a + (noise(w, h, 24) - 0.5) * 210 > 128, 255.0, 0.0)
    a = np.asarray(Image.fromarray(a.astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32)
    lum = rgb @ LUMA
    lum = 70 + (lum - lum.mean()) * (70 / lum.mean()) * 1.3
    return cell_rgba(np.dstack([lum, lum, lum]), a)


def cutout(pid, box, gain, sat=0.5):
    rgb = load(pid)
    op = load(pid, 'Opacity', mode='L')
    x0, y0, x1, y1 = box
    rgb, op = rgb[y0:y1, x0:x1], op[y0:y1, x0:x1]
    lum = (rgb @ LUMA)[..., None]
    rgb = (lum + (rgb - lum) * sat) * gain
    return cell_rgba(rgb, op)


def manhole():
    """The round cover (ManholeCover009) as dark cast iron: its maker's lettering and the moss rim removed."""
    n = 1024
    rgb = load('ManholeCover009')
    lum = rgb @ LUMA
    # the lettering on the right of the lid: covered with the lid's own pattern from the left
    lettering = Image.new('L', (n, n), 0)
    ImageDraw.Draw(lettering).rectangle([680, 370, 780, 660], fill=255)
    m = np.asarray(lettering.filter(ImageFilter.GaussianBlur(6)), np.float32) / 255
    lum = lum * (1 - m) + np.roll(lum, (60, 420), axis=(0, 1)) * m
    lum = 62 + (lum - lum.mean()) * 0.75
    disc = Image.new('L', (n, n), 0)
    ImageDraw.Draw(disc).ellipse([48, 48, n - 48, n - 48], fill=255)
    a = np.asarray(disc.filter(ImageFilter.GaussianBlur(2)), np.float32)
    rgb = np.dstack([lum * 1.05, lum, lum * 0.95])
    return cell_rgba(rgb[40:n - 40, 40:n - 40], a[40:n - 40, 40:n - 40])


def hatch():
    """The rectangular two-part utility cover (ManholeCover007)."""
    rgb = load('ManholeCover007')
    op = load('ManholeCover007', 'Opacity', mode='L')
    ys, xs = np.nonzero(op > 128)
    box = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
    lum = (rgb @ LUMA)[box]
    lum = lum * (82 / lum.mean())
    return cell_rgba(np.dstack([lum, lum, lum * 0.98]), op[box])


def seal():
    """A sealed lane joint: a wandering crack filled with tar, its edges worn pale, a few branches. The cell is
    stretched over about 0.45 m across x 10 m along."""
    w, h = 128, 2048
    r = np.random.default_rng(41)

    def walk(amp, smooth):
        steps = np.cumsum(r.normal(0, 1, h))
        k = np.ones(smooth) / smooth
        steps = np.convolve(np.pad(steps, smooth, mode='edge'), k, mode='same')[smooth:-smooth]
        steps -= np.linspace(steps[0], steps[-1], h)
        return steps / max(np.abs(steps).max(), 1) * amp

    centre = w / 2 + walk(26, 40) + walk(10, 7) + walk(3, 3)
    half = 8 + walk(5, 60)
    x = np.arange(w)[None, :]
    d = np.abs(x - centre[:, None])
    core = np.clip(half[:, None] - d + 0.5, 0, 1)
    rim = np.clip(half[:, None] + 14 + (noise(w, h, 64) - 0.5) * 22 - d, 0, 1) * (1 - core)
    a = core * 0.85 + rim * 0.6
    # branches running off to a side
    br = Image.new('L', (w, h), 0)
    draw = ImageDraw.Draw(br)
    for _ in range(9):
        y = int(r.uniform(80, h - 200))
        px, side = centre[y], r.choice((-1, 1))
        pts = [(px, y)]
        for _ in range(int(r.integers(4, 10))):
            px += side * r.uniform(3, 9)
            y += int(r.uniform(14, 40))
            pts.append((px, min(y, h - 1)))
        draw.line(pts, fill=220, width=6, joint='curve')
    br = np.asarray(br, np.float32) / 255 * (a < 0.1)
    a = a + br * 0.8
    a *= np.clip(np.minimum(np.arange(h), h - 1 - np.arange(h)) / 160, 0, 1)[:, None]
    # (worn through in places: a broken line, not a gap in the road)
    a *= np.clip(noise(w, h, 24) * 2.2 - 0.25, 0.25, 1)
    lum = np.clip((64 * core + 134 * rim + 74 * br) / np.maximum(core + rim + br, 1e-3), 0, 255)
    rgb = np.dstack([lum, lum, lum * 0.96])
    im = Image.fromarray(np.dstack([rgb, a * 255]).clip(0, 255).astype(np.uint8), 'RGBA').resize((504, 504), Image.LANCZOS)
    out = Image.new('RGBA', (512, 512), (0, 0, 0, 0))
    out.paste(im, (4, 4))
    return np.asarray(out, np.float32)


def wear_atlas():
    cells = [
        patch(1148 - 1024, 85, 1262 - 1024, 330),
        patch(30, 582, 190, 800),
        manhole(),
        hatch(),
        # potholes (AsphaltDamageSet002), darkened to the asphalt
        cutout('AsphaltDamageSet002', (80, 60, 470, 440), 0.5, 0.2),
        cutout('AsphaltDamageSet002', (600, 640, 960, 930), 0.45, 0.12),
        # spalls and broken surface (AsphaltDamageSet001)
        cutout('AsphaltDamageSet001', (0, 0, 1024, 250), 0.6, 0.3),
        seal(),
    ]
    atlas = np.zeros((1024, 2048, 4), np.float32)
    for i, c in enumerate(cells):
        x, y = (i % 4) * 512, (i // 4) * 512
        atlas[y:y + 512, x:x + 512] = c
    save(atlas, 'wear', 'RGBA', 84)


streets()
sidewalk()
paint()
wear_atlas()
