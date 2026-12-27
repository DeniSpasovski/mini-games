"""Kaboom sounds, synthesised offline (no source files) -> mono OGG in src/games/kaboom/assets/audio/.

Usage: python -I scripts/kaboom/bake-sfx.py [out dir]
Direction: src/games/kaboom/SOUND-DIRECTION.md (the Bowl Band: a brass and drum band in the stone bowl, punchy blasts first).
Every sound is built here from oscillators, pitch sweeps, additive brass, modal drums, shaped noise and formant voices, then
levelled to one loudness (TARGET_LA) and encoded; prints each sound's loudness and band split.
Seeded: the same script makes the same files.
"""
import sys, pathlib
import numpy as np, av
from scipy.signal import butter, fftconvolve, sosfilt

SR = 32000
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'src/games/kaboom/assets/audio')
out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(321)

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


def aweight(d):
    """A-weighting in the frequency domain (fine for short clips)."""
    f2 = np.fft.rfftfreq(len(d), 1 / SR) ** 2
    ra = 12194**2 * f2**2 / ((f2 + 20.6**2) * np.sqrt((f2 + 107.7**2) * (f2 + 737.9**2)) * (f2 + 12194**2) + 1e-30)
    return np.fft.irfft(np.fft.rfft(d) * ra * 10 ** (2 / 20), len(d))


def loud(d, win=0.3):
    """Loudest `win` seconds, A-weighted, dBFS (the momentary max the mix is levelled by)."""
    a = aweight(d) ** 2
    k = min(int(win * SR), len(a))
    return 10 * np.log10(max(np.convolve(a, np.ones(k) / k, 'valid').max(), 1e-12))


def band_share(d, lo, hi):
    p = np.abs(np.fft.rfft(d)) ** 2
    f = np.fft.rfftfreq(len(d), 1 / SR)
    return p[(f >= lo) & (f < hi)].sum() / p.sum()


def compress(d, thr_db=-18, ratio=4, ms=5):
    """A bus compressor: RMS follower (`ms`), gain cut above `thr_db` (relative to the peak) at `ratio`:1."""
    d = norm(d, 1)
    e = np.sqrt(np.maximum(sosfilt(butter(1, 1000 / (2 * np.pi * ms), 'low', fs=SR, output='sos'), d * d), 1e-12))
    over = np.maximum(0, 20 * np.log10(e) - thr_db)
    return d * 10 ** (-over * (1 - 1 / ratio) / 20)


# Every sound is levelled to this loudness (A-weighted, 300 ms max, dBFS), peaks capped at PEAK: the mix is `MIX` in game/audio.ts.
TARGET_LA = -16.0
PEAK = 0.89
rows = []


def save(name, d, tail_ms=30, soft=False, quality=3):
    """`soft`: level by the body, not by rare spikes (crowds): tanh-limit everything above the 99.9th percentile.
    `quality`: Vorbis quality 0-10 (None = the encoder's default bitrate)."""
    if soft:
        d = np.tanh(d / np.percentile(np.abs(d), 99.9))
    n = min(int(tail_ms / 1000 * SR), len(d) // 2)
    if n:
        d = d.copy()
        d[-n:] *= np.linspace(1, 0, n)
    d = d * 10 ** ((TARGET_LA - loud(d)) / 20)
    if np.abs(d).max() > PEAK:
        d = norm(d, PEAK)
    c = av.open(str(out / f'{name}.ogg'), 'w', container_options={'fflags': '+bitexact'})  # no random stream id
    s = c.add_stream('libvorbis', rate=SR)
    s.layout = 'mono'
    if quality is not None:
        s.options = {'flags': '+qscale', 'global_quality': str(quality * 118)}  # 118 = one Vorbis quality step
    f = av.AudioFrame.from_ndarray((d[None] * 32767).astype(np.int16), format='s16p', layout='mono')
    f.sample_rate = SR
    for p in s.encode(f):
        c.mux(p)
    for p in s.encode(None):
        c.mux(p)
    c.close()
    rows.append((name, len(d) / SR, (out / f'{name}.ogg').stat().st_size, loud(d),
                 loud(filt(d, 'high', 180, 4)), 20 * np.log10(np.abs(d).max()), band_share(d, 0, 150)))


LOOP_PAD = 0.05  # `LOOP_PAD_S` in game/audio.ts


def crossfade(d, n, nx):
    """`n` samples that loop: the `nx` past the end fade into the start (equal power, for noise)."""
    x = np.linspace(0, np.pi / 2, nx)
    return np.concatenate([d[:nx] * np.sin(x) + d[n : n + nx] * np.cos(x), d[nx:n]])


def save_loop(name, d, soft=False, quality=3):
    """A loop with `LOOP_PAD` s of itself wrapped round both ends: the player loops inside, past the encoder's edges."""
    k = int(LOOP_PAD * SR)
    save(name, np.concatenate([d[-k:], d, d[:k]]), tail_ms=0, soft=soft, quality=quality)


def thump(top, low, drop, decay, drive=4.0, dur=1.0):
    """A kick: a sine falling `top` -> `low` Hz (`drop` s), driven into tanh so its harmonics carry it on small speakers."""
    t = T(dur)
    return np.tanh(drive * osc(low + (top - low) * np.exp(-t / drop)) * env(t, 0.001, decay)) / np.tanh(drive)


def roar(lo, hi, decay, dur=1.0, attack=0.003):
    """Band-passed noise, saturated: the body of a blast."""
    b = norm(filt(noise(dur), 'band', [lo, hi]), 1) * env(T(dur), attack, decay)
    return np.tanh(2.5 * b) / np.tanh(2.5)


def db(x):
    return 10 ** (x / 20)


# --- Blast: crack + saturated thump + noise roar + a toy "bwom" in key + sub + short rumble tail -------------------
# (SOUND-DIRECTION.md -> The blast recipe; four variants, each a different toy note and kick)
for i, (toy, top, rate) in enumerate([('C3', 230, 1.0), ('G2', 210, 0.94), ('A2', 245, 1.04), ('D3', 220, 0.98)]):
    dur = 1.1
    t = T(dur)
    b = np.zeros(len(t))
    crack = norm(filt(noise(0.03), 'high', 1500, 4), 1) * env(T(0.03), 0.0005, 0.012)
    crack[:16] += 0.5 * np.linspace(1, 0, 16)
    place(b, 0, crack, db(-8))
    place(b, 0, thump(top, 85 * rate, 0.035, 0.12, 5.0), db(-4))
    # the punch small speakers play: the same drop an octave and a fifth up, short
    place(b, 0, thump(2 * top, 2 * 85 * rate, 0.03, 0.07, 4.0), db(-2))
    place(b, 0, roar(150, 1000, 0.16), 1.0)
    f0 = {'C3': 130.81, 'G2': 98.0, 'A2': 110.0, 'D3': 146.83}[toy]
    toyv = np.tanh(3 * osc(2 * f0 * (1 + 0.335 * np.exp(-t / 0.05)))) * env(t, 0.005, 0.2)
    place(b, 0.004, toyv, db(-10))
    place(b, 0, osc(38 + 22 * np.exp(-t / 0.08)) * env(t, 0.002, 0.22), db(-12))
    tail = norm(filt(filt(noise(dur), 'low', 500), 'high', 80), 1) * env(t, 0.04, 0.3)
    place(b, 0.02, tail, db(-14))
    for k in range(3):
        tp = T(0.12)
        plop = osc(rng.uniform(220, 360) * (1 + 0.5 * np.exp(-tp / 0.01))) * env(tp, 0.002, 0.025)
        place(b, rng.uniform(0.18, 0.6), plop, db(-20 - 3 * k))
    b = filt(b, 'high', 30)
    save(f'boom_{i}', np.tanh(2.5 * compress(b)), tail_ms=80, quality=None)

# --- Crate: one dry low-mid crunch, no rattle ---------------------------------------------------------------------
for i, f in enumerate([170, 200, 235]):
    c = np.zeros(int(0.25 * SR))
    place(c, 0, modal(f, [1, 2.3, 3.7], [1, 0.5, 0.25], [0.05, 0.03, 0.02], 0.2, 0.0), 1.0)
    place(c, 0, norm(filt(noise(0.08), 'band', [250, 2500]), 1) * env(T(0.08), 0.001, 0.025), 0.8)
    save(f'crate_{i}', np.tanh(2 * c))

# --- TNT placed: soft low thunk + a short fuse hiss ---------------------------------------------------------------
pl = np.zeros(int(0.35 * SR))
place(pl, 0, thump(260, 140, 0.02, 0.04, 2.5, 0.2), 1.0)
place(pl, 0, modal(392.0, [1, 1.58], [1, 0.4], [0.04, 0.025], 0.12, 0.05), 0.35)
place(pl, 0.06, filt(noise(0.2), 'high', 4500) * env(T(0.2), 0.03, 0.06), 0.12)
save('place', pl)

# --- Wall thud: the blast's thump and roar, no crack or toy: a heavy low "dum" ---------------------------------------
for i, top in enumerate([150, 135]):
    t = T(0.8)
    d = db(-3) * thump(top, 75, 0.035, 0.15, 5.0, 0.8) + db(-2) * thump(2 * top, 150, 0.03, 0.07, 4.0, 0.8)
    d += db(-3) * roar(120, 700, 0.2, 0.8, 0.005) + db(-12) * osc(36 + 20 * np.exp(-t / 0.08)) * env(t, 0.002, 0.22)
    save(f'thud_{i}', np.tanh(2 * compress(d)), tail_ms=60)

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

# --- The band ------------------------------------------------------------------------------------------------------
BEAT = 0.5  # 120 BPM (`BEAT_S` in game/fuse-beat.ts)
band_rng = np.random.default_rng(120)


def hz(note):
    """'C4', 'Ab3' ... -> Hz."""
    semi = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}[note[0]] - ('b' in note)
    return 440 * 2 ** ((semi - 9) / 12 + int(note[-1]) - 4)


def horn(note, dur, cut, attack=0.025, players=2, vib=0.004, bend=None):
    """A brass section on one note: harmonics open with the breath (the louder, the brighter), a small scoop into the note,
    players a few cents and milliseconds apart. `cut` = brightness (Hz), `bend(t)` = pitch factor (slides)."""
    f, rel = hz(note), 0.07
    t = T(dur + rel)
    o = np.zeros_like(t)
    for _ in range(players):
        late = band_rng.uniform(0, 0.012)
        tt = np.maximum(0, t - late)
        e = np.minimum(1, tt / attack) ** 1.5 * (0.72 + 0.28 * np.exp(-tt / 0.12)) * np.clip((dur + rel - t) / rel, 0, 1)
        wob = 1 + vib * np.sin(2 * np.pi * 5.2 * t + band_rng.uniform(0, 6)) * np.clip((t - 0.2) / 0.25, 0, 1)
        ff = f * 2 ** (band_rng.uniform(-6, 6) / 1200) * (1 - 0.035 * np.exp(-tt / 0.025)) * wob * (bend(t) if bend else 1)
        ph = 2 * np.pi * np.cumsum(ff) / SR
        for n in range(1, int(min(2.6 * cut, SR / 2.3) / f) + 1):
            o += e * n**-0.55 / (1 + (n * ff / (cut * (0.3 + 0.7 * e))) ** 4) * np.sin(n * ph)
    return np.tanh(0.9 * norm(o, 1))


def chord(notes, dur, cut, **kw):
    return norm(sum(horn(n, dur, cut, **kw) for n in notes), 1)


def bass_drum(dur=0.5):
    """A marching bass drum: mostly the 120-250 Hz head and the felt beater (small speakers), a little low end under it."""
    felt = norm(filt(band_rng.standard_normal(int(0.06 * SR)), 'band', [250, 1100]), 1) * env(T(0.06), 0.002, 0.014)
    o = 0.4 * thump(120, 72, 0.03, 0.12, 1.8, dur) + 0.75 * thump(250, 135, 0.02, 0.07, 2.0, dur)
    o[: len(felt)] += 0.4 * felt
    return norm(o, 1)


def snare(dur=0.2, decay=0.06):
    n = norm(filt(band_rng.standard_normal(int(dur * SR)), 'band', [700, 4200]), 1) * env(T(dur), 0.001, decay)
    return 0.6 * n + 0.6 * modal(185, [1, 1.7], [1, 0.5], [0.05, 0.03], dur, 0)


def cymbal(dur=1.4, decay=0.45):
    n = norm(filt(band_rng.standard_normal(int(dur * SR)), 'band', [2500, 9000]), 1)
    return n * env(T(dur), 0.004, decay)


def roll(dur):
    """A snare roll that swells."""
    o = np.zeros(int((dur + 0.2) * SR))
    for i in range(int(dur / 0.0625)):
        place(o, i * 0.0625, snare(), 0.25 + 0.75 * i * 0.0625 / dur)
    return o


bowl_t = T(0.7)
BOWL = filt(band_rng.standard_normal(len(bowl_t)), 'low', 2600) * np.exp(-bowl_t / 0.13)
BOWL[: int(0.012 * SR)] = 0
BOWL /= np.sqrt((BOWL**2).sum())


def room(d, wet=0.22):
    """The stone bowl: a short dark tail (the length stays)."""
    return d + wet * fftconvolve(d, BOWL)[: len(d)]


C5CHORD = ['C4', 'E4', 'G4', 'C5']


def head(buf, unit, held, at=0.0, cut=1900):
    """The theme's head: C C C E-G C, one `unit` (s) per knock, the last note `held` s long."""
    for i in range(3):
        place(buf, at + i * unit, horn('C4', 0.62 * unit, cut, 0.015), 0.8)
    place(buf, at + 3 * unit, horn('E4', 0.42 * unit, cut, 0.012), 0.8)
    place(buf, at + 3.5 * unit, horn('G4', 0.42 * unit, cut, 0.012), 0.85)
    place(buf, at + 4 * unit, horn('C5', held, cut * 1.15, 0.015, 3, 0.007), 1.0)


# Chain link: a tuba-and-trombone "pomp" on C4 (pitched up the scale at run time)
b = np.zeros(int(0.26 * SR))
place(b, 0, horn('C4', 0.09, 1100, 0.006), 0.8)
tp = T(0.2)
place(b, 0, osc(hz('C4') * (1 + 0.5 * np.exp(-tp / 0.012))) * env(tp, 0.002, 0.07), 0.9)
save('pop', b)

# KO: the trombones fall off a cliff, a bass drum catches them
b = np.zeros(int(1.0 * SR))
for n in ['G3', 'C4']:
    place(b, 0, horn(n, 0.55, 1300, 0.02, 2, 0.0, lambda t: 2 ** (-1.1 * np.clip((t - 0.1) / 0.5, 0, 1) ** 1.4)), 0.6)
place(b, 0.58, bass_drum(0.4), 0.9)
save('ko', room(b))

# Power-up shown: one muted trumpet "dit"; picked up: the theme's "ka-BOOM" (E G C)
b = np.zeros(int(0.3 * SR))
place(b, 0, horn('G4', 0.07, 1500, 0.008, 1), 1)
save('blip', room(b))
b = np.zeros(int(0.75 * SR))
place(b, 0, horn('E4', 0.07, 2100, 0.008), 0.8)
place(b, 0.09, horn('G4', 0.07, 2100, 0.008), 0.85)
place(b, 0.18, horn('C5', 0.26, 2500, 0.01), 1)
save('pickup', room(b))

# Count: the theme's knock, low brass + bass drum; GO: the C chord with cymbal
b = np.zeros(int(0.6 * SR))
place(b, 0, chord(['C3', 'C4'], 0.2, 1200, attack=0.012), 0.9)
place(b, 0, bass_drum(0.4), 0.6)
save('count', room(b))
b = np.zeros(int(1.3 * SR))
place(b, 0, chord(['C3'] + C5CHORD, 0.6, 2200, attack=0.012), 1)
place(b, 0, bass_drum(), 0.7)
place(b, 0, cymbal(1.2, 0.35), 0.3)
save('go', room(b), tail_ms=80)

# Round won: the head in double time; match won: the same + a held chord, roll and cymbal
b = np.zeros(int(1.8 * SR))
head(b, 0.25, 0.4)
place(b, 1.0, chord(['C3', 'E3', 'G3'], 0.4, 1200), 0.7)
for i in range(3):
    place(b, i * 0.25, snare(), 0.3)
place(b, 1.0, bass_drum(), 0.6)
save('round_win', room(b), tail_ms=80)
b = np.zeros(int(3.2 * SR))
head(b, 0.25, 1.5, cut=2200)
place(b, 1.0, chord(['C2', 'C3', 'E3', 'G3', 'E4', 'G4'], 1.5, 1700), 1.0)
place(b, 0.5, roll(0.5), 0.35)
for i in range(3):
    place(b, i * 0.25, bass_drum(0.24), 0.45)
place(b, 1.0, bass_drum(), 0.8)
place(b, 1.0, cymbal(1.8, 0.6), 0.35)
place(b, 2.5, chord(['C3'] + C5CHORD, 0.18, 2200, attack=0.01), 1.0)
place(b, 2.5, bass_drum(), 0.8)
save('win', room(b), tail_ms=120)


# Lost: three Cs, then a slide down through A flat to a low C (short for a round, with a minor chord for the match)
def droop(dur):
    fall = 2 ** (-8 / 12)
    return lambda t: 1 - (1 - fall) * np.clip((t - 0.25 * dur) / (0.5 * dur), 0, 1) ** 1.3


b = np.zeros(int(1.9 * SR))
for i in range(3):
    place(b, i * 0.25, horn('C4', 0.15, 1000, 0.02), 0.8)
place(b, 0.75, horn('Ab3', 0.85, 1100, 0.03, 2, 0.012, droop(0.85)), 1)
save('round_lose', room(b), tail_ms=80)
b = np.zeros(int(3.2 * SR))
for i in range(3):
    place(b, i * 0.38, chord(['C4', 'Eb4'], 0.24, 1000, attack=0.02), 0.8)
place(b, 1.14, horn('Ab3', 1.2, 1200, 0.03, 3, 0.016, droop(1.2)), 1)
place(b, 2.45, chord(['C2', 'C3', 'Eb3'], 0.4, 800), 0.9)
place(b, 2.45, bass_drum(), 0.7)
save('lose', room(b), tail_ms=120)

# Sudden death: the low brass alarm, a half step apart, over a roll
b = np.zeros(int(2.2 * SR))
for i in range(4):
    place(b, i * BEAT, chord(['Db3', 'Ab3', 'Db4'] if i % 2 else ['C3', 'G3', 'C4'], 0.34, 1500, attack=0.015), 0.9)
    place(b, i * BEAT, bass_drum(0.4), 0.6)
place(b, 0, roll(2.0), 0.3)
save('siren', room(b), tail_ms=80)

# UI: a stick on a damped drum head
for name, f, d in [('click', 330, 0.022), ('tick', 440, 0.012)]:
    b = modal(f, [1, 1.6, 2.3], [1, 0.4, 0.2], [d, d * 0.7, d * 0.5], 0.09, 0) * np.minimum(1, T(0.09) / 0.0015)
    save(name, b)

# --- Fuse: a soft stick-and-hat tick, and one sizzle loop -----------------------------------------------------------
tt = T(0.09)
b = osc(np.full(len(tt), hz('G4'))) * env(tt, 0.002, 0.018)
b += 0.5 * norm(filt(band_rng.standard_normal(len(tt)), 'band', [2500, 6000]), 1) * env(tt, 0.002, 0.012)
save('fuse_tick', b)
n, nx = int(2 * SR), int(0.3 * SR)
grain = np.convolve(band_rng.uniform(0, 1, n + nx) ** 60, np.exp(-T(0.02) / 0.005), 'same')
sizz = filt(band_rng.standard_normal(n + nx), 'band', [1800, 6000]) * (0.5 + 0.5 * grain / grain.max())
save_loop('fuse_sizzle', crossfade(sizz, n, nx), soft=True)

# --- Music: four stems that loop in step (SOUND-DIRECTION.md -> The theme) -----------------------------------------------
BAR = 4 * BEAT
TRIAD = {'C': ('C2', 'G2', ['E3', 'G3', 'C4']), 'Am': ('A2', 'E2', ['E3', 'A3', 'C4']), 'G': ('G2', 'D2', ['D3', 'G3', 'B3']),
         'F': ('F2', 'C2', ['F3', 'A3', 'C4'])}
BARS = [[c] for c in 'C C Am G C C F G F C F G C C'.split()] + [['F', 'G'], ['C']]
# (bar, beat, beats long, note)
HEAD = [(0, 0, 0.7, 'C4'), (0, 1, 0.7, 'C4'), (0, 2, 0.7, 'C4'), (0, 3, 0.42, 'E4'), (0, 3.5, 0.42, 'G4')]
TUNE = HEAD + [(1, 0, 2.4, 'C5')]
TUNE += [(2, 0, 0.7, 'A4'), (2, 1, 0.7, 'A4'), (2, 2, 0.7, 'A4'), (2, 3, 0.42, 'G4'), (2, 3.5, 0.42, 'E4'), (3, 0, 2.4, 'D4')]
TUNE += [(4 + r, b, d, n) for r, b, d, n in HEAD] + [(5, 0, 0.8, 'C5'), (5, 1, 0.8, 'D5'), (5, 2, 1.6, 'E5')]
TUNE += [(6, 0, 0.42, 'D5'), (6, 0.5, 0.42, 'C5'), (6, 1, 0.8, 'A4'), (6, 2, 0.8, 'C5'), (6, 3, 0.8, 'A4'), (7, 0, 2.6, 'G4')]
TUNE += [(8, 0, 1.3, 'A4'), (8, 1.5, 0.42, 'C5'), (8, 2, 1.6, 'A4'), (9, 0, 1.3, 'G4'), (9, 1.5, 0.42, 'C5'), (9, 2, 1.6, 'G4')]
TUNE += [(10, 0, 1.3, 'A4'), (10, 1.5, 0.42, 'C5'), (10, 2, 1.6, 'D5'), (11, 0, 0.8, 'D5'), (11, 1, 0.8, 'B4'), (11, 2, 1.6, 'G4')]
TUNE += [(12 + r, b, d, n) for r, b, d, n in HEAD] + [(13, 0, 2.4, 'C5')]
TUNE += [(14, 0, 0.8, 'A4'), (14, 1, 0.8, 'C5'), (14, 2, 0.8, 'D5'), (14, 3, 0.8, 'B4'), (15, 0, 0.8, 'C5'), (15, 1, 0.5, 'C5')]


def wrap(buf, dur):
    """The part past the loop's end (tails) comes back in at its start."""
    n = int(dur * SR)
    o = buf[:n].copy()
    o[: len(buf) - n] += buf[n:]
    return o


def stem(bars):
    return np.zeros(int((bars * BAR + 1.5) * SR))


low = stem(16)
for i, bar in enumerate(BARS):
    for h in range(2):
        root, fifth, triad = TRIAD[bar[-1] if h else bar[0]]
        at = i * BAR + 2 * h * BEAT
        place(low, at, horn(fifth if h and len(bar) == 1 else root, 0.3, 620, 0.02, 1, 0), 1.0)
        place(low, at + BEAT, chord(triad, 0.13, 1100, attack=0.012), 0.5)
        if i % 4 == 3 and h:
            place(low, at + 1.5 * BEAT, chord(triad, 0.13, 1100, attack=0.012), 0.5)
save_loop('music_low', wrap(room(low), 16 * BAR), quality=1)
tune = stem(16)
for bar, beat, beats, note in TUNE:
    place(tune, bar * BAR + beat * BEAT, horn(note, beats * BEAT, 1700, 0.018, 2, 0.006), 0.9)
save_loop('music_tune', wrap(room(tune), 16 * BAR), quality=1)
drums = stem(4)
for i in range(4):
    for beat in (0, 2):
        place(drums, i * BAR + beat * BEAT, bass_drum(), 1.0)
    for beat, g in [(1, 0.5), (1.75, 0.16), (2.5, 0.16), (3, 0.5)] + ([(3.25, 0.22), (3.5, 0.3), (3.75, 0.38)] if i == 3 else []):
        place(drums, i * BAR + beat * BEAT, snare(), g)
place(drums, 0, cymbal(1.2, 0.3), 0.14)
save_loop('music_drums', wrap(room(drums), 4 * BAR), quality=1)


def clap_hit():
    """A stand full of hands: a soft, wide, low clap."""
    o = np.zeros(int(0.14 * SR))
    for _ in range(30):
        c = filt(band_rng.standard_normal(int(0.02 * SR)), 'band', [500, 2000]) * env(T(0.02), 0.001, 0.006)
        place(o, abs(band_rng.normal(0, 0.014)), c, band_rng.uniform(0.4, 1))
    return norm(o, 1)


crowd = stem(4)
CLAPS = [(b, k) for b in range(3) for k in (1, 3)] + [(3, 0), (3, 1), (3, 2), (3, 2.5)]
for bar, beat in CLAPS:
    place(crowd, bar * BAR + beat * BEAT, clap_hit(), 0.6)
shout = voices(0.4, 40, 230, VOWEL['eh'], lambda t: 1 + 0.1 * np.minimum(1, t / 0.1), spread=0.3) * env(T(0.4), 0.02, 0.11)
place(crowd, 3 * BAR + 3 * BEAT, norm(shout, 1), 0.9)
save_loop('music_crowd', wrap(room(crowd), 4 * BAR), quality=1)

# --- Critter voices: one throat each (base note, throat size, roughness, breath, stutter Hz + depth) -----------------------
CREW = {
    'mole': ('G4', 1.35, 0.1, 0.05, 0, 0),
    'badger': ('G2', 0.85, 0.75, 0.15, 0, 0),
    'beaver': ('C4', 1.05, 0.25, 0.08, 13, 0.7),
    'hedgehog': ('G5', 1.6, 0.0, 0.2, 0, 0),
    'armadillo': ('G3', 1.0, 0.5, 0.3, 0, 0),
    'raccoon': ('E4', 1.2, 0.15, 0.08, 19, 0.6),
    'capybara': ('C3', 0.75, 0.05, 0.05, 0, 0),
    'otter': ('C5', 1.4, 0.0, 0.08, 7, 0.35),
}
FORMANTS = {'oo': (330, 800, 2300), 'oh': (520, 900, 2450), 'ah': (760, 1200, 2600)}


def throat(who, dur, pitch, vowels, e):
    """One critter's call: harmonics of a pitch curve (factor of its base note) through formants gliding over `vowels`."""
    note, size, rough, breath, st, depth = CREW[who]
    t = T(dur)
    jit = sosfilt(butter(1, 40, 'low', fs=SR, output='sos'), band_rng.standard_normal(len(t)))
    f = hz(note) * pitch * (1 + rough * 0.05 * jit / jit.std())
    trill = np.sin(2 * np.pi * st * t) if st else np.zeros_like(t)
    f = f * (1 + 0.06 * depth * trill)
    ks = np.linspace(0, 1, len(vowels))
    fm = [np.interp(t / dur, ks, [FORMANTS[v][k] * size for v in vowels]) for k in range(3)]
    gain = lambda x: sum(g * np.exp(-(((x - c) / (w * size)) ** 2)) for g, c, w in zip((1, 0.7, 0.3), fm, (190, 230, 400))) + 0.04
    ph = 2 * np.pi * np.cumsum(f) / SR
    o = np.zeros_like(t)
    for n in range(1, int(5500 / f.min()) + 1):
        o += np.where(n * f < 6500, gain(n * f), 0) * n**-0.5 * np.sin(n * ph)
    o = norm(o, 1)
    o *= 1 - rough * 0.6 * (0.5 + 0.5 * np.sin(ph / 2 + 0.6 * np.sin(2 * np.pi * 31 * t)))  # a growl: every second pulse weaker
    air = norm(filt(band_rng.standard_normal(len(t)), 'band', [700 * size, 3500]), 1)
    return np.tanh(1.5 * (o + breath * air) * e * (1 - depth * (0.5 - 0.5 * trill)))


for who, spec in CREW.items():
    slow = {'capybara': 1.25, 'badger': 1.1, 'hedgehog': 0.8, 'otter': 0.85}.get(who, 1.0)
    d = 0.6 * slow
    x = T(d) / d
    up = 1 + 0.6 * np.minimum(1, x / 0.15)
    save(f'{who}_ko', throat(who, d, up * 2 ** (-1.5 * np.clip((x - 0.2) / 0.8, 0, 1) ** 1.2), ['oh', 'ah', 'ah', 'oh', 'oo'],
                             np.minimum(1, x / 0.05) * (1 - x) ** 0.7), tail_ms=40)
    d = 0.62 * slow
    x = T(d) / d
    hop = np.where(x < 0.3, 1 + 0.12 * x / 0.3, 1.5 * (1 - 0.14 * np.clip((x - 0.55) / 0.45, 0, 1)))
    hop = sosfilt(butter(1, 22, 'low', fs=SR, output='sos'), hop - 1) + 1
    gap = 1 - 0.85 * np.exp(-(((x - 0.3) / 0.045) ** 2))
    save(f'{who}_win', throat(who, d, hop, ['oo', 'oo', 'oh', 'oo', 'oo'], np.minimum(1, x / 0.06) * gap * np.minimum(1, (1 - x) / 0.4)))
    d = 0.24 * slow
    x = T(d) / d
    save(f'{who}_up', throat(who, d, 1 + 0.35 * x, ['oh', 'ah'], np.minimum(1, x / 0.1) * np.minimum(1, (1 - x) / 0.5)))

# --- The crowd: a murmur bed (seamless loop), an "ooh", a cheer, a groan, a "hey!" ------------------------------
dur, xf = 6.0, 0.8
bed = voices(dur + xf, 36, 170, VOWEL['ah'], syllables=3.0, breath=0.3, spread=0.35)
bed += 0.7 * voices(dur + xf, 24, 230, VOWEL['eh'], syllables=3.5, breath=0.3, spread=0.3)
bed = filt(bed, 'low', 2200)
n, nx = int(dur * SR), int(xf * SR)
save_loop('crowd_bed', crossfade(bed, n, nx), soft=True)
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

print(f"{'sound':14s} {'s':>5s} {'bytes':>7s} {'LA':>6s} {'LA>180':>6s} {'peak':>6s} {'<150Hz':>6s}")
for n, dur, size, la, ls, pk, lo in rows:
    print(f'{n:14s} {dur:5.2f} {size:7d} {la:6.1f} {ls:6.1f} {pk:6.1f} {lo:6.0%}')
