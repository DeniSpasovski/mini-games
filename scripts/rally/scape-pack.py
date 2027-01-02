"""
Packs what scripts/rally/scapes.mjs took of a stage into the files the car select loads (game/stage-scape.ts). Per season,
what each point reflects of the sky's light (albedo x how open it lies):

  <stage>-<season>.webp         the land all round as a strip, the sky cut out
  <stage>-<season>-near.webp    the same of what stands within a few metres of the car
  <stage>-<season>-ground.webp  the ground from above

and of the season taken with the sun, for all of them:

  <stage>-sun[-near|-ground].webp  grey, four by hour: how much of the sun's light each point gets (shadows, slopes)
  <stage>-detail.webp              the grain of the road, a tile over the ground picture
  <stage>.json                     the strips' depth, the ground's heights, the spot

    python3 scripts/rally/scape-pack.py --stage vodno --out src/games/rally/maps/vodno/scape [--season autumn]

Needs numpy and Pillow.
"""
import argparse
import base64
import json
import os

import numpy as np
from PIL import Image

SUN_RANGE = 4.0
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
    """One layer's slices as a strip: a column an angle round, a row an angle up."""

    def __init__(self, shot, layer, width):
        s = self.s = {**shot, **shot['layers'][layer]}
        self.layer = layer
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
            a = load(d, f'{name}-{self.layer}-{i}.{ext}', self.s['width'], self.s['height'], c, t)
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


def carry_down(a, cut):
    """What lies just over `cut` (the foot of every column) carried down over it: seen where the camera looks past what stands near."""
    h, w = cut.shape
    top = np.where(cut.any(0), cut.argmax(0), h)
    k = h // 100
    rows = np.clip(top - k * np.arange(1, 5)[:, None], 0, h - 1)
    edge = a[rows, np.arange(w)].mean(0)
    edge = np.moveaxis(ring_blur(np.moveaxis(edge, 0, -1), w / 1500), -1, 0)
    below = np.arange(h)[:, None] >= top - k
    return np.where(below if a.ndim == 2 else below[..., None], edge[None], a)


def resize(a, w, h):
    return np.asarray(Image.fromarray(a.astype(np.float32)).resize((w, h), Image.BOX))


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


def ground_range(around, el, nx, eye):
    """How far off the ground lies in every direction (level metres): a column an angle round, a row per `el` (deg)."""
    half = around['half']
    hs = np.array(around['heights'])
    hs = hs.reshape((round(len(hs) ** 0.5),) * 2)[..., None]
    r = np.exp(np.linspace(np.log(2), np.log(half), 800))
    az = np.arange(nx) / nx * 2 * np.pi
    x, z = np.outer(np.sin(az), r), np.outer(np.cos(az), r)
    h = sample(hs, *((v / half + 1) / 2 * (len(hs) - 1) for v in (x, z)))[..., 0]
    up = np.degrees(np.arctan2(h - eye, r))
    out = np.full((len(el), nx), np.inf)
    for j, e in enumerate(el):
        hit = up >= e
        out[j] = np.where(hit.any(1), r[hit.argmax(1)], np.inf)
    return out


def depth_grid(strip, d, alpha, around, nx, ny):
    """The strip's distance on a coarse grid (level metres from the eye): the ground where it lies, and what stands on it a
    wall at one distance a column, easing into the next one's (a step between two corners would bend every pole and window
    line over it)."""
    s = strip.s
    z = strip.read(d, 'depth', 1, np.float32, nearest=True)[..., 0]
    inv = np.where(alpha > 0.5, 1 / np.clip(z / np.cos(strip.a), 1, FAR), np.nan)
    sx = strip.w / nx
    el = s['high'] - np.arange(ny + 1) / ny * (s['high'] - s['low'])
    ground = ground_range(around, el, nx, s['eye'])
    # what stands there: clearly nearer than the ground behind it
    rows = np.clip(np.round((s['high'] - np.degrees(strip.el[:, 0])) / (s['high'] - s['low']) * ny).astype(int), 0, ny)
    cols = np.round(np.arange(strip.w) / sx).astype(int) % nx
    inv[inv < 1.12 / ground[rows][:, cols]] = np.nan
    inv[np.degrees(strip.el[:, 0]) > 18] = np.nan
    wall = np.full(nx, 1 / min(1.4 * s['far'], around['half']))
    for i in range(nx):
        c = inv[:, np.arange(int((i - 1) * sx), int((i + 1) * sx) + 1) % strip.w]
        n = ~np.isnan(c)
        if n.mean() > 0.02:
            wall[i] = np.percentile(c[n], 60)
    # (the carried-down foot hangs straight down from where the layer begins, behind what stands near)
    if strip.layer == 'land':
        turn = (np.arange(nx) / nx * s['slices']) % 1 - 0.5
        ground = np.maximum(ground, s['near'] / np.cos(turn * 2 * np.pi / s['slices']))
    return 1 / np.maximum(ring_blur(wall, 2.5 * nx / 360), 1 / ground)


def save(im, o, name, quality, **more):
    im.save(os.path.join(o.out, f'{o.stage}-{name}.webp'), quality=quality, method=6, **more)


def tiles(d, name, shot, heights):
    """The ground's pictures as one, each point where the ground it shows lies (they are taken from `above` m up,
    `lap` times as wide as their part)."""
    n = shot['tiles']
    w = shot['groundSize'] // n
    half, above, lap = shot['ground'], shot['above'], shot.get('lap', 1)
    hs = np.array(heights).reshape((round(len(heights) ** 0.5),) * 2)[..., None]
    at = lambda x, z: sample(hs, *((v / half + 1) / 2 * (len(hs) - 1) for v in (x, z)))[..., 0]
    side = 2 * half / n
    off = ((np.arange(w) + 0.5) / w - 0.5) * side
    rows = []
    for j in range(n):
        rows.append([])
        for i in range(n):
            cx, cz = -half + (i + 0.5) * side, -half + (j + 0.5) * side
            x, z = np.meshgrid(off, off)
            k = above / (above - at(cx + x, cz + z) + at(np.array([cx]), np.array([cz]))) / side / lap
            a = load(d, f'{name}-ground-{j * n + i}.f16', w, w, 4, np.float16)[..., :3]
            rows[-1].append(sample(a, (x * k + 0.5) * w - 0.5, (z * k + 0.5) * w - 0.5))
    return np.vstack([np.hstack(r) for r in rows])


def blur(a, sigma):
    """Gaussian, wrapping round."""
    f = lambda n: np.exp(-2 * (np.pi * sigma * np.fft.fftfreq(n)) ** 2)
    return np.fft.ifft2(np.fft.fft2(a) * f(a.shape[0])[:, None] * f(a.shape[1])[None]).real


def grain(d, hours, shot):
    """The road's grain, finer than the ground picture shows it, as a tile (128 = as the picture has it)."""
    n = shot['detailSize']
    best = None
    for i in range(4):
        v = sum(lum(load(d, f'{k}-close-{i}.f16', n, n, 4, np.float16)) for k in ['sky', hours[len(hours) // 2]])
        # (no paint, patch, edge or crack in it)
        uneven = (blur(v, n / 128) / blur(v, n / 8)).std()
        if best is None or uneven < best[0]:
            best = uneven, i, v
    v = best[2] / blur(best[2], n / 64)
    w = np.abs(np.linspace(-1, 1, n))
    w = np.clip((np.maximum(w[:, None], w[None]) - 0.55) / 0.4, 0, 1)
    v = 1 + ((v - 1) * (1 - w) + (np.roll(v, (n // 2, n // 2), (0, 1)) - 1) * w) / np.sqrt(w**2 + (1 - w) ** 2)
    v = np.clip(v, 0.4, 1.8)
    print('grain of', best[1], 'uneven', round(best[0], 3), 'contrast', v.std())
    return v


def sheet(parts):
    """Four by hour in one picture, the root of the share."""
    a = [u8(np.sqrt(np.clip(v / SUN_RANGE, 0, 1))) for v in parts]
    a += a[-1:] * (4 - len(a))
    return Image.fromarray(np.vstack([np.hstack(a[:2]), np.hstack(a[2:4])]))


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--raw', default='/tmp/scapes')
    p.add_argument('--stage', required=True)
    p.add_argument('--season', default='summer')
    p.add_argument('--out', required=True)
    p.add_argument('--width', type=int, default=6144, help='width of a strip as it is worked on')
    p.add_argument('--ship', type=int, default=4096, help='width of a strip as shipped')
    p.add_argument('--ground', type=int, default=1536)
    o = p.parse_args()
    d = os.path.join(o.raw, f'{o.stage}-{o.season}')
    meta = json.load(open(os.path.join(d, 'meta.json')))
    full, half, lights = meta['shot'], meta['sunShot'], meta['lights']
    hours = [k for k in lights if k != 'sky']
    sky = np.pi / np.array(lights['sky']['sky'])
    sun = {k: np.pi / lum(np.array(lights[k]['sun'])) for k in hours}
    hs = meta['heights']
    os.makedirs(o.out, exist_ok=True)

    strips = {}
    for layer in ('near', 'land'):
        name = '' if layer == 'land' else '-near'
        strip = Strip(full, layer, o.width)
        raw = strip.read(d, 'sky', 4, np.float16)
        # (the camera looks under the ground where the layer begins: nothing of that, the land's own foot goes on down there)
        low = ground_range(meta['around'], np.degrees(strip.el[:, 0]), 720, full['eye'])
        low = low[:, np.round(np.arange(strip.w) / strip.w * 720).astype(int) % 720]
        cut = low * np.cos(strip.a) < strip.s['near']
        solid = alpha = np.where(cut, 0, raw[..., 3])
        c = bleed(raw[..., :3] / np.maximum(alpha, 0.05)[..., None] * sky, alpha)
        down = carry_down if layer == 'land' else lambda a, _: a
        c, alpha = down(c, cut), down(alpha, cut)
        W, H = o.ship, round(o.ship * strip.h / strip.w / 2) * 2
        small = lambda a: np.asarray(Image.fromarray(a).resize((W, H), Image.LANCZOS))
        rgba = np.dstack([small(u8(srgb(c))), small(u8(alpha))])
        save(Image.fromarray(rgba, 'RGBA'), o, o.season + name, 76, alpha_quality=60, exact=True)
        # (the sun's share and the shape are of one season, the one taken with the sun)
        if not hours:
            continue
        sub = Strip(half, layer, o.width // 2)
        ref = np.maximum(resize(lum(c) * np.maximum(alpha, 0.05), W // 2, H // 2), 0.004)
        under = resize(cut, sub.w, sub.h) > 0.5
        light = lambda k: down(lum(sub.read(d, k, 4, np.float16)), under)
        parts = [resize(light(k), W // 2, H // 2) * sun[k] / ref for k in hours]
        save(sheet(parts), o, 'sun' + name, 45)
        nx, ny = 360, 48
        z = np.log(depth_grid(strip, d, solid, meta['around'], nx, ny)) / np.log(FAR)
        s = strip.s
        strips[layer] = {
            'near': s['near'], 'low': s['low'], 'high': s['high'],
            'nx': nx, 'ny': ny, 'far': FAR, 'depth': b64(np.round(z * 65535).astype('<u2')),
        }

    g = tiles(d, 'sky', full, hs) * sky
    size = lambda a, n: np.dstack([resize(a[..., i], n, n) for i in range(3)])
    save(Image.fromarray(u8(srgb(size(g, o.ground)))), o, f'{o.season}-ground', 70)
    print('albedo of the ground', lum(g).mean())
    if hours:
        n = half['groundSize'] // 2
        ref = np.maximum(resize(lum(g), n, n), 0.004)
        parts = [resize(lum(tiles(d, k, half, hs)), n, n) * sun[k] / ref / max(0.05, lights[k]['dir'][1]) for k in hours]
        save(sheet(parts), o, 'sun-ground', 45)
        save(Image.fromarray(u8(grain(d, hours, half) / 2)), o, 'detail', 70)
        # how much sun reaches the car: on the road where it stands, against the road there when it lies in the open
        x, z = np.meshgrid(*[(np.arange(n) + 0.5) / n * 2 * full['ground'] - full['ground']] * 2)
        side = x * np.cos(meta['heading']) - z * np.sin(meta['heading'])
        road, here = np.abs(side) < 2, np.hypot(x, z) < 1.6
        free = max(np.percentile(v[road], 75) for v in parts)
        lit = [round(float(np.clip(v[here].mean() / free * 1.1, 0.15, 1)), 2) for v in parts]
        print('sun on the ground', [round(float(v.mean()), 2) for v in parts], 'on the car', lit)
        out = {
            'heading': round(meta['heading'], 4),
            'eye': full['eye'],
            'hours': [float(k[3:]) for k in hours],
            'lit': lit,
            'strips': strips,
            'ground': {
                'half': full['ground'], 'n': round(len(hs) ** 0.5), 'detail': full['detail'],
                'heights': b64(np.round(np.array(hs) * 1000).astype('<i2')),
            },
        }
        json.dump(out, open(os.path.join(o.out, f'{o.stage}.json'), 'w'), separators=(',', ':'))
    for f in sorted(os.listdir(o.out)):
        if f.startswith((o.stage + '-', o.stage + '.')):
            print(f, os.path.getsize(os.path.join(o.out, f)) // 1024, 'KB')


if __name__ == '__main__':
    main()
