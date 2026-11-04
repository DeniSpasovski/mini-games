"""Kaboom sounds, synthesised offline (no source files) -> mono OGG in src/games/kaboom/assets/audio/.

Usage: python -I scripts/kaboom/bake-sfx.py [out dir]
Direction (src/games/kaboom/DETAILS.md -> Audio): toy-box slapstick in one key (C major pentatonic), the crowd as the room.
Every sound is built here from oscillators, pitch sweeps, modal (struck-bar) partials, shaped noise and formant-filtered
voices, then saturated and encoded. Seeded: the same script makes the same files.
"""
import sys, pathlib
import numpy as np, av
from scipy.signal import butter, sosfilt

SR = 32000
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'src/games/kaboom/assets/audio')
out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(321)

# C major pentatonic, C4 up
NOTE = {'C4': 261.63, 'D4': 293.66, 'E4': 329.63, 'G4': 392.0, 'A4': 440.0, 'C5': 523.25, 'D5': 587.33,
        'E5': 659.26, 'G5': 783.99, 'A5': 880.0, 'C6': 1046.5, 'E6': 1318.5, 'G3': 196.0, 'C3': 130.81}


def T(dur):
    return np.arange(int(dur * SR)) / SR


def osc(f):
    """Sine from a frequency curve (Hz per sample)."""
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def env(t, attack, decay):
    return np.minimum(1, t / max(attack, 1e-4)) * np.exp(-t / decay)


def filt(d, kind, hz, order=2):
    return sosfilt(butter(order, hz, kind, fs=SR, output='sos'), d)


def noise(dur):
    return rng.standard_normal(int(dur * SR))


def place(buf, t, d, g=1.0):
    i = int(t * SR)
    seg = d[: max(0, len(buf) - i)] * g
    buf[i : i + len(seg)] += seg


def norm(d, peak=0.9):
    return d * (peak / max(1e-6, np.abs(d).max()))


def modal(f, ratios, amps, decays, dur, click=0.3):
    """A struck bar / block: decaying partials + a 3 ms mallet click."""
    t = T(dur)
    o = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / dc) for r, a, dc in zip(ratios, amps, decays))
    if click:
        c = filt(noise(0.004), 'high', min(f * 2, SR / 2.5)) * np.linspace(1, 0, int(0.004 * SR))
        o[: len(c)] += click * c
    return o


def marimba(f, dur=0.7, decay=0.32):
    return modal(f, [1, 3.93, 9.2], [1, 0.22, 0.06], [decay, decay * 0.25, decay * 0.08], dur, 0.15)


def woodblock(f, dur=0.12, decay=0.035):
    return modal(f, [1, 1.58, 2.41, 3.1], [1, 0.5, 0.3, 0.15], [decay, decay * 0.7, decay * 0.5, decay * 0.3], dur, 0.5)


def brass(f, dur, bright=1500, attack=0.03, vib=0.0):
    """Additive saw with a fixed formant: a soft cartoon horn."""
    t = T(dur)
    ff = f * (1 + vib * np.sin(2 * np.pi * 5.5 * t) * np.minimum(1, t / 0.3))
    o = np.zeros_like(t)
    for n in range(1, 14):
        if f * n > SR / 2.2:
            break
        w = np.exp(-(((f * n) - bright) / (bright * 0.9)) ** 2) + 0.15 / n
        o += w / n * osc(ff * n)
    return o * env(t, attack, dur * 0.6)


def voices(dur, n, f0, formants, contour=None, syllables=0.0, breath=0.25, spread=0.15):
    """A crowd: `n` glottal saw voices (random pitch near f0, jitter, staggered), one vowel's formants, breath noise.
    `contour(t)` bends the pitch of everyone, `syllables` (Hz) chops each voice into words (a murmur)."""
    t = T(dur)
    src = np.zeros_like(t)
    for _ in range(n):
        fv = f0 * rng.uniform(1 - spread, 1 + spread)
        drift = 1 + 0.02 * np.sin(2 * np.pi * rng.uniform(0.2, 0.7) * t + rng.uniform(0, 6))
        f = fv * drift * (contour(t) if contour else 1)
        ph = np.cumsum(f) / SR + rng.uniform()
        v = 2 * (ph % 1) - 1
        a = np.ones_like(t) * rng.uniform(0.5, 1)
        if syllables:
            rate = syllables * rng.uniform(0.7, 1.3)
            a *= np.clip(np.sin(2 * np.pi * rate * t + rng.uniform(0, 6)) * 1.4 + rng.uniform(-0.6, 0.3), 0, 1)
        start = rng.uniform(0, 0.08)
        a *= t > start
        src += v * a
    src = filt(src, 'low', 3500) + breath * noise(dur) * np.sqrt(n) * 0.3
    o = np.zeros_like(t)
    for (fc, bw), g in zip(formants, [1, 0.6, 0.3]):
        o += g * filt(src, 'band', [fc - bw / 2, fc + bw / 2])
    return o


VOWEL = {
    'oo': [(320, 120), (870, 160), (2240, 300)],
    'oh': [(560, 140), (850, 180), (2400, 300)],
    'ah': [(730, 160), (1100, 200), (2450, 300)],
    'eh': [(530, 140), (1850, 220), (2500, 300)],
}


def claps(dur, count, t0, t1):
    o = np.zeros(int(dur * SR))
    for _ in range(count):
        c = filt(noise(0.012), 'band', [900, 3200]) * np.exp(-T(0.012) / 0.003)
        place(o, rng.uniform(t0, t1), c, rng.uniform(0.4, 1))
    return o


def save(name, d, tail_ms=30, soft=False):
    """`soft`: level by the body, not by rare spikes (crowds): tanh-limit everything above the 99.9th percentile."""
    if soft:
        d = np.tanh(d / np.percentile(np.abs(d), 99.9))
    d = norm(d)
    n = min(int(tail_ms / 1000 * SR), len(d) // 2)
    if n:
        d[-n:] *= np.linspace(1, 0, n)
    c = av.open(str(out / f'{name}.ogg'), 'w')
    s = c.add_stream('libvorbis', rate=SR)
    s.layout = 'mono'
    s.options = {'qscale:a': '3'}
    f = av.AudioFrame.from_ndarray((d[None] * 32767).astype(np.int16), format='s16p', layout='mono')
    f.sample_rate = SR
    for p in s.encode(f):
        c.mux(p)
    for p in s.encode(None):
        c.mux(p)
    c.close()
    print(f'{name:12s} {len(d) / SR:5.2f}s {(out / f"{name}.ogg").stat().st_size:7d} B')


# --- Blast: pitch-dropping sub "BWOOM" + wood-block pop + crack + toy-debris clatter + rubber boing + dust ---------
for i, (top, pop, boing) in enumerate([(160, 'C5', 'G3'), (145, 'A4', 'E4'), (175, 'D5', 'A4')]):
    b = np.zeros(int(1.3 * SR))
    t = T(0.9)
    sub = osc(38 + (top - 38) * np.exp(-t / 0.11)) * env(t, 0.003, 0.32)
    place(b, 0, np.tanh(2.6 * sub), 1.0)
    # the punch phone and laptop speakers can play: the same drop two octaves up, and a mid noise body
    punch = osc(4 * (38 + (top - 38) * np.exp(-t / 0.08))) * env(t, 0.002, 0.09)
    place(b, 0, np.tanh(2 * punch), 0.55)
    body = filt(noise(0.35), 'band', [180, 1200]) * env(T(0.35), 0.002, 0.08)
    place(b, 0, body, 0.7)
    crack = filt(noise(0.05), 'high', 2500) * env(T(0.05), 0.0005, 0.01)
    place(b, 0, crack, 0.6)
    place(b, 0.003, woodblock(NOTE[pop], 0.15, 0.05), 0.55)
    # toy debris bouncing: wood clicks at shrinking gaps, quieter each time
    tt, gap = 0.08, 0.11
    for k in range(9):
        place(b, tt, woodblock(rng.uniform(1100, 2600), 0.06, 0.012), 0.32 * 0.82**k)
        tt += gap * rng.uniform(0.8, 1.2)
        gap *= 0.84
    tb = T(0.45)
    fb = NOTE[boing] * (1 + 0.35 * np.sin(2 * np.pi * 16 * tb) * np.exp(-tb / 0.12)) * (1 + 0.25 * np.minimum(1, tb / 0.2))
    place(b, 0.05, osc(fb) * env(tb, 0.005, 0.12), 0.22)
    dust = filt(noise(1.0), 'band', [250, 1400]) * env(T(1.0), 0.05, 0.3)
    place(b, 0.04, dust, 0.18)
    save(f'boom_{i}', np.tanh(1.4 * norm(b)))

# --- Chain link: a bright wood pop (pitched up the scale at run time) -------------------------------------------
p = np.zeros(int(0.3 * SR))
place(p, 0, woodblock(NOTE['C5'], 0.25, 0.06), 1.0)
place(p, 0, marimba(NOTE['C6'], 0.25, 0.08), 0.35)
place(p, 0, filt(noise(0.03), 'high', 3000) * env(T(0.03), 0.0005, 0.006), 0.4)
save('pop', p)

# --- Crate: hollow wood clonk + rattle --------------------------------------------------------------------------
for i, f in enumerate([190, 225, 260]):
    c = np.zeros(int(0.45 * SR))
    place(c, 0, modal(f, [1, 2.3, 3.7, 5.1], [1, 0.6, 0.35, 0.2], [0.09, 0.05, 0.03, 0.02], 0.3, 0.6), 1.0)
    place(c, 0, filt(noise(0.04), 'band', [800, 3500]) * env(T(0.04), 0.0005, 0.01), 0.7)
    tt = 0.05
    for k in range(4):
        place(c, tt, woodblock(rng.uniform(1300, 2700), 0.05, 0.01), 0.35 * 0.75**k)
        tt += rng.uniform(0.03, 0.07)
    save(f'crate_{i}', c)

# --- TNT placed: soft low wood thunk + a fuse fizz starting ------------------------------------------------------
pl = np.zeros(int(0.35 * SR))
place(pl, 0, woodblock(NOTE['G3'] * 2, 0.15, 0.05), 1.0)
place(pl, 0, osc(120 * np.exp(-T(0.12) / 0.15)) * env(T(0.12), 0.002, 0.04), 0.6)
place(pl, 0.06, filt(noise(0.28), 'high', 4500) * env(T(0.28), 0.04, 0.1), 0.18)
save('place', pl)

# --- Wall thud: a big hollow drum "dum" + dust bloom ------------------------------------------------------------
for i, top in enumerate([100, 88]):
    t = T(0.8)
    d = np.tanh(1.8 * osc(52 + (top - 52) * np.exp(-t / 0.06)) * env(t, 0.002, 0.3))
    d += 0.45 * osc(np.full_like(t, top * 1.59)) * env(t, 0.002, 0.08)
    d += 0.4 * np.tanh(2 * osc(3 * (52 + (top - 52) * np.exp(-t / 0.05)))) * env(t, 0.002, 0.07)
    d += 0.3 * filt(noise(0.8), 'low', 380) * env(t, 0.03, 0.22)
    save(f'thud_{i}', d)

# --- Splash (tile into the sea): a fat rising "bloop", bubbles, a wet swish ------------------------------------
s = np.zeros(int(0.8 * SR))
tb = T(0.25)
place(s, 0, osc(170 + 420 * (1 - np.exp(-tb / 0.05))) * env(tb, 0.003, 0.08), 1.0)
place(s, 0, filt(noise(0.5), 'band', [400, 2600]) * env(T(0.5), 0.01, 0.12), 0.55)
for _ in range(7):
    tq = T(0.05)
    f0 = rng.uniform(600, 1400)
    place(s, rng.uniform(0.06, 0.45), osc(f0 * (1 + 1.2 * tq / 0.05)) * env(tq, 0.002, 0.015), rng.uniform(0.15, 0.35))
save('splash', s)

# --- KO: cartoon slide whistle down + a soft bump ---------------------------------------------------------------
k = np.zeros(int(1.0 * SR))
t = T(0.6)
fk = 1500 * np.exp(-t / 0.42) * (1 + 0.025 * np.sin(2 * np.pi * 7 * t))
place(k, 0, osc(fk) * env(t, 0.02, 0.5) + 0.08 * filt(noise(0.6), 'band', [1000, 3000]) * env(t, 0.02, 0.3), 0.8)
place(k, 0.55, np.tanh(2 * osc(110 * np.exp(-T(0.25) / 0.2)) * env(T(0.25), 0.002, 0.08)), 0.7)
save('ko', k)

# --- Power-up revealed: a marimba blip; picked up: a rising pentatonic run ----------------------------------------
save('blip', marimba(NOTE['E6'], 0.3, 0.12))
pk = np.zeros(int(0.65 * SR))
for i, n in enumerate(['C5', 'E5', 'G5', 'C6']):
    place(pk, i * 0.055, marimba(NOTE[n], 0.4, 0.15), 0.8 + 0.08 * i)
save('pickup', pk)

# --- Count 3-2-1: a low marimba bong on C5; GO: G5 + octave + horn stab -----------------------------------------
cnt = marimba(NOTE['C5'], 0.45, 0.2) + 0.4 * marimba(NOTE['C4'], 0.45, 0.25)
save('count', cnt)
go = marimba(NOTE['G5'], 0.8, 0.3) + 0.5 * marimba(NOTE['G4'], 0.8, 0.35)
go += 0.35 * (brass(NOTE['G4'], 0.8, 1600, 0.01) + brass(NOTE['D5'], 0.8, 1600, 0.01))
save('go', go)

# --- Win: marimba run up + a horn chord; lose: sad slide-trombone "wah wah wah waaah" ----------------------------
w = np.zeros(int(1.6 * SR))
for i, n in enumerate(['C5', 'D5', 'E5', 'G5', 'A5', 'C6']):
    place(w, i * 0.07, marimba(NOTE[n], 0.5, 0.18), 0.7)
for n in ['C4', 'E4', 'G4', 'C5']:
    place(w, 0.42, brass(NOTE[n], 1.1, 1700, 0.03, 0.006), 0.32)
save('win', w)
lo = np.zeros(int(2.0 * SR))
for i, (f, dur) in enumerate([(196.0, 0.36), (185.0, 0.36), (174.6, 0.36), (164.8, 0.95)]):
    t = T(dur)
    vib = 0.03 if i == 3 else 0.0
    ff = f * (1 + vib * np.sin(2 * np.pi * 5 * t) * np.minimum(1, t / 0.25))
    o = np.zeros_like(t)
    # the "wah": a formant that opens then closes over each note
    centre = 350 + 1100 * np.sin(np.pi * np.minimum(1, t / (dur * 0.9))) ** 1.5
    for n in range(1, 14):
        o += np.exp(-(((f * n) - centre) / 380) ** 2) / n ** 0.6 * osc(ff * n)
    place(lo, i * 0.38, o * env(t, 0.03, dur * 0.7) * (np.minimum(1, (dur - t) / 0.05)), 1.0)
save('lose', lo)

# --- UI: wooden clicks from the crate family ---------------------------------------------------------------------
save('click', woodblock(1700, 0.08, 0.02))
save('tick', woodblock(2300, 0.05, 0.01))

# --- The crowd: a murmur bed (seamless loop), an "ooh", a cheer, a groan, a "hey!" ------------------------------
dur, xf = 6.0, 0.8
bed = voices(dur + xf, 36, 170, VOWEL['ah'], syllables=3.0, breath=0.3, spread=0.35)
bed += 0.7 * voices(dur + xf, 24, 230, VOWEL['eh'], syllables=3.5, breath=0.3, spread=0.3)
bed = filt(bed, 'low', 2200)
n, nx = int(dur * SR), int(xf * SR)
head = bed[:nx] * np.linspace(0, 1, nx) + bed[n : n + nx] * np.linspace(1, 0, nx)
loop = np.concatenate([head, bed[nx:n]])
save('crowd_bed', loop, tail_ms=0, soft=True)
contour = lambda t: 1 + 0.22 * np.sin(np.pi * np.minimum(1, t / 1.3)) - 0.1 * (t / 1.6)
ooh = voices(1.6, 46, 175, VOWEL['oo'], contour, spread=0.3) * env(T(1.6), 0.25, 0.6)
save('crowd_ooh', ooh, soft=True)
up = lambda t: 1 + 0.12 * np.minimum(1, t / 0.3)
cheer = voices(2.4, 56, 250, VOWEL['ah'], up, spread=0.35) * env(T(2.4), 0.08, 0.9)
cheer += 1.6 * claps(2.4, 90, 0.15, 2.0) * np.sqrt(56) * 0.1
save('crowd_cheer', cheer, soft=True)
down = lambda t: 1 - 0.28 * np.minimum(1, t / 1.2)
groan = voices(1.5, 44, 180, VOWEL['oh'], down, spread=0.3) * env(T(1.5), 0.12, 0.55)
save('crowd_groan', groan, soft=True)
hey = voices(0.5, 50, 240, VOWEL['eh'], up, spread=0.3, breath=0.4) * env(T(0.5), 0.02, 0.14)
save('crowd_hey', hey, soft=True)
