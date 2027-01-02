# Gravel Rally - physics

How the car physics works, how to tune it, the tyre / suspension design (with the research and the numbers behind it)
and the open physics work. Code: `src/games/rally/physics/` (DOM-free, runs in node tests). Workflow for changes:
`.claude/skills/rally-physics-tuning/SKILL.md`. Rendering of tyres / coil-overs and the setup screen UI: `DETAILS.md`
("Physics", "Setup screen").

Rule for everything here: **arcade, not a sim**. Differences must be big enough to feel, explainable in one line in the
menu, and a "wrong" choice must still finish every stage. No tyre wear or pressure; tyre temperature is a tread surface and a core per
tyre ("Tyre temperature").

Conventions: body frame +Z forward, +Y up, **+X left**; steer input +1 = right; positive wheel steer angle = left;
240 Hz fixed step (`PHYSICS_HZ`).

## Model in one paragraph

`Vehicle` (`physics/vehicle.ts`) is a raycast-suspension rigid body: each wheel raycasts the ground, spring + damper +
anti-roll bar give the tyre load, the drivetrain (`drivetrain.ts`) gives drive torque, wheel spin is integrated
semi-implicitly, and the combined-slip tyre curve (`tire.ts`, Pacejka-like with a friction ellipse) turns slip ratio +
slip angle into forces using the **surface the wheel stands on** (`surfaces.ts`: `mu`, `slide`, `peakSlip`, `peakAngle`,
`rolling`, `bump`, `rough`). Hull spheres collide with the ground and static colliders; `waterPass` adds water drag.
Driver aids: traction / stability control (`T`, `Vehicle.tractionAssist`: trims throttle above
combined slip 1.15 on driven rear tyres, 2.0 on driven front tyres - `TC_REAR_SLIP` / `TC_FRONT_SLIP`), ABS (`B`, `Vehicle.absPass`: per wheel, eases the
foot brake off past 1.3x the surface's peak slip ratio above ~11 km/h, so the fronts keep steering; the handbrake is
untouched; `physics.noAbs` = not fitted, the Zastava and the Fiat 126p), auto reverse, keyboard steering ramp + speed limit
(`keyboardSteerLimit` in `game/input.ts`, close to the steering that gives peak grip) and pad / touch stick steering
modes (below).

## Steering input (`game/input.ts`, `game/pad-steering.ts`)

Input only: the physics and autopilot never see it, so it bumps no times versions. Keyboard and the touch arrows ramp to
`keyboardSteerLimit` (counter-steer into a slide may go past it). A gamepad stick, and the touch stick, go through
`PadSteering` (Options -> Pad steering):

| Mode               | What it does                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| Direct             | old mapping: stick^1.4 straight to the wheels, full lock at any speed (fronts slide at speed)                 |
| Smooth             | winds on in 0.2 s, back in 0.12 s; full stick = `keyboardSteerLimit`; counter-steer allowance                 |
| Build-up (default) | winds on in 0.3 s; full stick starts at 0.6x the keyboard lock and grows to 1.2x over 1 s held past 70 %      |
| Grip assist        | aims the fronts at their peak slip angle from the front axle's travel; caster-like self-steer counters slides |

Full stick held 3 s, Skoda on tarmac at 100 km/h: Direct 0.92 g and scrubs to 75 km/h; Smooth 1.12 g, Build-up 1.09 g,
Grip assist 1.23 g, all holding ~98 km/h.

Tuning: `PAD_STEER_TUNING` in `game/pad-steering.ts`; `F2` shows mode, stick and lock. Touch: the stick floats (rests bottom left, centres under a thumb landing anywhere in the
left 40 % of the screen); Options -> Touch steering switches back to the arrows.

## Tuning guide

Everything is in `cars/<car>/<car>.ts` (`physics`), `physics/surfaces.ts`, `physics/tyres.ts`, `physics/car-tyres.ts`
and `physics/car-setup.ts`. Workflow:

1. `npm run test` + `npm run test:integration:rally` - `tests/rally/vehicle.test.ts` prints 0-100, 100-0, top speed, lateral g (no tyre fitted = raw
   surfaces); `integration-tests/rally/stage-*.test.ts` drive every car through every map with the autopilot. Every car has its own
   expected ranges (`BANDS` in `vehicle.test.ts`) - add one for a new car. Tyre / set-up tests: see "Tests" below.
2. Drive it: `/games/rally/?car=<id>&spawn=pad&tyre=<tyre>&susp=<preset>`, press `F2` (per-wheel load, slip, forces,
   tyre, set-up, effective `mu`) and `F4` (force vectors + hull).
3. Inspect geometry / hull in the car viewer (`hull=1`, `tyre=`).

| Symptom                        | Knobs                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Spins under power              | raise `rear.grip` relative to `front.grip`, lower `rearDiffLock`, more `frontSplit`, less torque             |
| Won't turn when braking        | ABS on (`B`); without it the fronts lock and the car goes straight on whatever the steering does             |
| Won't turn in / understeer     | `front.grip`, `maxSteerDeg`, softer `front.antiRoll`, stiffer `rear.antiRoll`                                |
| Rolls over too easily          | raise `forceHeight` (0.3 -> 0.45), lower `comHeight`, stiffer `antiRoll`                                     |
| Floaty / bouncy                | raise `bump` / `rebound` dampers (critical ≈ 2·sqrt(k·m_corner))                                             |
| Bottoms out on jumps           | more `travel`, stiffer `spring`, the preset's `ride` (ride height is kept automatically)                     |
| Surface too grippy / too icy   | `mu`, `slide` (grip left when sliding), `peakAngle` in `surfaces.ts`                                         |
| Twitchy at speed on gravel     | lower surface `bump` (it's an excitation, long wavelengths only)                                             |
| A tyre too strong / too weak   | its row in `TYRES` (`physics/tyres.ts`): `grip[surface]`, `slide`, `response`; a car class: `TyreSize.grade` |
| Wide / thin tyres off          | `sizeFactors` exponents in `physics/car-tyres.ts`, or the car's `tyres` sizes                                |
| Set-up makes too little change | set-up match factors in `carSurfaces` (`0.12` rough / `0.06` smooth), or the preset points                   |
| Too slow / fast in water       | `WHEEL_WATER_CD`, `BODY_WATER_CD`, intake height (`waterPass` in `physics/vehicle.ts`)                       |

Lessons already learned (also in the skill): "can't turn into corners" was the fronts locking under braking (ABS fixed
it; a grip-aware steering limit and a grip / diff retune were tried first and dropped); auto gearbox decisions use ground
speed, not wheel speed; the handbrake declutches the rear; flimsy props must not be solid colliders; rear-biased AWD at
full throttle mid-corner power-oversteers (the stability part of TC handles keyboard play); crests in corners unload the
tyres (loads drop to ~40 %) - place jumps on straights; short surface bumps become damper spikes (wheels are single rays
with no unsprung mass) - keep `bump` wavelengths long. Softer springs do not keep the nose down after braking (it is back about 0.1 s
after the pedal is released; holding it longer takes about 1/9 of the spring rate), and the front / rear anti-roll split
barely moves the balance at the limit (weight split and axle grip do).

**Water** (canals / rivers, `GroundProvider.waterLevel` -> `World.waterLevel` -> `gen.waterSurfaceAt`): `Vehicle.waterPass`
adds hydrodynamic drag `0.5 * rho * Cd * A * v^2` per tyre (A = tyre width x depth) and on the submerged body (width /
length / plan area x depth by direction, applied at the submerged centre so the nose dips on entry); water at the air
intake (45 % of the body height above the underside) cuts engine power to 20 %; the bed is `mud`. No buoyancy.
`vehicle.waterDepth` / `engineWater` are exposed for effects (test: `tests/rally/water-physics.test.ts`).

## Grip layers (tyres + suspension)

A tyre never touches the tyre model (`tire.ts`): it re-tunes every **surface** for the wheels that run on it. The
layers are precomputed once per car in `physics/car-tyres.ts` - `carSurfaces(def, tyre)` returns `table[surfaceId]`,
cached by tyre size + compound + compliance, so the physics step allocates nothing:

```
effective surface = surface (surfaces.ts)
                  x compound      (tyres.ts)       grip per surface, slide, response
                  x tyre size     (car-tyres.ts)   width + sidewall of the car's size for that family, and its grade
                  x set-up match  (car-tyres.ts)   suspension compliance vs surface roughness
then x axle.grip (per car front / rear balance, in tire.ts)
```

- The effective surface keeps `id`, `dust`, `dustColor`, `loose`, `bump`, so dust, audio, skid effects and water keep
  working; traction control reads `w.surface.peakSlip`, so it adapts by itself.
- `Vehicle.setTyre(id)` swaps the wheel surfaces; **no tyre (`null`) = raw surfaces** (tool pages and `vehicle.test.ts`
  stay put). `Vehicle.surfaceFor(id)` is what the wheels see (the autopilot plans with it).
- The suspension preset is applied to the car **before** the `Vehicle` is built: `new Vehicle(applySetup(def, setup), ground)`
  then `setTyre(tyre)` (wheel mounts are computed in the constructor; ride height is kept automatically).
- In game: menu / URL (`?tyre=`, `?susp=`, missing = the stage recommendation) -> `RallyGame` -> `applySetup` + `setTyre`.

### Tyre types (`physics/tyres.ts`)

Six tyres in three families, generic names after the Pirelli WRC range (tarmac hard / soft, gravel hard / soft; Mixed is the
rallycross-style all-rounder, not a WRC tyre). The **family** (tarmac, mixed, gravel) sets the car's tyre size per axle
(`tyres.byCompound`), brake kit, rim and tread pattern; the **compound** sets grip, temperature window and character. The ids
`tarmac` and `gravel` are the soft compounds (saved set-ups and URLs keep working). Every `MapDef` has a required `tyre` =
its recommended one.

| Id            | Name        | Ring colour | Recommended on             | Feel                                                                   |
| ------------- | ----------- | ----------- | -------------------------- | ---------------------------------------------------------------------- |
| `tarmac`      | Tarmac Soft | red         | `jackie`                   | sharpest and stickiest on clean tarmac, warms fast                     |
| `tarmac_hard` | Tarmac Hard | orange      | no stage yet (a hot day)   | less peak grip, wider and hotter window, slow to warm                  |
| `tarmac_wet`  | Tarmac Wet  | blue        | tarmac stages in the wet   | cut grooves clear the water; cool window, overheats on a dry road      |
| `mixed`       | Mixed       | yellow      | `ajvatovci` (dusty tarmac) | all-rounder, never bad anywhere                                        |
| `gravel_hard` | Gravel Hard | light blue  | no stage yet               | tough tread, level with soft on hard-packed gravel, less bite on loose |
| `gravel`      | Gravel Soft | white       | `petralica`, `test`        | deep tread bites loose ground and mud, lazy on asphalt                 |

`mu` multipliers per surface (`TyreDef.grip`, on a rally competition tyre, see "Tyre grade"):

| Tyre        | tarmac   | tarmac_gravel | rock | gravel   | gravel_loose | dirt | grass | mud | snow |
| ----------- | -------- | ------------- | ---- | -------- | ------------ | ---- | ----- | --- | ---- |
| Tarmac Soft | **1.26** | 1.07          | 1.0  | 0.72     | 0.64         | 0.68 | 0.62  |
| Tarmac Hard | 1.19     | 1.05          | 1.0  | 0.72     | 0.64         | 0.68 | 0.62  |
| Tarmac Wet  | 1.17     | 1.05          | 1.0  | 0.76     | 0.68         | 0.74 | 0.70  |
| Mixed       | 1.10     | **1.19**      | 1.0  | 0.93     | 0.90         | 0.92 | 0.90  |
| Gravel Hard | 0.96     | 1.08          | 0.96 | 1.03     | 1.00         | 1.02 | 1.00  |
| Gravel Soft | 0.92     | 1.03          | 0.94 | **1.04** | **1.08**     | 1.06 | 1.06  |

Character per compound: `slide` (grip left when fully sliding) is multiplied by `[hard, loose]` blended by `surface.loose`
(< 1 lets go suddenly, > 1 progressive); `response` multiplies `peakSlip` / `peakAngle` (< 1 sharp, > 1 lazy). Hard compounds
run in a warmer window (see "Tyre temperature"):

| Tyre        | slide hard / loose | response |
| ----------- | ------------------ | -------- |
| Tarmac Soft | 0.95 / 0.90        | 0.80     |
| Tarmac Hard | 1.0 / 0.92         | 0.85     |
| Tarmac Wet  | 1.0 / 0.97         | 1.00     |
| Mixed       | 1.0 / 1.0          | 1.00     |
| Gravel Hard | 1.06 / 1.0         | 1.15     |
| Gravel Soft | 1.08 / 1.03        | 1.25     |

**Soft vs hard** is a temperature trade, not a grip lottery: at its ideal temperature the soft compound grips as much or more
on every surface; the hard one keeps its grip when the soft one overheats (Tarmac Soft over 90 °C: hard sliding on a hot day) and wants a hotter tyre to work. The stages run from
17 °C (Jackie, Petralica) to 27 °C (Ajvatovci), and the soft compound is the recommended one everywhere (see "Stage times"). The wrong **family** is still the big penalty: tarmac tyres on gravel +10-25 % stage time, gravel tyres on
tarmac +5 %.

**Tyre grade** (`TyreSize.grade`): what class of rubber a car runs, as grip against a rally competition tyre (1, the default).
It multiplies the grip of the car's default size and its tarmac and mixed sizes on both axles (so it moves the car's
grip, never its balance); loose ground keeps only 40 % of the difference (`GRADE_LOOSE`: the soil limits the grip there).
Tarmac tyres on tarmac, medium set-up, 80 km/h ramp steer:

| Class             | Grade | Cars                                 | Lateral g | Real range                      |
| ----------------- | ----- | ------------------------------------ | --------- | ------------------------------- |
| hill-climb slick  | 1.0   | Norma M20 FC                         | 1.75      | ultra-soft, short-run slicks    |
| track slick       | 0.83  | Bimmer GT2, Ford GT3                 | 1.4       | cup tyre 1.24 g, slick ~10 % up |
| rally competition | 1.0   | Skoda Rally, Fiesta, C4, Lancer, 22B | 1.2-1.25  | WRC tarmac ~1.2-1.3 g           |
| road-legal track  | 0.94  | Rimac Nevera                         | 1.3       | cup tyre ~1.2-1.3 g             |
| road, sport       | 0.82  | Bimmer M3, Audi RS6, Mercedes 190E   | 1.15-1.2  | summer road tyre ~1.0-1.1 g     |
| old road          | 0.72  | Zastava 101 (165/70 R13)             | 0.8       | period road tyre ~0.8 g         |

**Downforce** (`downforceArea`, m²) adds tyre load with speed squared, so a GT car slides in a hairpin and sticks in a fast
bend. Stiff set-up, tarmac tyres, lateral g:

| Car          | Area | Drag area | 60 km/h | 120 km/h | 200 km/h | 260 km/h      |
| ------------ | ---- | --------- | ------- | -------- | -------- | ------------- |
| Ford GT3     | 2.5  | 1.1       | 1.36    | 1.51     | 1.78     | 2.04          |
| Bimmer GT2   | 1.5  | 1.0       | 1.35    | 1.48     | 1.67     | 1.87          |
| Norma M20 FC | 3.0  | 1.0       | 1.63    | 2.01     | 2.76     | 3.08 (at 250) |

Reference: the road 911 GT3 RS is quoted at 409 kg at 200 km/h and 860 kg at 285 km/h (an area of ~2.2 m²); the one
before it corners at 1.24 g on cup tyres. The Norma's areas follow a generic 2011 LMP2 (~900 kg at 240 km/h: ~3.3 m², drag
~0.95). The GT2's downforce and the GT cars' drag are estimates (none published). Rally and road cars have next to no
downforce (0-0.22).

Rally tyre families: tarmac - wide,
shallow tread, stiff sidewall; gravel - deep blocky tread, tall sidewall; mixed - medium blocks. Off its surface a tarmac tyre
skates and lets go suddenly, a gravel tyre on tarmac squirms but is easy to catch.

### Wet grip (`physics/car-tyres.ts` `WET`, `weather.ts`)

Rain and the wet road after it (`WeatherLook.wet` 0..1; fog only dampens the look) take grip on top of the other layers: a
`WET` table per surface (peak grip, grip left sliding, dust) for a Mixed tread on a soaked surface, and each tyre loses
`TyreDef.wetLoss` times that loss (`mudLoss` on ground that goes soft, below). The tables are cached per wetness like the rest (`carSurfaces(def, tyre, axle, wet)`),
`Vehicle.setWet` refits them. Under a roof (tunnels, bridge decks: `world/roofs.ts`, the same zones the picture shows dry) a
wheel has the dry tables and no puddles (`surfaceUnder`). Wet is never grippier than dry (tested).

| Surface     | tarmac | tarmac_gravel | rock | gravel | gravel_loose | dirt | grass | mud  | snow |
| ----------- | ------ | ------------- | ---- | ------ | ------------ | ---- | ----- | ---- | ---- |
| mu (soaked) | 0.75   | 0.78          | 0.72 | 0.76   | 0.74         | 0.68 | 0.62  | 0.95 | 0.95 |
| slide       | 0.90   | 0.92          | 0.88 | 1      | 1            | 0.94 | 0.90  | 1    | 1    |

| Tyre        | wetLoss | mudLoss | In the rain                                      |
| ----------- | ------- | ------- | ------------------------------------------------ |
| Tarmac Soft | 1.4     | 1.4     | not offered (near-slick, `dryOnly`)              |
| Tarmac Hard | 1.5     | 1.5     | not offered                                      |
| Tarmac Wet  | 0.6     | 1.25    | the tarmac stages' recommendation when wet ≥ 0.5 |
| Mixed       | 1.0     | 1.0     |                                                  |
| Gravel Hard | 0.9     | 1.0     | Gravel Soft recommended in heavy rain            |
| Gravel Soft | 0.85    | 0.65    | digs through the mud: the best tyre in it        |

Wet asphalt keeps ~70-80 % of its dry friction on a treaded tyre (road friction research: ~0.8-0.9 dry, 0.5-0.7 wet);
clay dirt, grass and painted rock go greasy. A wet road's film
cools the tyres like shallow water (`water = max(waterDepth, 0.03 wet)`), so Tarmac Wet stays in its window in the rain and
overheats on a dry day.

**Puddles** (`puddles.ts`): one seeded field of standing water on the road, read by the road shader and by the wheels, so
the car hits the water the player sees: ~4 % of the road after light rain, ~14 % in a downpour, up to 2 cm deep on paving
(`PAVED_PUDDLE_DEPTH`; deeper ruts mean a wrecked road) and 3 cm on gravel and dirt. On paving it runs off a slope (grade and
camber, `RUN_FROM` / `RUN_TO`): deep pools where the road is level, few and shallow ones on a climb. Each wheel in one:

- is dragged by the water it pushes aside (`waterPass`: depth x tyre width x speed², `PUDDLE_CD`): 3 m of it at 80 km/h costs
  ~0.2 km/h at 0.5 cm, ~1.4 km/h at 3 cm, and pulls the car to that side. At speed the rear wheels
  run in the track the front ones cleared, unless the car slides (`uncleared`): a full pool on asphalt is ~0.3 g at 105 km/h.
- hydroplanes (`Vehicle.planing`) once the water stands over the ground's roughness (`DRAIN_HARD` / `DRAIN_LOOSE`: a deep puddle
  floats the tyre on gravel too) and the car is past ~90 km/h for a Mixed tread (`AQUAPLANE_SPEED / sqrt(wetLoss)`: a slick
  sooner, Tarmac Wet ~115 km/h; shallow water later): down to a quarter of the grip for steering, braking and power.
- on ground that goes soft finds mud below: up to `PUDDLE_MUD` (20 %) of the grip is gone, at any speed.

Tests: `tests/rally/puddle-physics.test.ts`.

**Soft ground** (`WET` `soft`: gravel, loose gravel, dirt): damp, the water binds the dust and little is lost; in a downpour the
top turns to mud. So the loss grows with the cube of the wetness (`soaked`: light rain at 0.7 is a third of the way), and a soaked
surface also needs 1.3x the slip for its peak grip and has 2.2x the rolling drag (`SOFT`): the car slides earlier and wider and
is slower on the straights.

**Weather temperatures** (`weatherTemps`): a weather moves the stage's dry air (`WeatherLook.air`, rain -4 to -5 °C) and
keeps a share of the road's sun heating (`sunHeat`; under rain the road sits at the air).

### Tyre sizes (`CarPhysicsDef.tyres`)

`TyreSize` = sidewall marking (`205/65 R15` -> `{ width: 0.205, aspect: 65, rim: 15 }`); `tyres.size` is the default,
`tyres.byCompound` overrides it (rally teams change the **rim with the compound**), `tyres.rear` gives the rear axle its own
sizes (staggered RWD cars; missing = the front's). The default front size rolls on `wheelRadius`; any other size on
`wheelRadius` scaled by its overall radius (`rim * 0.0127 + width * aspect / 100`, `tyreRadius`) over the default's
(`axleRadius`, set per wheel in `Vehicle.setTyre`), so a car's default handling stays as measured. The hubs stay put (the
model's), so a taller tyre lifts its end of the car, and the gearbox sees the driven axle's radius (`drivenRadius`: gear
speeds, top speed). Every size stays within 4 % of `wheelRadius` (a staggered rear 8 %) and its width within 5 cm of
`wheelWidth` (water drag / hull) - tested. Each axle grades its own size (`carSurfaces(def, tyre, axle)`; one shared table
when both axles run one size); the autopilot plans with the lower axle. 4WD cars keep one radius on both axles (the centre
coupling compares wheel spin; tested).

Sizes per car and compound: `cars/<car>/<car>.ts` `physics.tyres`. The Zastava gets the period 13" steel sizes (wider 165/70 on tarmac, taller 155/80 on
gravel); the M3 the E92 road M3's staggered 18s; the GT2 its slicks (30/66-18 front, 31/71-18 rear = width cm / overall diameter cm - rim), keeping the taller
rear on the rally compounds but one width on gravel (a wide tyre ploughs on loose ground), with its final drive raised x 1.076 to match the taller rear (no
published ratios: its gear speeds stay). The M3 keeps the game's close-ratio box: the E92's 6-speed spun it on loose gravel at full throttle even with TC.

Size factors (`sizeFactors`, reference 205/65 R15 = 1; `w` = width / 0.205, `h` = sidewall height / 0.133 m):

| Factor                       | Formula                                    |
| ---------------------------- | ------------------------------------------ |
| mu on hard ground            | `w ^ 0.3`                                  |
| mu on loose ground           | `w < 1 ? w ^ 0.12 : 1 - 0.22 * (w - 1)`    |
| blend hard -> loose          | by `surface.loose` (0 tarmac ... 1 gravel) |
| response (peak slip / angle) | `h ^ 0.3` (low profile = sharper)          |
| slide (forgiveness)          | `h ^ 0.1`                                  |
| rolling on loose             | `1 + 0.3 * max(0, w - 1)` x `loose`        |

Thin tyres lose grip everywhere (least on loose ground); a wider tyre gains on hard ground but loses on loose ground, so it does not replace the rear bias a
powerful RWD car needs (the M3's `axle.grip` 1.3: a lower value spun it under full throttle on loose ground; guarded by `car-setup.test.ts` "straight-line
launch"). Axle grip is surface-independent, so the M3's front trim (1.10) also lifts it on gravel: much above ~1.14 the road-tyre M3 out-corners the Fabia
there (`car-setup.test.ts` "own best tyres").

### Suspension set-ups (`physics/car-setup.ts`)

Every car has three presets, always **Soft / Medium / Stiff** (springs yellow / orange / red in the menu), but each car
defines its own values - that is where its **limits** live. `CarPhysicsDef.setups` holds them, `CarPhysicsDef.setup`
names the preset the base axle numbers equal, `applySetup(def, id)` returns the car with a preset, `deriveSetups` builds
the presets from spring rates + travel (dampers scale with `sqrt(spring)` so the damping ratio stays put, anti-roll bars
with the spring rate).

**Dampers and bump stop** (`suspensionPass`): rebound is ~1.8x bump (Zastava 1.6x: softer road dampers keep it
climbing steep, twisted ramps), so the body settles after a jump instead of bouncing. The bump stop is progressive: it
starts over the last 35 % of the travel (`STOP_ZONE`) with a rate rising from zero, which softens hard landings on cars
that bottom out. Short-travel cars that rarely bottom out (Bimmer M3, Bimmer GT2, Subaru 22B) keep only the stiff stop
past full travel (`hardBumpStop`). Next step if small ruts feel harsh: two-stage (speed-dependent) damping. Research,
also in the game's About screen (`SUSPENSION_RESEARCH` in `game/menu.ts`):
[racing game approaches](https://www.gamedeveloper.com/design/implementing-racing-games-an-intro-to-different-approaches-and-their-game-design-trade-offs),
[offroad driving simulation](https://www.gamedeveloper.com/programming/rendering-and-simulation-in-offroad-driving-game),
[asymmetric damping, arXiv 2605.05235](https://arxiv.org/abs/2605.05235).

**Compliance** (no hand-set label - retuning springs changes the behaviour by itself):

```
ride frequency f (Hz) per axle = sqrt(spring / cornerMass) / (2 pi)        (cornerMass = static corner load / g)
compliance c = clamp01( 0.5 * (2.6 - f_avg) + 0.5 * (travel - 0.14) / 0.12 )   0 = stiff tarmac ... 1 = soft gravel
```

**Set-up match** with `SurfaceDef.rough` (tarmac 0, tarmac_gravel 0.25, snow 0.5, gravel 0.6, dirt 0.7, gravel_loose
0.75, grass 0.8, rock / mud 0.9, plough 1). `plough` (ploughed fields) grips as dirt per tyre, with 0.68 mu, rolling drag 0.11
and 3.5 cm bumps:

```
match = (c - 0.5) * 2                                   -1 stiff ... +1 soft
mu       *= 1 + 0.12 * match * rough - 0.06 * match * (1 - rough)
response *= 1 + 0.08 * match * (1 - rough)              soft set-ups are a bit lazier on smooth tarmac
```

Each car spans its own part of the compliance range (`c`, 0 = stiff tarmac ... 1 = soft gravel): the Skoda Rally the full range (Soft c 0.99 ... Stiff 0.0),
the Zastava the soft half (0.87 ... 0.49), the Bimmer M3 the stiff half (0.45 ... 0.04); spring rates, travel and ride height per preset are in each car's
`physics.setups`.

**Ride height per preset** (`SetupPreset.ride`, `deriveSetups` point `ride`; `applySetup` -> `CarPhysicsDef.rideHeight`):
softer presets lift the body (gravel kit: more clearance, higher centre of mass, more roll), stiffer ones lower it. The
`Vehicle` keeps that height whatever the springs (`staticComHeight` = `comHeight` + `rideHeight`; the wheel mounts follow);
`comHeight` stays the body's reference, so the model and the hull (both body-fixed) rise with it and the wheels hang
lower. **Hull** = the real body: `bodyHull` (`physics/hull.ts`) puts low spheres along the splitter, sills, floor and
rear bumper at the model's heights (Bimmer M3 sills 0.145 m front, 0.18 m rear, Skoda Rally splitter 0.12 / floor 0.14 m, Zastava floor 0.24 m), so a
low car scrapes on crests and landings; `tests/rally/hull-fit.test.ts` checks it against the model for every car.

Damping ratio stays 0.25-0.8 on every axle of every preset (tested; ~0.35 bump / ~0.65 rebound). The **recommended
set-up follows the recommended tyre** (`SETUP_FOR_TYRE`: gravel -> soft, mixed -> medium, tarmac -> stiff), using the
car's own preset of that name. So the Skoda Rally can be set up properly for any stage, the Zastava is always soft-ish (rides
bumps, rolls on tarmac), the Bimmer M3 always stiff-ish (sharp on tarmac, skips on gravel even on its softest).

### Gearing (`physics/gearing.ts`)

A third setup row: **Short / Medium / Long** final drive (the gearbox ratios stay - like a rally team swapping the final
drive for a fast or a twisty stage). Only the race cars carry presets (`CarPhysicsDef.gearings`); the Zastava's gearing is
fixed (setup screen: one "Standard" option, "no configuration available"). Medium is always the car's own
`gearbox.finalDrive`. `applyGearing(def, id)` after `applySetup`; `topSpeed(def)` (wheel force vs drag + rolling, capped by
the redline) is the setup screen's number and matches the sim within 2 km/h; its gear chart shows each gear's redline speed
capped at that top speed, both for the fitted tyre (a taller tyre gears longer; the table: the default size). A map can recommend a gearing (`MapDef.gearing`, missing = medium): Jackie and Ajvatovci recommend `long`.

Short / Long trade top speed against pull (the setup screen shows the numbers). Long matters only on stages with long fast sections (Jackie: ~5 % faster); on
the test map and Petralica it is worth < 0.5 %. **Short barely pulls harder**: the engines have broad torque curves and close-ratio boxes, so the engine stays
in its power band either way and the final drive mostly trades top speed; if short should matter, it needs a peakier engine or slower shifts (open question).
The stage tests' autopilot stays capped at 151 km/h (`maxSpeed` 42).

### Electric drive (`physics/drivetrain.ts`, `EngineDef.electric`)

All motors count as one: one ratio, no clutch, idle or shift time, full torque from standstill, then constant power (the torque
curve falls to 0 at `redlineRpm`, so there is no limiter stutter). Lifting off recovers energy: `regen` Nm, capped at `regenPower`
and faded out below 300 rpm so it never pushes a stopped car; it backs off when a wheel nears its peak slip or leaves the ground
(`Vehicle.recoveryAssist`, always on), else it locks the rear wheels on gravel; `regenFront` = its share on the front axle. The HUD shows D. Sound: `sound: electricSound(...)` (`game/motor-sound.ts`).

### Autopilot and grip (`game/autopilot.ts`)

The autopilot (stage tests, `F8`) plans corner speed from the road curvature and the fitted tyre's grip on the road
surface **ahead** (`Vehicle.surfaceFor`). By default it never corners above the gravel-grade baseline (`REF_MU` 0.86), so
the stage tests and `F8` keep their pace and a wrong tyre only slows it down ("careful driver"). With
`autopilot.useExtraGrip = true` corner / braking speed also rises with grip ("limit driver") - the tests use it to measure
what a grippier tyre is worth. Low grip also caps straight-line speed (a wrong tyre brakes for the next surface change -
without it the Tarmac tyre arrived at Petralica's gravel at 116 km/h and slid 30 m off the road).

### Tyre temperature (`physics/tyre-temp.ts`)

Cold tyres grip less, tyres overheated by sliding grip less, in between they are at full grip. Two temperatures per tyre:
the tread **surface** (`WheelState.surfaceTemp`, moves in seconds) and the **core** (`coreTemp`, the carcass, moves over
a minute or two); grip follows `temp` = core + share x (surface - core) (`gripTemp`), the share per compound (`TempWindow.surface`, table below):
the bulk of the tread tracks grip best, the surface's flash heat counts more in a soft, high-hysteresis compound and less
in a deep, stiff tread. The HUD tyre shows the core (the tyre's state), its
outline the surface while a slide has it hotter than the core. Only with a climate (`Vehicle.setClimate`; the game sets it from the map, `null` = off, so tool
pages and the reference tests above are unchanged).

- **Climate:** every stage hardcodes its temperatures: `StageDef.temps` (`maps/<map>/stages.ts`) = `[air, road]` °C for each
  season (spring / summer / autumn: the stage's own, `?season=` or the stage screen's Season) and time of day (early morning, mid day,
  afternoon, evening, night; the stage's own slot is at its own `timeOfDay`). The road is the stage's first surface; any
  other hour (`?tod=`) blends the neighbouring slots in a straight line (`stageTemps`, maps/shared/day-temperature.ts), and
  `?air=<°C>` replaces the air only. The table holds at the stage start: the car's air falls 6.5 K per km of height
  (`AIR_LAPSE`, standard atmosphere) while the sun gap stays, so the road falls with it (`Vehicle.setClimate` `refHeight`;
  the HUD and `F2` show the air at the car). `stageClimate` turns it into the tyre climate: the air and a sun heat = the road's gap to
  the air scaled to a `heat` 1 surface, so every surface runs air + sun x `SurfaceDef.heat` (tarmac 1 ... grass 0.3,
  snow 0). The numbers are researched, not computed (the matrix of every stage is in DETAILS.md "Temperatures"). Source figures (plain
  text): a hot clear summer noon heats dark asphalt ~23 °C above the air at 41 N (Solaimanian and Kennedy, TRR 1417, 1993);
  monthly daily-maximum surface minus air at the MnROAD asphalt test road (Minnesota, 2001-2005): April 16.6, May 20.4, July
  26.2, September 17.0, October 8.9 °C, so the noon gap is about 16 in April, 19 in May, 24 in July, 17 in September and 10
  in October, ~5 in November (Vodno's autumn; `EnvironmentDef.months` names the month of each season).
  Air figures (plain text): monthly average daily maximum / minimum at Kriva Palanka (Petralica) and Ohrid (Galichica, 1.2 K
  lower for the 882 m start; climate-zone.com station tables) and the LaGuardia 1991-2020 normals (Jackie, NWS), spread over
  the day by the sun's hours at each place (lowest near sunrise, highest mid-afternoon), the road above them by the hour's
  clear-sky gap. The stage screen shows the same numbers.
- **Surface:** heated by sliding work (`|F| x slide speed / static load`, the stones take 60 % of it on loose ground),
  cooled by the air (more with speed), the ground (towards the track temperature) and the core. So a drift spikes it and
  a straight brings it back down within seconds. Capped at 220 °C.
- **Core:** heated by the surface (12x slower) and by carcass flex (speed x load), cooled by the air. This is what makes
  a cold tyre take a while to come in, and a long abuse keep it warm. Capped at 150 °C.
- Both start a stage 10 K over the air: the liaison to the start line has warmed them, like the discs (`resetTyreTemps` on
  start / restart; reset to road keeps them). Water and a wet road cool the surface; the core only cools through it.
- **Grip:** `TyreDef.temp` window per compound; below it grip falls to `cold` over 45 °C, above it to `hot` over 35 °C
  (smoothstep), and loose ground halves the loss (tread bites, rubber matters less). The factor multiplies the wheel's
  grip input (`tire.ts` and the cached surface tables are untouched); the autopilot's corner plan includes it
  (`tempGripFor`).

| Tyre        | Window    | Cold grip | Overheated grip | Surface share |
| ----------- | --------- | --------- | --------------- | ------------- |
| Tarmac Soft | 66-90 °C  | 0.72      | 0.78            | 0.45          |
| Tarmac Hard | 78-120 °C | 0.70      | 0.86            | 0.30          |
| Tarmac Wet  | 38-78 °C  | 0.82      | 0.72            | 0.40          |
| Mixed       | 55-95 °C  | 0.86      | 0.85            | 0.35          |
| Gravel Hard | 58-98 °C  | 0.86      | 0.88            | 0.25          |
| Gravel Soft | 46-86 °C  | 0.90      | 0.83            | 0.30          |

Feel targets (`tests/rally/tyre-temp.test.ts`, Skoda Rally, tarmac tyre, 20 °C): a 60 km/h circle brings the tyre into its window in about 30 s, a donut
overheats it in seconds and a straight cools the surface back while the core stays warm; cold grip is clearly below warm. Real tyres: the surface reacts in
seconds and the carcass in minutes; public rally temperature traces are rare, so the rates are tuned by feel. Gravel runs cool and tarmac hot, so a tarmac
tyre on gravel also stays cold, and a gravel tyre on tarmac overheats sooner.

HUD: four tyres in the dash, white (cold) -> mint / green / lime (low / middle / top of the window) -> yellow -> red
(`game/tyre-gauge.ts`), air / track temperature under them; `F2` shows temperature (surface / core) and grip factor per wheel.

Research behind the model (also in the game's About screen under Physics > Tyres, `TYRE_RESEARCH` in `game/menu.ts`):

- [Tyre friction vs temperature, rig test](https://pmc.ncbi.nlm.nih.gov/articles/PMC9459800/): grip curve, warm-up
  under sliding
- [Izze Racing tyre temperature white paper](https://www.izzeracing.com/ewExternalFiles/Izze_Racing_White_Paper_Tire_Temperature.pdf):
  grip vs temperature shape
- [arXiv 2602.22078](https://arxiv.org/pdf/2602.22078): glass transition, peak grip temperature
- Pirelli press, [tarmac (Rally Spain)](https://press.pirelli.com/p-zero-ra-wrc-shows-reliability-on-wet-and-dry-asphalt/)
  and [gravel (Rally Finland)](https://press.pirelli.com/scorpion-kx-soft-stars-on-opening-day-of-rally-finland/): real
  rally tyre temperatures

### Brakes (`physics/brakes.ts`)

A wheel's brake is its real hardware: `CarPhysicsDef.brakes` = front / rear `BrakeDef` (vented / solid disc or drum,
diameter, thickness, pad class, `clamp` force at full pedal). Torque = 2 x clamp x pad mu x 0.425 D (a drum: clamp x mu
x D x 1.5, self-energising). The Skoda, Fiesta, C4 and Lancer add `gravelBrakes`, the 300 mm kit of the 15 in wheels, fitted
with the mixed and gravel families (`Vehicle.setTyre`, `brakeKit`). The brake acts on the wheel's effective inertia
(`wheelPass`), so the tyre force settles at torque / radius.

- **`clamp` is the one tuned number** per axle and kit: the rally cars (tarmac kit 1.37 g, gravel kit 1.20 g of total torque
  limit, 75 / 72 % front) and the GT2 (1.95 g, 52 % front: 55 % of its weight and the wider slick are at the rear) keep
  headroom over their tyre; the M3 (1.35 g, 64 % front) is limited by its road tyre, the Zastava and the 22B by their brakes
  (period or road-car brakes: 100-0 on tarmac 52 / 38 m against ~53 / 36-39 m in road tests); the 190E and the 206 stop in ~40 m.
- **Pads** (`PADS`): friction factor against the disc's bulk temperature, rising from the cold factor at 20 °C to 1 at `full`,
  flat to `fade`, then falling to a floor: road 100 / 330 / 600 C, sport 150 / 450 / 700, rally 250 / 650 / 850, race 300 /
  750 / 950, ceramic 150 / 850 / 1100; floors 0.45-0.6, cold 0.65-0.9. `ceramic` also makes the disc carbon-ceramic (Nevera: a third of the
  weight of iron, so it runs hotter). A drum uses a lower window (80 / 250 / 450) and torque = factor^1.4.
- **Heat** (only with a climate, `Vehicle.brakeTempPass`): the braking work (torque x wheel speed) x 0.94 goes into the
  disc, c(T) of cast iron or carbon-ceramic; it loses heat to the air (`h = 8 + k v^0.8` on the faces and vanes: vented x2, ducted GT2 x5, drum
  x0.38), radiation and water. Discs start 80 K over the air (the liaison to the start line); wet pads give 30 % less.
  Ten 150-60 km/h stops 30 s apart fade a road car's pads to their floor (the Zastava) but not the rally cars' (`tests/rally/brakes.test.ts`).
- **Autopilot:** plans its braking with `Vehicle.brakeDecel` (the brakes' pull now, so fade slows it down early).
- **Not modelled:** brake fluid / caliper limits, pad wear, disc glow (an optional visual), a brake-bias control.

HUD: a thin disc mark beside each tyre in the dash (white cold, green biting, yellow fading, red at the floor,
`game/tyre-gauge.ts`); `F2` lists the disc temperatures and the pull left.

Research behind it (About > Physics > Brakes, `BRAKE_RESEARCH` in `game/menu.ts`): [Brembo WRC](https://www.brembo.com/en/motorsport/wrc),
[Skoda Motorsport R5 brakes](https://www.skoda-motorsport.com/en/6-interesting-facts-about-fabia-r5-brakes-rally-technology/),
[DBA rotor bulletin](https://dba.com.au/wp-content/uploads/2022/10/Technical_Bulletin_DBA_MotorSport_Important_Information.pdf),
[high temperature fade](https://koreascience.or.kr/article/CFKO200111921184854.page),
[Wikipedia: brake fade](https://en.wikipedia.org/wiki/Brake_fade),
[Counterman: drum brakes](https://www.counterman.com/drum-brakes-the-beat-goes-on/).

## Reference numbers

The numbers come from the tests, not from this file: braking distances, lateral g and balance per car (`integration-tests/rally/handling.test.ts`;
`HANDLING_OUT=out.json` writes every number; `tests/rally/abs.test.ts` guards ABS: the fronts stay unlocked and steering under full brake) and stage times per
tyre and car (`integration-tests/rally/tyres.test.ts`, `car-matrix.test.ts`, each stage's `stage-<map>.test.ts`). At part pedal (60 %) no wheel locks. The
first stop of a stage (cold tyres, discs 80 K over the air) is longer than a warm one, mostly because of the cold tyre, not the pads. The home tyre family is
the best on every surface for every car (`tyres.test.ts`).

### Stage times

Autopilot with the stage climate on, every tyre with its matching set-up, careful / limit driver (`useExtraGrip`); `car-matrix.test.ts` drives only the
recommended pick over a stage. The recommended tyre is the fastest, or within about 0.5 %, for every car on every stage; the soft and hard compound of a
family are within 2 % (Gravel Hard ties Soft on Petralica). The wrong tyre on gravel costs the most (tarmac tyres +20-25 % on the test map and Petralica, the
road-tyre M3 +22 % on Petralica); on tarmac the careful driver barely sees it (it is capped at 151 km/h), the limit driver does (gravel tyres +5 % on Jackie,
Mixed ahead by 3 % on Ajvatovci), and the Zastava loses most (+16 % on gravel tyres on Jackie). Ajvatovci's 27 °C does not make a hard compound win. Car
character: the GT2 (slicks) is quickest on tarmac, the M3 and the rally cars are close, the Zastava is slowest everywhere (power, not grip).

## Tests

| File                                                                   | What it holds                                                                                                                                                                                              |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/rally/vehicle.test.ts`                                          | per-car bands (0-100, braking, top speed), lateral g ranks per surface, no tyre fitted (raw surfaces)                                                                                                      |
| `integration-tests/rally/stage-*.test.ts`                              | one file per map (`stage-harness.ts`): every car under test finishes every stage on the recommended pick, upright, tyres and discs in range                                                                |
| `integration-tests/rally/tyres.test.ts`                                | tyre data complete; the home family is best on its surface, mixed never best / worst; the recommended tyre is within 0.5 % of the fastest                                                                  |
| `tests/rally/tyre-types.test.ts`                                       | tyres in three families, hard vs soft windows, tyre grade (road < rally < slick, loose ground keeps 40 %), M3 mass                                                                                         |
| `tests/rally/car-setup.test.ts`                                        | sizes fit `wheelRadius`; presets: damping, ride height, compliance range per car; width effects; straight launch on loose ground                                                                           |
| `integration-tests/rally/car-matrix.test.ts`                           | the worst pick gets over steep hills flat out; cars rank by character; set-up alone is worth time                                                                                                          |
| `tests/rally/tyre-mesh.test.ts`, `suspension-mesh.test.ts`             | tyre and coil-over geometry (budget, size, tread depth order, rim switch; length by travel, one style per car)                                                                                             |
| `tests/rally/water-physics.test.ts`, `abs.test.ts`, `hull-fit.test.ts` | water acceleration per car; ABS keeps the fronts steering (a car without ABS ignores the setting); every car's hull follows its model                                                                      |
| `integration-tests/rally/gearing.test.ts`                              | gearing presets: race cars only, medium = own final drive, short < medium < long top speed, setup-screen top speed = sim                                                                                   |
| `tests/rally/tyre-temp.test.ts`, `brakes.test.ts`                      | tyre temperature (grip curves, climate per stage, warm-up, donut, reset) and brakes (torque, pad windows, heat, fade, cooling, water)                                                                      |
| `integration-tests/rally/handling.test.ts`                             | whole-car handling per car x tyre x set-up x surface (`handling-harness.ts`): steer ramps and steps, lift / power / brake mid-corner, handbrake, slalom, keyboard lock, braking, drops, jump landing, ruts |

`tyres.test.ts` and `car-matrix.test.ts` import the four stages directly (`test`, `petralica`, `jackie`, `ajvatovci`): a new map goes there too, with its own
`stage-<map>.test.ts` (`tests/rally/stage-playtests.test.ts` fails without one). Cars under test (`cars-under-test.ts`): every car by default and on pushes to
main; on a PR one car per drive type (Fabia, Zastava, M3 GT2) plus the cars it changed (`RALLY_CARS`, from `scripts/ci-affected.mjs`; `RALLY_CARS=all` runs
every car, `RALLY_CARS=fiesta` adds one). On a PR the worst-pick hills run only for changed cars (every map) and map roads (representative cars):
`RALLY_HILL_CARS` / `RALLY_HILL_MAPS`. The "worst pick" in `car-matrix.test.ts` is tarmac tyres on a gravel stage, gravel tyres on a tarmac or dusty-tarmac stage,
driven only over `hillSpots` (a few of each stage's steepest hills and tightest hairpin climbs, from a 50 km/h rolling start, flat out but lifting off for
bends; the autopilot only steers), never at rally pace: a wrong tyre flies off there by physics. Ajvatovci has its own margin test: Mixed ahead of Tarmac and
Gravel by > 1.5 % (limit driver).

## Research notes

**Rally tyre families** (the family matters more than the compound): Tarmac - wide, shallow tread, sticky, stiff
sidewall (asphalt rallies); Gravel - deep blocky tread, tall reinforced sidewall (gravel rallies); Mixed / all-surface -
medium blocks, what rallycross runs (half tarmac, half dirt); Snow - narrow, studded for ice; Wet tarmac - tarmac carcass
with deep grooves. Off their surface: a tarmac tyre on gravel can't bite through the stones - it skates and lets go
suddenly; a gravel tyre on tarmac squirms and slides but progressively, easy to catch; a mixed tyre is never the best on
clean tarmac or proper gravel, never terrible, best on dirty asphalt.

**Width and sidewall**: a wider tyre has a bigger contact patch - more grip and sharper response on tarmac; on loose
gravel it floats on top and ploughs a bow wave of stones - less grip, more drag. Narrow tyres cut down to the hard base
(why gravel rally tyres are narrow), but very narrow road tyres simply have little rubber. A tall sidewall is soft,
forgiving and lazy (absorbs rocks); a low profile is direct and snappy. Rally2: 205/65 R15 gravel, 235/40 R18 tarmac.

**Suspension**: gravel set-ups are soft with long travel (ride frequency ~1.4-1.9 Hz, ~250 mm) so the wheels follow the
ruts and stay loaded; tarmac set-ups are stiff and low (~2.5-3.5 Hz, ~120-150 mm) for less roll / pitch and faster
response. A tarmac car on rough gravel skips, hits the bump stops and loses grip; a gravel car on tarmac rolls and feels
vague but stays drivable. Rally cars carry two complete kits; road and circuit cars only adjust around one design point.
Hardware look: rally coil-overs long with remote reservoirs; road cars a plain MacPherson strut with a rubber boot; race
cars short stubby coil-overs with a piggyback reservoir, adjuster knob and helper spring.

## Design rules (arcade)

- The **wrong tyre / set-up must still get over every hill** flat out, with at most one reset (`car-matrix.test.ts` holds this
  on a few of each stage's steepest hills and tightest hairpin climbs; the Porsche 911 on Petralica's 8045 m hairpin is at
  that limit). The biggest
  "fun moment" lever is the Tarmac tyre's `slide` on loose ground (how sudden the breakaway is): 0.9 now (0.82 rolled the
  car over on the test map).
- The right pick is a modest bonus (+5-12 %) - it should feel planted, not change the car's personality; the wrong one is
  a clear penalty (-12 % gravel on tarmac up to -30-40 % tarmac on gravel). The loose shoulders (`gravel_loose`) punish a
  tarmac tyre hardest - the price for running wide.
- **Defaults are the best choice**: the stage's recommended tyre + set-up are preselected, most players never open the
  setup screen. Choices are not saved; a "<tyre> tyres on <surface>... hold on!" line at GO flags a poor / bad pick.
- No hidden mechanics: the setup screen shows the grip per surface for this car (`carGripRating`: best >= 0.97,
  good >= 0.82, poor >= 0.65 of the best compound's `mu`), the spring data and the car's adjustment range.
- One builder (`car-tyres.ts`) owns every grip multiplier; `tire.ts` stays untouched; `applySetup` only swaps axle
  numbers. Gearing follows the driven tyre's radius (`drivenRadius`), so a compound with a taller tyre gears longer.

## Open work

- [ ] **Hot-day stage or weather**: the hard compounds only pay off once a stage runs hot (soft overheats); none does today.
      Also camber gain with roll (next chassis phase) will move the front / rear balance.
- [ ] **Handling follow-ups**: keyboard play-test (Jackie, the test map's loose shoulders),
      then decide the Skoda Rally's `rear.grip` 1.03-1.05 (stops the 25-44 deg keyboard slides at 100-140 km/h on loose
      gravel, max g unchanged); M3 gravel play-test; lift-off rotation (optional).
- [ ] **Human play-test** (keyboard + pad): Zastava on tarmac (thin tyres = slides early), Bimmer M3 on Petralica gravel on
      its softest set-up + 16" tyres (skips, floats, still finishes), Skoda Rally stiff on gravel vs soft on Jackie, Jackie on
      gravel tyres, the test map on tarmac tyres, Petralica Mixed vs Gravel (should feel close). Tune `TYRES`,
      `sizeFactors`, the set-up match factors and the preset points; update the tables here when numbers move.
- [ ] **In-car coil-overs**: replace the Skoda Rally's thin damper link (`buildSuspensionGeometries`, `model.suspension`) by
      `buildCoilover` so the chosen set-up's spring colour shows through the open arches in game (`CarModel` option
      `{ setup }` + `setSetup`, spring length from the live compression). Bimmer / Zastava stay without (closed wells / none).
- [ ] **Asset debugger**: tyre + set-up pickers for `car:<id>` in `pages/asset-debug.ts`; `?susp=` in the car viewer.
- [ ] **Tyre look in motion**: the tread band is displaced geometry plus normal / groove maps (11-13k triangles a tyre); speed blur and a distance LOD are built; left: mud / wear
      colours.
- [ ] **Optional extras**: audio layers (tarmac squeal near the limit, gravel-tread hum on asphalt), co-driver style
      lines, tyre / set-up choice in the pause menu.
