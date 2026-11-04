# 3, 2, 1 Kabooom sound direction

**Toy-box slapstick, with the crowd as the signature**: tonal, bouncy, cartoon gestures to match the chunky toy-like art
(`DETAILS.md` -> Style). Built by `scripts/kaboom/bake-sfx.py`, wired in `game/audio.ts` (`DETAILS.md` -> Audio).

## Pillars (two lines each)

1. **Slapstick punch.** Every sound has a gesture (a pitch drop, a rubber rebound, a snap), exaggerated and tightly synced to the
   action; big and bouncy, never realistic or gritty.
2. **One musical world.** Everything pitched sits in one key (C major pentatonic) so 40 chained blasts and a pickup still sound
   pleasant; the count, pickups, win and lose are the "tune".
3. **The crowd is the room.** The bowl reacts: a murmur bed, an "ooh" on a big blast, a roar on a KO, a cheer on a win. It is
   the reverb and the ambience in one.
4. **Readable first.** Blast = low (sub + thump), crate / debris = mid wood, pickups / UI = high bright; each in its own band so
   a chain stays legible. Louder = closer / bigger, never just "more".

## Palette per event

| Event      | Character                                                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| Blast      | pitch-dropping sub "BWOOM" (150 -> 40 Hz) + wood-block pop + toy-debris clatter + short rubber boing; bigger = lower        |
| Chain link | same pop, a scale step higher each link (a rising run, not a pile)                                                          |
| Crate      | hollow wood "clonk" + rattle, 3 variants                                                                                    |
| Power-up   | crate pop reveals a marimba blip; pickup = 3-note rising pluck in key                                                       |
| KO         | cartoon fall: slide whistle down + soft thud + crowd "ohh"                                                                  |
| Wall thud  | big hollow drum "dum" + dust (low-passed noise); sea: tile creak + fat "bloop" splash                                       |
| Count / go | marimba 3, 2, 1 on the same pitch, GO a fifth up with a crowd "hey"                                                         |
| Win / lose | win: fanfare run + crowd cheer; lose: sad slide-trombone "wah wah" + groan                                                  |
| UI         | soft wooden clicks / ticks (same family as the crate), one pitch per button role                                            |
| Beds       | quarry: hollow wind + crowd murmur; valley: birds + leaves; sea: waves + gulls. Crowd murmur everywhere, swelling on action |

## How it is made

- **Designed, not recorded**: every sound is synthesised offline from oscillators, pitch sweeps, struck-bar (modal) partials, shaped
  noise and formant-filtered voice crowds, then saturated and encoded. Original work: no licence rows, deterministic, small files.
- An outside clip must be CC0 / CC BY, verified on its source page (`AGENTS.md`), and fit the pillars.
- New sound: add it to the bake script in key, check its band (blast low, wood mid, UI high), add it to `SAMPLE_URLS` with a synth fallback.
