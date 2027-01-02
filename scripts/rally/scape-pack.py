"""
Packs what scripts/rally/scapes.mjs took of a stage into the files the menu loads (game/stage-scape.ts):

  <stage>-<season>.webp   the land all round as a strip (sky cut out) and, under it, the ground from above: what each
                          reflects of the sky's light (albedo x how open it lies)
  <stage>-sun.webp        grey, four by hour: how much of the sun's light each point gets (shadows, slopes)
  <stage>.json            the strip's depth, the ground's heights, the spot

    python3 scripts/rally/scape-pack.py --raw /tmp/scapes --stage vodno --out src/games/rally/maps/vodno/scape

Needs numpy and Pillow.
"""
import argparse
import base64
import json
import os

import numpy as np
from PIL import Image

SUN_RANGE = 3.0
FAR = 20000.0


def load(d, name, w, h, c, t):
    a = np.fromfile(os.path.join(d, name), t).reshape(h, w, c)[::-1]
    return np.nan_to_num(a.astype(np.float32), posinf=0, neginf=0)


def sample(a, x, y):
    """Bilinear, clamped."""
    h, w = a.shape[:2]
    x = np.clip(x, 0, w - 1.001)
    y = np.clip(y, 0, h - 1.001)
    i, j = x.astype(int), y.astype(int)
    fx, fy = (x - i)[..., None], (y - j)[..., None]
    return (a[j, i] * (1 - fx) + a[j, i + 1] * fx) * (1 - fy) + (
        a[j + 1, i] * (1 - fx) + a[j + 1, i + 1] * fx
    ) * fy


class Strip:
    def __init__(self, s, width):
        self.s = s
        self.w = width
        self.h = round(width * (s['high'] - s['low']) / 360)
        az = (np.arange(width) + 0.5) / width * 2 * np.pi
        el = np.radians(s['high'] - (np.arange(self.h) + 0.5) / self.h * (s['high'] - s['low']))
        self.az, self.el = np.meshgrid(az, el)
        n = s['slices']
        self.i = np.minimum((self.az / (2 * np.pi) * n).astype(int), n - 1)
        a = self.a = self.az - (self.i + 0.5) * 2 * np.pi / n
        half = np.pi / n
        W, H = s['width'], s['height']
        k = 1 / np.cos(half)
        lo, hi = np.tan(np.radians(s['low'])) * k, np.tan(np.radians(s['high'])) * k
        self.x = (0.5 - 0.5 * np.tan(a) / np.tan(half)) * W - 0.5
        self.y = (hi - np.tan(self.el) / np.cos(a)) / (hi - lo) * H - 0.5

    def read(self, d, name, c, t, nearest=False):
        out = np.zeros((self.h, self.w, c), np.float32)
        ext = 'f16' if t == np.float16 else 'f32'
        for i in range(self.s['slices']):
            a = load(d, f'{name}-{i}.{ext}', self.s['width'], self.s['height'], c, t)
            if c == 4:
                a[..., 3] = np.clip(a[..., 3], 0, 1)
            m = self.i == i
            x, y = self.x[m], self.y[m]
            if nearest:
                out[m] = a[np.clip(np.round(y).astype(int), 0, a.shape[0] - 1), np.clip(np.round(x).astype(int), 0, a.shape[1] - 1)]
            else:
                out[m] = sample(a, x, y)
        return out


def lum(a):
    return a[..., 0] * 0.2126 + a[..., 1] * 0.7152 + a[..., 2] * 0.0722


def bleed(rgb, a, steps=6):
    """Colour carried out over the cut edge, so a mixed texel never takes the sky's."""
    rgb, a = rgb.copy(), a.copy()
    for s in range(steps):
        r = 1 << s
        w = a[..., None]
        acc, n = rgb * w, w.copy()
        for dx, dy in ((r, 0), (-r, 0), (0, r), (0, -r)):
            acc += np.roll(rgb * w, (dy, dx), (0, 1))
            n += np.roll(w, (dy, dx), (0, 1))
        fill = acc / np.maximum(n, 1e-6)
        rgb = np.where(a[..., None] > 0.02, rgb, fill)
        a = np.maximum(a, (n[..., 0] > 1e-3) * 0.05)
    return rgb


def resize(a, w, h):
    return np.asarray(Image.fromarray(a.astype(np.float32)).resize((w, h), Image.BOX))


def drop_floating(alpha, el, k=4):
    """Cuts out what hangs in the sky on its own: the crown of a tree whose trunk stands nearer than the strip begins."""
    h, w = alpha.shape[0] // k, alpha.shape[1] // k
    m = alpha[: h * k, : w * k].reshape(h, k, w, k).max((1, 3)) > 0.1
    low = np.degrees(el[::k, 0][:h]) < 1
    keep = np.zeros_like(m)
    keep[low] = m[low]
    while True:
        n = keep.copy()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            r = np.roll(keep, (dy, dx), (0, 1))
            if dy:
                r[0 if dy > 0 else -1] = False
            n |= r
        n &= m
        if (n == keep).all():
            break
        keep = n
    keep = np.repeat(np.repeat(keep, k, 0), k, 1)
    keep = np.pad(keep, ((0, alpha.shape[0] - h * k), (0, alpha.shape[1] - w * k)), mode='edge')
    return np.where(keep, alpha, 0)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x < 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def u8(x):
    return np.clip(np.round(x * 255), 0, 255).astype(np.uint8)


def b64(a):
    return base64.b64encode(a.tobytes()).decode()


def ring_blur(a, sigma):
    """Gaussian round the circle (columns)."""
    n = a.shape[-1]
    k = np.minimum(np.arange(n), n - np.arange(n))
    g = np.exp(-0.5 * (k / sigma) ** 2)
    return np.fft.irfft(np.fft.rfft(a) * np.fft.rfft(g / g.sum()), n)


def depth_grid(strip, d, alpha, nx, ny):
    """The strip's distance on a coarse grid (level metres from the eye). What stands up is a wall at one distance a
    column, easing into the next one's: a step between two corners would bend every pole and window line over it. Below the
    horizon the ground as it lies, up to that wall."""
    z = strip.read(d, 'depth', 1, np.float32, nearest=True)[..., 0]
    flat = z / np.cos(strip.a)
    inv = np.where(alpha > 0.5, 1 / np.clip(flat, 1, FAR), np.nan)
    sx = strip.w / nx
    col = lambda i, w: np.arange(int((i - w) * sx), int((i + w) * sx) + 1) % strip.w
    up = (strip.el[:, 0] > np.radians(-0.5)) & (strip.el[:, 0] < np.radians(18))
    wall = np.full(nx, np.nan)
    for i in range(nx):
        c = inv[np.ix_(up, col(i, 1))]
        c = c[~np.isnan(c)]
        if len(c) > 40:
            wall[i] = np.percentile(c, 65)
    ok = ~np.isnan(wall)
    wall = np.interp(np.arange(nx), np.flatnonzero(ok), wall[ok], period=nx)
    wall = ring_blur(wall, 2.5 * nx / 360)
    out = np.tile(wall, (ny + 1, 1))
    sy = strip.h / ny
    el = strip.s['high'] - np.arange(ny + 1) / ny * (strip.s['high'] - strip.s['low'])
    eye = strip.s['eye']
    for j in range(ny, -1, -1):
        if el[j] > 0:
            continue
        y0, y1 = int(max(0, (j - 0.5) * sy)), int(min(strip.h, (j + 0.5) * sy + 1))
        row = np.full(nx, np.nan)
        for i in range(nx):
            c = inv[y0:y1][:, col(i, 0.5)]
            c = c[~np.isnan(c)]
            if len(c) > 4:
                row[i] = np.percentile(c, 40)
        # (nothing there, nearer than the strip begins: level ground)
        row = np.where(np.isnan(row), np.tan(np.radians(-el[j])) / eye, row)
        out[j] = np.maximum(wall, ring_blur(row, 2 * nx / 360))
    for j in range(ny - 1, -1, -1):
        out[j] = np.minimum(out[j], out[j + 1])
    return 1 / out


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--raw', default='/tmp/scapes')
    p.add_argument('--stage', required=True)
    p.add_argument('--season', default='summer')
    p.add_argument('--out', required=True)
    p.add_argument('--width', type=int, default=6144)
    p.add_argument('--ship', type=int, default=4096, help='width of the strip as shipped')
    p.add_argument('--ground', type=int, default=1024)
    p.add_argument('--quality', type=int, default=78)
    o = p.parse_args()
    d = os.path.join(o.raw, f'{o.stage}-{o.season}')
    meta = json.load(open(os.path.join(d, 'meta.json')))
    s = meta['shot']
    half = meta['sunShot']
    os.makedirs(o.out, exist_ok=True)
    strip = Strip(s, o.width)
    e = np.array(meta['lights']['sky']['sky'])
    G = s['groundSize']

    sky = strip.read(d, 'sky', 4, np.float16)
    alpha = drop_floating(sky[..., 3], strip.el)
    c = sky[..., :3] / np.maximum(alpha, 0.05)[..., None] * np.pi / e
    c = bleed(c, alpha)
    g = load(d, 'sky-ground.f16', G, G, 4, np.float16)[..., :3] * np.pi / e
    print('albedo', lum(c)[alpha > 0.5].mean(), 'ground', lum(g).mean(), 'over 1:', (c > 1).mean())
    im = Image.fromarray(u8(srgb(g)))
    im = im.resize((o.ground, o.ground), Image.BOX if o.ground < G else Image.BICUBIC)
    W, H = o.ship, round(o.ship * strip.h / strip.w)
    small = lambda a: np.asarray(Image.fromarray(a).resize((W, H), Image.LANCZOS))
    Image.fromarray(np.dstack([small(u8(srgb(c))), small(u8(alpha))]), 'RGBA').save(
        os.path.join(o.out, f'{o.stage}-{o.season}.webp'), quality=o.quality, method=6, alpha_quality=60, exact=True)
    im.save(os.path.join(o.out, f'{o.stage}-{o.season}-ground.webp'), quality=o.quality, method=6)

    hours = [k for k in meta['lights'] if k != 'sky']
    # (the sun's share and the shape are of one season, the one taken with the sun)
    if hours:
        # the sun's share: at half the size, against the colours brought down to it
        sub = Strip(half, o.width // 2)
        w, h = o.ship // 2, round(o.ship * strip.h / strip.w) // 2
        g2 = half['groundSize']
        ref = np.maximum(resize(lum(c) * np.maximum(alpha, 0.05), w, h), 0.004)
        gref = np.maximum(resize(lum(g), g2, g2), 0.004)
        tiles, gtiles = [], []
        for k in hours:
            l = meta['lights'][k]
            i = lum(np.array(l['sun']))
            tiles.append(resize(lum(sub.read(d, k, 4, np.float16)), w, h) * np.pi / i / ref)
            t = load(d, f'{k}-ground.f16', g2, g2, 4, np.float16)
            gtiles.append(lum(t) * np.pi / i / gref / max(0.05, l['dir'][1]))
            print(k, 'sun', tiles[-1].mean(), np.percentile(tiles[-1], 99), 'ground', gtiles[-1].mean())
        for name, t in (('sun', tiles), ('sun-ground', gtiles)):
            a = [u8(np.sqrt(np.clip(v / SUN_RANGE, 0, 1))) for v in t]
            a += a[-1:] * (4 - len(a))
            Image.fromarray(np.vstack([np.hstack(a[:2]), np.hstack(a[2:4])])).save(
                os.path.join(o.out, f'{o.stage}-{name}.webp'), quality=45, method=6)
        # how much sun reaches the car: where it stands, against open ground
        r = round(1.5 / s['ground'] * g2 / 2)
        mid = slice(g2 // 2 - r, g2 // 2 + r)
        lit = [round(float(np.clip(v[mid, mid].mean() / np.percentile(v, 90), 0.15, 1)), 2) for v in gtiles]
        print('lit', lit)
        nx, ny = 360, 40
        z = depth_grid(strip, d, alpha, nx, ny)
        hs = np.array(meta['heights'])
        out = {
            'heading': round(meta['heading'], 4),
            'eye': s['eye'],
            'near': s['near'],
            'low': s['low'],
            'high': s['high'],
            'hours': [float(k[3:]) for k in hours],
            'lit': lit,
            'strip': {'nx': nx, 'ny': ny, 'far': FAR, 'depth': b64(np.round(np.log(z) / np.log(FAR) * 65535).astype('<u2'))},
            'ground': {'half': s['ground'], 'n': int(round(len(hs) ** 0.5)), 'heights': b64(np.round(hs * 1000).astype('<i2'))},
        }
        json.dump(out, open(os.path.join(o.out, f'{o.stage}.json'), 'w'), separators=(',', ':'))
    for f in sorted(os.listdir(o.out)):
        if f.startswith(o.stage):
            print(f, os.path.getsize(os.path.join(o.out, f)) // 1024, 'KB')


if __name__ == '__main__':
    main()
