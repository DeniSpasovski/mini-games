# 3, 2, 1 Kabooom sound direction

**The Bowl Band.** A stadium brass and drum band plays in the stone bowl: it plays the fuse, the count, the wins and the losses,
the crowd claps along, and every blast is the hit of the show. Built by `scripts/kaboom/bake-sfx.py`, mixed in `game/audio.ts`
(`DETAILS.md` -> Audio).

## Pillars

1. **Blast is king.** The loudest sound by a clear margin; the band, the crowd and the voices duck under it.
2. **One band.** Every pitched sound is a brass or drum player of the band; no stock stingers from elsewhere.
3. **One tune.** Menu, count, round win, match win and loss all quote the same six notes.
4. **One clock.** 120 BPM: a bar is 2 s = the Normal and Hard fuse. Fuse ticks fall on the band's sixteenths, so many TNT tick as
   one drummer, never as clatter.
5. **Round and dry.** No wood clicks, rattles or bright debris: low-mid sounds that read in a 40-TNT chain.

## The theme

C major, 120 BPM, 4/4. The head is the game's name: three knocks, a pick-up, the hit.

| Beat  | 1   | 2   | 3   | 4 / 4+  | 5 (next bar) |
| ----- | --- | --- | --- | ------- | ------------ |
| Note  | C4  | C4  | C4  | E4 / G4 | C5, held     |
| Words | 3   | 2   | 1   | ka- /   | BOOOM        |

- **Count:** 3, 2, 1 = the three Cs, GO = the C5 chord. **Round win:** the head in double time. **Match win:** the same + a held chord.
- **Loss:** three Cs, then the trombones slide down through A flat to a low C. **Pickup:** only the "ka-BOOM" (E G C).
- **Loop:** 16 bars (32 s), `C C Am G | C C F G | F C F G | C C F-G C`; the head opens bars 1, 5 and 13.

## The band

| Player           | Role                                                                    |
| ---------------- | ----------------------------------------------------------------------- |
| Tuba             | "oom" on 1 and 3; the chain run (one scale step up per link)            |
| Low brass        | "pah" chords off the beat; count, GO, KO fall, loss, sudden-death alarm |
| Trumpets         | the tune, pickups                                                       |
| Bass drum, snare | the march; the count's knock                                            |
| Hi-hat (soft)    | the fuse tick                                                           |
| Cymbals          | GO, match win, the top of the loop                                      |
| Crowd            | claps and "hey!" on the beat when excited; murmur, ooh, cheer, groan    |

- **Stems:** `music_low` (tuba + chords), `music_tune`, `music_drums`, `music_crowd` start together and loop in step; only their levels
  change. Menu: tune up, drums light. Match: low + drums, tune in the back, crowd with its excitement. Sudden death: all up.
- The band rests during the count, the round result and pause (it resumes at the bar it stopped in), so a stinger never fights the loop.

## Fuse

- **Sizzle:** one soft noise loop for all TNT, louder with the number and nearness of burning TNT.
- **Tick:** one voice for all TNT: beats, then eighths under 1 s, sixteenths under 0.5 s, rising in level and pitch. The TNT that
  matters most (near you, about to blow) sets it; it stops the moment that TNT goes off, early or not.

## Voices

Short, synthesised, wordless; one throat model (pitch, formants, roughness) per critter. KO = a falling yelp of the critter that flew;
win = the round winner's whoop; power-up = a small "oh!", yours only.

Mole: small nasal squeak. Badger: gruff growl. Beaver: buzzy stutter. Hedgehog: tiny high peep. Armadillo: dry, raspy tenor. Raccoon: fast
trill. Capybara: deep, round, unhurried. Otter: bright, bouncy chirp.

## The blast recipe (`boom_0..3`, about 1 s)

| Layer | What                                                                    | Band      | Envelope                    | Level  |
| ----- | ----------------------------------------------------------------------- | --------- | --------------------------- | ------ |
| Crack | high-passed noise burst + a short click                                 | 1.5-8 kHz | 0.5 ms attack, 12 ms decay  | -8 dB  |
| Roar  | band-passed noise, saturated: the body                                  | 150-1 kHz | 3 ms attack, 160 ms decay   | 0 dB   |
| Punch | sine kick 460 -> 170 Hz (30 ms drop), driven into tanh                  | 170-1 kHz | 1 ms attack, 70 ms decay    | -2 dB  |
| Thump | sine kick 230 -> 85 Hz, driven into tanh (its harmonics imply the bass) | 85-700 Hz | 1 ms attack, 120 ms decay   | -4 dB  |
| Toy   | a rubbery "bwom" in key (C4 / G3 / A3 / D4), drops a fourth, clipped    | 200-1 kHz | 5 ms attack, 200 ms decay   | -10 dB |
| Sub   | sine 60 -> 38 Hz (headphones)                                           | 38-60 Hz  | 2 ms attack, 220 ms decay   | -12 dB |
| Tail  | low-passed rumble + 3 soft low rubble "plops" (not wood clicks)         | 80-500 Hz | 40 ms fade in, 300 ms decay | -14 dB |

- **Targets (met):** about half the energy above 150 Hz; the loudest sound in game by 4 dB (A-weighted, 300 ms window),
  also through a 180 Hz high-pass (small-speaker check).
- **Variation:** 4 variants, +-5 % pitch, +-1.5 dB; longer arms = lower and louder; merged blasts (`BLAST_MERGE_S`) add level,
  the limiter holds it.

## Mix

In-game loudness against a lone near blast (A-weighted, 300 ms). The bake levels every file to one loudness, so `MIX` in `audio.ts` is
the whole mix.

| Event                        | dB vs blast | Event                                     | dB vs blast     |
| ---------------------------- | ----------- | ----------------------------------------- | --------------- |
| Match win / loss             | -4 / -5     | Crowd reactions                           | -9              |
| Wall thud, GO, round win     | -5          | Chain link                                | -10             |
| Count, KO, round loss, alarm | -6          | Power-up voice                            | -11             |
| Splash                       | -7          | Crate, TNT placed, blip, fuse tick (near) | -13             |
| Winner's whoop / KO yelp     | -7 / -8     | Music: menu / match / sudden death        | -16 / -17 / -15 |
| Pickup                       | -9          | Click, sizzle, menu tick                  | -18 to -21      |

The music row is its average; its loudest beats are about 4 dB higher.

- **Ducking:** blasts and chain links have their own bus; a blast pulls the rest down 7 dB in 10 ms, back over about 0.4 s.
- **Master:** volume x makeup (+6 dB) -> limiter (-2 dB, 1 ms) -> trim (-2.5 dB, so its overshoot never clips): it only shaves a blast's first crack and holds merged blasts.
- **Distance:** a far blast drops about 4 dB at most; other players' small sounds drop more, so yours lead.
- **Menu:** the bot match behind the menu plays 9 dB down, without voices, ticks or crowd reactions: the band leads there.

## How it is made

- **Designed, not recorded:** additive brass, modal drums, shaped noise and formant voices, seeded. Original work: no licence rows.
  An outside clip must be CC0 / CC BY, verified on its source page (`AGENTS.md`).
- **Loops** carry `LOOP_PAD_S` of wrapped audio at both ends and loop inside it, so an encoder's edges never reach the seam.
- **New sound:** give it to a player of the band, a `MIX` row and (if it matters) a synth fallback; check the blast still leads.
