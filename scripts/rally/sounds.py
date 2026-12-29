#!/usr/bin/env python3
"""Cuts the rally's recorded sounds (src/games/rally/assets/sounds/) from Freesound recordings (licences: THIRD-PARTY.md).

Usage:  python3 scripts/rally/sounds.py <folder with the source recordings>
Inputs: <id>.mp3 per Freesound sound id in SOUNDS below (the "hq" preview from the sound's page), ffmpeg, numpy.

Loops are mono, high-passed, set to one level, crossfaded end into start and padded with PAD seconds of themselves on
both sides: game/samples.ts loops [PAD, PAD + seconds], which stays seamless whatever delay the MP3 decoder adds.
The loop lengths here and in samples.ts must match.
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

RATE = 44100
PAD = 0.2
CROSSFADE = 1.0
GRAIN = 0.3
RMS_DB = -20.0

# name: (Freesound id, start s, length s, high-pass Hz, kind, fade in s, fade out s)
# kind: 'loop', 'shot', or 'grains' = a loop laid from random pieces of a recording too short to loop.
SOUNDS = {
    'ambience-summer': (434675, 0.0, 36.0, 300, 'loop', 0, 0),
    'ambience-pasture': (272458, 56.0, 40.0, 250, 'loop', 0, 0),
    'ambience-birds': (723913, 0.0, 25.0, 250, 'loop', 0, 0),
    'ambience-crickets': (522298, 20.0, 25.0, 300, 'loop', 0, 0),
    'ambience-city': (208502, 2.0, 30.0, 60, 'loop', 0, 0),
    'crowd-murmur': (129344, 2.0, 30.0, 150, 'loop', 0, 0),
    'crowd-applause': (462362, 0.25, 4.0, 120, 'shot', 0.25, 1.2),
    'crowd-cheer-1': (730908, 17.3, 8.5, 150, 'shot', 0.2, 1.5),
    'crowd-cheer-2': (730908, 2.0, 8.5, 150, 'shot', 1.0, 2.0),
    'gravel-roll': (685230, 78.0, 10.0, 80, 'loop', 0, 0),
    'tyre-squeal': (71739, 2.75, 5.0, 300, 'loop', 0, 0),
    'gravel-slide': (385934, 0.5, 4.0, 100, 'grains', 0, 0),
    'gravel-spin': (152657, 1.0, 4.0, 100, 'grains', 0, 0),
    'stone-1': (179341, 0.4, 0.3, 400, 'shot', 0.002, 0.2),
    'stone-2': (179341, 2.2, 0.35, 400, 'shot', 0.002, 0.25),
    'stone-3': (179341, 11.2, 0.4, 400, 'shot', 0.002, 0.3),
    'crash-1': (237375, 0.38, 1.8, 60, 'shot', 0.002, 1.0),
    'crash-2': (40158, 0.42, 1.7, 60, 'shot', 0.002, 0.8),
    'crash-3': (40158, 2.52, 0.7, 60, 'shot', 0.002, 0.4),
    'scrape': (530075, 0.2, 4.0, 150, 'grains', 0, 0),
    'splash': (563021, 0.5, 2.2, 80, 'shot', 0.05, 1.2),
    'wiper': (474897, 23.6, 1.2, 100, 'shot', 0.02, 0.05),
}

OUT = Path(__file__).resolve().parents[2] / 'src/games/rally/assets/sounds'


def decode(path, highpass):
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(RATE),
         '-af', f'highpass=f={highpass}', '-f', 'f32le', '-'],
        check=True, capture_output=True,
    ).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def loop(x, n):
    """`n` samples that run into themselves: the CROSSFADE after the end is faded into the start."""
    k = int(CROSSFADE * RATE)
    out = x[:n].copy()
    t = np.linspace(0, np.pi / 2, k)
    out[:k] = x[:k] * np.sin(t) + x[n:n + k] * np.cos(t)
    return out


def grains(x, n):
    """`n` samples that run into themselves, laid from overlapping GRAIN s pieces of the steady part of `x`."""
    rng = np.random.default_rng(1)
    g = int(GRAIN * RATE)
    steady = x[:int(0.6 * RATE)]
    out = np.zeros(n)
    for at in range(0, n, g // 2):
        start = rng.integers(0, len(steady) - g)
        piece = steady[start:start + g] * np.sin(np.linspace(0, np.pi, g))
        out[(at + np.arange(g)) % n] += piece
    return out


def level(x):
    x = x * 10 ** (RMS_DB / 20) / np.sqrt(np.mean(x ** 2))
    return np.tanh(x / 0.9) * 0.9  # soft ceiling for the odd peak


def main(src):
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (sid, start, seconds, highpass, kind, fade_in, fade_out) in SOUNDS.items():
        x = decode(Path(src) / f'{sid}.mp3', highpass)[int(start * RATE):]
        n = int(seconds * RATE)
        if kind != 'shot':
            y = level(loop(x, n) if kind == 'loop' else grains(x, n))
            p = int(PAD * RATE)
            y = np.concatenate([y[-p:], y, y[:p]])
        else:
            y = level(x[:n])
            a, b = int(fade_in * RATE), int(fade_out * RATE)
            y[:a] *= np.linspace(0, 1, a)
            y[-b:] *= np.linspace(1, 0, b)
        out = OUT / f'{name}.mp3'
        subprocess.run(
            ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-',
             '-map_metadata', '-1', '-codec:a', 'libmp3lame', '-q:a', '5', str(out)],
            input=y.astype(np.float32).tobytes(), check=True,
        )
        print(f'{out.name}: {out.stat().st_size // 1024} KB')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
