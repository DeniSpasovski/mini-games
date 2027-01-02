"""
Bake The Jackie's paving (engine/paving/nyc/*.webp) from ambientCG (CC0) scans: street and parkway asphalt, sidewalk
flags, worn road paint, zebra crossing, and the atlas of street wear (repair patches, manhole, utility hatch, potholes,
spalls, squiggly crack sealing) that world/v2/mesh-wear.ts lays on the roads. And the Macedonian country roads' wear
atlas (engine/paving/mk/wear.webp: patches, filled potholes, broken spots, open cracks; world/stage-wear.ts), written
beside the out dir (their asphalt tiles are bake.mjs's). And Glasbach's clean road tiles (engine/paving/glasbach/),
beside it too.

usage: python3 -I scripts/asphalt/bake-ambientcg.py [dir with <id>/<id>_1K-JPG_<map>.jpg] [out dir]

The default input is sources/rally/textures/ambientcg/ (git-ignored). Each id is the "1K-JPG" zip of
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


def save(a, name, mode='RGB', q=86, out=OUT):
    os.makedirs(out, exist_ok=True)
    im = Image.fromarray(np.asarray(a).clip(0, 255).astype(np.uint8), mode)
    path = os.path.join(out, f'{name}.webp')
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


def german_road():
    """Glasbach's state road and the roads off it (engine/paving/glasbach/, 8 x 8 m): kept in good repair, so the
    scan's grain alone - no sealed cracks, joints or patches (onboard video, state aerial)."""
    global rng
    rng = np.random.default_rng(77)
    out = os.path.join(os.path.dirname(OUT.rstrip(os.sep)), 'glasbach')
    for name, mean, grain_k in (('parkway', 80, 1.55), ('street', 76, 1.65)):
        save(tile('Asphalt023L', 1024, mean, (1.035, 1.0, 0.935), grain_k, np.ones((1024, 1024), np.float32), 0),
             name, out=out)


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


# The wear atlas: 4 x 3 cells of 512 px (world/v2/mesh-wear.ts `CELL` names them in this order).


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


def squiggle(r, start, end, sway, kink):
    """Points of a tar line from `start` to `end` (px): a slow sway to the sides with irregular bends on it, rounded."""
    (x0, y0), (x1, y1) = start, end
    length = np.hypot(x1 - x0, y1 - y0)
    n = max(4, int(length / 38))
    t = np.sort(np.concatenate([[0, 1], (np.arange(1, n) + r.uniform(-0.45, 0.45, n - 1)) / n]))
    slow = np.zeros(len(t))
    for waves in (1.6, 3.7, 8.3):
        slow += np.sin(t * np.pi * 2 * waves * length / 1800 + r.uniform(0, 6.3)) / waves**0.7
    off = slow * sway + r.normal(0, kink, len(t))
    nx, ny = -(y1 - y0) / length, (x1 - x0) / length
    p = np.array([(x0 + (x1 - x0) * u + nx * o, y0 + (y1 - y0) * u + ny * o) for u, o in zip(t, off)])
    # (a Catmull-Rom curve through them)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
        for k in range(5):
            u = k / 5
            q = 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u**2 + (3 * b - a - 3 * c + d) * u**3)
            out.append((float(q[0]), float(q[1])))
    out.append((float(p[-2][0]), float(p[-2][1])))
    return out


def line_mask(w, h, lines, grow, r):
    """0..1 mask of (points, width) lines, `grow` times as wide, each swelling and thinning along its way."""
    im = Image.new('L', (w * 2, h * 2), 0)
    d = ImageDraw.Draw(im)
    for pts, width in lines:
        big = [(x * 2, y * 2) for x, y in pts]
        swell = 1.0
        for i in range(len(big) - 1):
            swell = float(np.clip(swell + r.uniform(-0.14, 0.14), 0.55, 1.6))
            wide = int(width * 2 * swell * grow)
            d.line(big[i:i + 2], fill=255, width=wide)
            x, y = big[i + 1]
            d.ellipse([x - wide / 2, y - wide / 2, x + wide / 2, y + wide / 2], fill=255)
    return np.asarray(im.resize((w, h), Image.LANCZOS), np.float32) / 255


def grain(w, h, px):
    """Value noise 0..1 with round grains about `px` px across, whatever the canvas's shape."""
    n = max(w, h)
    return noise(n, n, max(2, n // px))[:h, :w]


def sealant(w, h, new, old, fade_x, fade_y, seed):
    """A cell of crack sealing on a w x h canvas with about the same mm per px both ways: `new` and `old` =
    (points, width) lines. New tar (NYC's hot-poured rubber sealant) is a smooth bead gone from black to a dark slate,
    with a grainy dark film beside it; old tar is a dull slate grey, spread wider and
    flaked away at its edges, also left beside every new bead."""
    r = np.random.default_rng(seed)
    bead = line_mask(w, h, new, 1.0, r) if new else np.zeros((h, w), np.float32)
    worn = line_mask(w, h, old, 1.6, r) if old else np.zeros((h, w), np.float32)
    if new:
        worn = np.maximum(worn, line_mask(w, h, new, 3.0, r) * np.clip((grain(w, h, 34) - 0.42) * 5, 0, 1))
    # (the overband: a grainy dark film squeegeed out beside a new bead)
    film = np.zeros((h, w), np.float32)
    if new:
        film = line_mask(w, h, new, 2.1, r) * np.clip((grain(w, h, 9) - 0.24) * 3, 0, 1)
    flakes = grain(w, h, 18) * 0.6 + grain(w, h, 8) * 0.4
    worn = worn * np.clip((flakes - 0.33) * 7, 0, 1)
    a = bead * 0.97 + np.maximum(worn * 0.82, film * 0.8) * (1 - bead)
    a *= np.clip(np.minimum(np.arange(h), h - 1 - np.arange(h)) / fade_y, 0, 1)[:, None]
    a *= np.clip(np.minimum(np.arange(w), w - 1 - np.arange(w)) / fade_x, 0, 1)[None, :]
    fresh = np.array((52, 52, 52), np.float32) + (grain(w, h, 30) - 0.5)[..., None] * 10
    dull = np.array((66, 66, 65), np.float32) + (grain(w, h, 11) - 0.5)[..., None] * 34
    dull = dull * (1 - film[..., None] * 0.35)
    rgb = dull * (1 - bead[..., None]) + fresh * bead[..., None]
    im = Image.fromarray(np.dstack([rgb, a * 255]).clip(0, 255).astype(np.uint8), 'RGBA').resize((504, 504), Image.LANCZOS)
    out = Image.new('RGBA', (512, 512), (0, 0, 0, 0))
    out.paste(im, (4, 4))
    return np.asarray(out, np.float32)


def braid(seed, old_only=False):
    """A sealed lane joint (about 1.1 x 10 m): two squiggling lines that cross, and tails running off them."""
    w, h = 256, 2048
    r = np.random.default_rng(seed)
    main = squiggle(r, (w * 0.46, -20), (w * 0.52, h + 20), 24, 7)
    second = squiggle(r, (w * 0.62, h * r.uniform(0.02, 0.2)), (w * 0.4, h * r.uniform(0.7, 0.98)), 30, 8)
    tails = []
    for _ in range(5):
        x, y = main[int(r.integers(3, len(main) - 3))]
        side = r.choice((-1, 1))
        end = (float(np.clip(x + side * r.uniform(50, 120), 14, w - 14)), y + r.uniform(90, 330))
        tails.append((squiggle(r, (x, y), end, 9, 7), 6))
    lines = [(main, 13), (second, 9)]
    # (an older round of tar under the last one; a joint not sealed lately has only the old)
    if old_only:
        return sealant(w, h, [], lines + tails, 12, 120, seed)
    return sealant(w, h, [lines[0]] + tails[:2], [lines[1]] + tails[2:], 12, 120, seed)


def cross(seed, old_only=False):
    """A sealed crack across a lane (about 3 x 0.9 m), with a fork."""
    w, h = 1024, 320
    r = np.random.default_rng(seed)
    main = squiggle(r, (0, h * r.uniform(0.35, 0.65)), (w, h * r.uniform(0.35, 0.65)), 26, 12)
    x, y = main[int(len(main) * r.uniform(0.25, 0.6))]
    fork = squiggle(r, (x, y), (x + r.uniform(180, 380), float(np.clip(y + r.choice((-1, 1)) * 120, 30, h - 30))), 14, 10)
    lines = [(main, 12), (fork, 8)]
    return sealant(w, h, [], lines, 70, 16, seed) if old_only else sealant(w, h, lines, [], 70, 16, seed)


def wander(seed):
    """A sealed crack snaking slantwise over a lane (about 2.4 x 8 m)."""
    w, h = 512, 1706
    r = np.random.default_rng(seed)
    main = squiggle(r, (w * 0.14, -10), (w * 0.84, h + 10), 46, 11)
    x, y = main[int(len(main) * 0.45)]
    tail = squiggle(r, (x, y), (float(np.clip(x - 170, 20, w - 20)), y + 460), 20, 9)
    return sealant(w, h, [(main, 11)], [(tail, 8)], 24, 90, seed)


def rag(w, h, cells, depth, inset=9):
    """A rectangle's alpha 0..255 with a ragged edge."""
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).rectangle([inset, inset, w - inset - 1, h - inset - 1], fill=255)
    a = np.asarray(m.filter(ImageFilter.GaussianBlur(5)), np.float32)
    a = np.where(a + (grain(w, h, cells) - 0.5) * depth > 128, 255.0, 0.0)
    return np.asarray(Image.fromarray(a.astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.1)), np.float32)


def mk_patch(mean, seed):
    """A country road's repair: rolled-in mix of its own grain, paler or darker, a thin dark seam round it."""
    n = 504
    lum = mean * (1 + (aggregate('Asphalt023L', n, 320) - 1) * 1.25)
    lum *= 0.94 + 0.12 * noise(n, n, 6)
    a = rag(n, n, 26, 190, 12)
    inner = np.asarray(Image.fromarray(a.astype(np.uint8)).filter(ImageFilter.MinFilter(9)), np.float32)
    seam = np.clip((a - inner) / 255, 0, 1) * np.clip((grain(n, n, 40) - 0.2) * 2, 0, 1)
    lum = lum * (1 - 0.45 * seam)
    return cell_rgba(np.dstack([lum * 1.02, lum, lum * 0.96]), a * 0.97)


def cracks_rgba(mask, seed, strength=0.88):
    """A cell of open cracks from a 0..1 mask: the dark gap, broken into stretches, a faint worn arris beside it."""
    h, w = mask.shape
    soft = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.2)), np.float32) / 255
    come = np.clip(grain(w, h, 70) * 1.5 - 0.05, 0.35, 1)
    a = np.maximum(mask * strength * come, soft * 0.3)
    core = np.clip(mask * 1.4, 0, 1)[..., None]
    rgb = np.array((112, 108, 101), np.float32) * (1 - core) + np.array((38, 37, 35), np.float32) * core
    return cell_rgba(rgb, a * 255)


def edges(a, fade_x, fade_y):
    h, w = a.shape
    a = a * np.clip(np.minimum(np.arange(h), h - 1 - np.arange(h)) / fade_y, 0, 1)[:, None]
    return a * np.clip(np.minimum(np.arange(w), w - 1 - np.arange(w)) / fade_x, 0, 1)[None, :]


def long_crack(seed):
    """A crack running along the lane (about 0.8 x 8 m), with short side cracks and a companion."""
    w, h = 320, 2048
    r = np.random.default_rng(seed)
    main = squiggle(r, (w * 0.45, -20), (w * 0.55, h + 20), 30, 11)
    lines = [(main, 5)]
    for _ in range(7):
        x, y = main[int(r.integers(3, len(main) - 3))]
        end = (float(np.clip(x + r.choice((-1, 1)) * r.uniform(40, 130), 14, w - 14)), y + r.uniform(30, 260))
        lines.append((squiggle(r, (x, y), end, 9, 8), 3))
    second = squiggle(r, (w * 0.68, h * 0.25), (w * 0.6, h * 0.7), 22, 9)
    lines.append((second, 3))
    return cracks_rgba(edges(line_mask(w, h, lines, 1.0, r), 12, 140), seed)


def cross_crack(seed):
    """A crack across the road (about 3.5 x 0.8 m), forking."""
    w, h = 1024, 256
    r = np.random.default_rng(seed)
    main = squiggle(r, (0, h * r.uniform(0.35, 0.65)), (w, h * r.uniform(0.35, 0.65)), 22, 13)
    lines = [(main, 6)]
    for _ in range(3):
        x, y = main[int(len(main) * r.uniform(0.15, 0.8))]
        end = (x + r.uniform(60, 220), float(np.clip(y + r.choice((-1, 1)) * r.uniform(50, 110), 20, h - 20)))
        lines.append((squiggle(r, (x, y), end, 10, 9), 3))
    return cracks_rgba(edges(line_mask(w, h, lines, 1.0, r), 80, 14), seed)


def alligator(seed):
    """Alligator cracking in a wheel path (about 1 x 3 m): a net of small blocks, its outline ragged, thinning out."""
    w, h = 320, 960
    r = np.random.default_rng(seed)
    cell = 52.0
    pts = np.array([
        (x + r.uniform(-0.42, 0.42) * cell, y + r.uniform(-0.42, 0.42) * cell * 1.3)
        for y in np.arange(-cell, h + cell * 2, cell * 1.3)
        for x in np.arange(-cell, w + cell * 2, cell)
    ], np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    xx = xx + (grain(w, h, 26) - 0.5) * 22 + (grain(w, h, 8) - 0.5) * 6
    yy = yy + (noise(h, h, h // 26)[:, :w] - 0.5) * 22
    near = np.full((h, w), 1e9, np.float32)
    nxt = near.copy()
    for px, py in pts:
        d = np.hypot(xx - px, yy - py)
        lower = d < near
        nxt = np.where(lower, near, np.minimum(nxt, d))
        near = np.where(lower, d, near)
    net = np.clip((5.0 - (nxt - near)) / 3.0, 0, 1)
    u = (np.arange(w) / w - 0.5) * 2
    v = (np.arange(h) / h - 0.5) * 2
    blob = 1 - np.maximum(np.abs(u)[None, :], np.abs(v)[:, None])
    blob = np.clip((blob + (grain(w, h, 90) - 0.55) * 0.9) * 3, 0, 1)
    return cracks_rgba(net * blob, seed, 0.8)


def wander_crack(seed):
    """A crack snaking over a lane (about 1.7 x 6 m), branching."""
    w, h = 512, 1706
    r = np.random.default_rng(seed)
    main = squiggle(r, (w * 0.18, -10), (w * 0.8, h + 10), 60, 14)
    lines = [(main, 7)]
    for k in (0.25, 0.5, 0.75):
        x, y = main[int(len(main) * k)]
        end = (float(np.clip(x + r.choice((-1, 1)) * r.uniform(110, 230), 20, w - 20)), y + r.uniform(80, 420))
        lines.append((squiggle(r, (x, y), end, 18, 11), 4))
    return cracks_rgba(edges(line_mask(w, h, lines, 1.0, r), 20, 90), seed)


def mk_wear_atlas():
    """The country roads' atlas, in the same cell order as the city's (world/stage-wear.ts `WEAR_CELL`)."""
    cells = [
        mk_patch(128, 1),
        mk_patch(78, 2),
        alligator(61),
        alligator(62),
        cutout('AsphaltDamageSet002', (80, 60, 470, 440), 0.55, 0.15),
        cutout('AsphaltDamageSet002', (60, 660, 420, 1020), 0.5, 0.1),
        cutout('AsphaltDamageSet001', (0, 0, 1024, 250), 0.72, 0.25),
        long_crack(63),
        long_crack(64),
        cross_crack(65),
        wander_crack(66),
        cross_crack(67),
    ]
    atlas = np.zeros((1536, 2048, 4), np.float32)
    for i, c in enumerate(cells):
        x, y = (i % 4) * 512, (i // 4) * 512
        atlas[y:y + 512, x:x + 512] = c
    save(atlas, 'wear', 'RGBA', 84, os.path.join(os.path.dirname(OUT.rstrip(os.sep)), 'mk'))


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
        braid(41),
        braid(7, old_only=True),
        cross(3),
        wander(12),
        cross(29, old_only=True),
    ]
    atlas = np.zeros((1536, 2048, 4), np.float32)
    for i, c in enumerate(cells):
        x, y = (i % 4) * 512, (i // 4) * 512
        atlas[y:y + 512, x:x + 512] = c
    save(atlas, 'wear', 'RGBA', 84)


streets()
sidewalk()
paint()
wear_atlas()
mk_wear_atlas()
german_road()
