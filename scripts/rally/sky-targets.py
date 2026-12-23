"""Real clear-sky targets for the rally sky (tests/rally/fixtures/sky-targets.json, numbers only).

Downloads each Poly Haven sky-only HDRI (1k, CC0) to a temporary folder, measures it the way engine/sky-stats.ts measures
the game's sky, and writes the statistics. The HDRIs are never kept or committed.

    python3 -I scripts/rally/sky-targets.py            # default skies -> the fixture
    python3 -I scripts/rally/sky-targets.py a.hdr ...  # print the statistics of local files
"""
import json, math, os, sys, tempfile, urllib.request
import numpy as np

SKIES = [  # clear sky-only HDRIs, sun 6..53 deg
    'syferfontein_6d_clear_puresky', 'syferfontein_18d_clear_puresky', 'qwantani_late_afternoon_puresky',
    'qwantani_morning_puresky', 'autumn_field_puresky', 'qwantani_mid_morning_puresky',
    'qwantani_afternoon_puresky', 'kloofendal_43d_clear_puresky', 'qwantani_noon_puresky', 'pizzo_pernice_puresky',
]
OUT = os.path.join(os.path.dirname(__file__), '../../tests/rally/fixtures/sky-targets.json')
LUM = np.array([0.2126, 0.7152, 0.0722])


def read_hdr(path):
    """Radiance RGBE (new run-length encoding) -> float RGB, rows top to bottom."""
    data = open(path, 'rb').read()
    pos = data.index(b'\n\n') + 2
    end = data.index(b'\n', pos)
    res = data[pos:end].split()
    pos = end + 1
    h, w = int(res[1]), int(res[3])
    img = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        assert data[pos] == 2 and data[pos + 1] == 2
        pos += 4
        for c in range(4):
            x = 0
            while x < w:
                n = data[pos]
                pos += 1
                if n > 128:
                    n -= 128
                    img[y, x:x + n, c] = data[pos]
                    pos += 1
                else:
                    img[y, x:x + n, c] = np.frombuffer(data, np.uint8, n, pos)
                    pos += n
                x += n
    e = img[..., 3].astype(np.float64)
    scale = np.where(e > 0, np.ldexp(1.0, (e - 136).astype(int)), 0)
    return img[..., :3].astype(np.float64) * scale[..., None]


def stats(path):
    im = read_hdr(path)
    h, w, _ = im.shape
    el = (0.5 - (np.arange(h) + 0.5) / h) * math.pi
    az = ((np.arange(w) + 0.5) / w) * 2 * math.pi
    EL, AZ = np.meshgrid(el, az, indexing='ij')
    domega = (math.pi / h) * (2 * math.pi / w) * np.cos(EL)
    lum = im @ LUM
    iy, ix = np.unravel_index(np.argmax(lum), lum.shape)
    sel, saz = EL[iy, ix], AZ[iy, ix]
    d = np.sin(EL) * math.sin(sel) + np.cos(EL) * math.cos(sel) * np.cos(AZ - saz)
    ang = np.degrees(np.arccos(np.clip(d, -1, 1)))
    up = EL > 0
    disc = (ang < 2.5) & up
    ring = (ang >= 2.5) & (ang < 5) & up
    ring_mean = (im[ring] * domega[ring][:, None]).sum(0) / domega[ring].sum()
    cosz = np.sin(EL)
    # The sun on flat ground: the disc less the sky behind it.
    sun_h = ((im[disc] - ring_mean) * (domega[disc] * cosz[disc])[:, None]).sum(0)
    sky = up & ~disc
    sky_h = (im[sky] * (domega[sky] * cosz[sky])[:, None]).sum(0) + ring_mean * (domega[disc] * cosz[disc]).sum()
    total = sun_h + sky_h
    rel = np.degrees(np.abs(((AZ - saz + math.pi) % (2 * math.pi)) - math.pi))

    def patch(e0, e1, a0, a1):
        m = (np.degrees(EL) >= e0) & (np.degrees(EL) < e1) & (rel >= a0) & (rel < a1)
        return (im[m] * domega[m][:, None]).sum(0) / domega[m].sum()

    chroma = lambda c: [round(float(c[0] / c[1]), 3), round(float(c[2] / c[1]), 3)]
    sun_dir = sun_h / max(1e-9, math.sin(sel))
    return {
        'sunEl': round(math.degrees(sel), 1),
        'skyShare': round(float(sky_h @ LUM) / float(total @ LUM), 3),
        'sun_rg_bg': chroma(sun_dir), 'sky_rg_bg': chroma(sky_h), 'total_rg_bg': chroma(total),
        'zenith_rg_bg': chroma(patch(80, 90, 0, 181)),
        'midAnti_rg_bg': chroma(patch(40, 50, 120, 181)),
        'horizonSide_rg_bg': chroma(patch(3, 7, 80, 100)),
        'horizonAnti_rg_bg': chroma(patch(3, 7, 160, 181)),
    }


def download(sky, folder):
    req = lambda u: urllib.request.Request(u, headers={'User-Agent': 'sky-targets/1.0'})
    info = json.load(urllib.request.urlopen(req(f'https://api.polyhaven.com/files/{sky}')))
    path = os.path.join(folder, sky + '.hdr')
    with urllib.request.urlopen(req(info['hdri']['1k']['hdr']['url'])) as r, open(path, 'wb') as f:
        f.write(r.read())
    return path


if __name__ == '__main__':
    if len(sys.argv) > 1:
        for p in sys.argv[1:]:
            print(os.path.basename(p), json.dumps(stats(p)))
        sys.exit()
    out = {}
    with tempfile.TemporaryDirectory() as tmp:
        for sky in SKIES:
            out[sky] = stats(download(sky, tmp))
            print(sky, json.dumps(out[sky]), flush=True)
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=1)
        f.write('\n')
