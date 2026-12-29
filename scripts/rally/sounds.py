#!/usr/bin/env python3
"""Cuts the rally's recorded sounds (src/games/rally/assets/sounds/) from CC0 Freesound recordings.

Usage:  python3 scripts/rally/sounds.py <folder with the source recordings>
Inputs: <id>.mp3 per Freesound sound id in SOUNDS below (the "hq" preview from the sound's page), ffmpeg, numpy.

Loops are mono, high-passed, set to one level, crossfaded end into start and padded with PAD seconds of themselves on
both sides: game/scene-audio.ts loops [PAD, PAD + seconds], which stays seamless whatever delay the MP3 decoder adds.
The loop lengths here and in scene-audio.ts must match.
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

RATE = 44100
PAD = 0.2
CROSSFADE = 1.0
RMS_DB = -20.0

# name: (Freesound id, start s, length s, high-pass Hz, loop?, fade in s, fade out s)
SOUNDS = {
    'ambience-summer': (329371, 0.0, 40.0, 200, True, 0, 0),
    'ambience-birds': (723913, 0.0, 25.0, 250, True, 0, 0),
    'crowd-applause': (160493, 14.0, 20.0, 120, True, 0, 0),
    'crowd-cheer-1': (730908, 17.3, 8.5, 150, False, 0.2, 1.5),
    'crowd-cheer-2': (730908, 2.0, 8.5, 150, False, 1.0, 2.0),
    'gravel-roll': (341069, 0.0, 6.0, 80, True, 0, 0),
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


def level(x):
    x = x * 10 ** (RMS_DB / 20) / np.sqrt(np.mean(x ** 2))
    return np.tanh(x / 0.9) * 0.9  # soft ceiling for the odd peak


def main(src):
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (sid, start, seconds, highpass, looped, fade_in, fade_out) in SOUNDS.items():
        x = decode(Path(src) / f'{sid}.mp3', highpass)[int(start * RATE):]
        n = int(seconds * RATE)
        if looped:
            y = level(loop(x, n))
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
