import type { SuitId } from '../../assets/builders/crew-suit-designs';
import type { PaintFinish } from './paint-finish';
import type { BonnetNumber } from './rally-badge';
import type { CarDef } from './types';

/**
 * What a livery painter draws (`CarAtlas.paint`): `plain` = one colour, `team` = the car's own shapes in the colours given
 * (parked team cars), anything else = one named set of graphics. The shared ones live in `shared/designs/`.
 */
export type LiveryDesign =
  | 'plain'
  | 'team'
  /** The car's own graphics, on no other car. */
  | 'own'
  /** White front, blue rear breaking into a chequered flag (both Bimmers). */
  | 'flag'
  /** Diagonal white / blue / red blocks (both Bimmers). */
  | 'blocks'
  /** Three-colour stripes along the flanks and over the car (both Bimmers). */
  | 'tricolour'
  /** Yellow crescent and stripes on the rear quarters (both Subarus). */
  | 'swoosh'
  /** Two broad stripes from nose to tail (both Fords). */
  | 'twin'
  /** One broad edged stripe from nose to tail and a thin one along the sills (Porsche). */
  | 'stripe'
  /** Pointed curved blades along the flanks and on the bonnet (Lancer). */
  | 'blades'
  /** Red with blue corners and pillars behind thin white lines, white roof, yellow and red stripe on its rail (C4). */
  | 'blend'
  /** White with a grey sweep over the wings, doors and rear quarters, red slashes beside it (C4). */
  | 'sweep'
  /** Light blue fading to purple, torn black panels with paint runs (WRX STI). */
  | 'fade'
  /** White, yellow along the sills and over the rear quarters, black, grey and red bars (both Audis). */
  | 'bars'
  /** White, teal and navy wedges along the doors, chevrons into a blue tail (Zastava Rally); orange and white arrow heads on blue (Saxo). */
  | 'shards'
  /** Black with fine silver lines over the whole car, silver sills (190E). */
  | 'grid'
  /** White over a yellow that climbs to the tail, green and red lines (190E); white over a climbing red (Saxo). */
  | 'split'
  /** White with a red arrow head on the bonnet and a red wedge to the tail (190E). */
  | 'arrow'
  /** Silver nose running into a black tail, teal lines (190E). */
  | 'flow';

/** One entry of a car's livery menu: a livery, or a plain colour the car (or its maker) was sold in. */
export interface CarPaint {
  name: string;
  /** Body colour. */
  base: string;
  /** Graphics over the body colour (default: none, a plain colour). */
  design?: Exclude<LiveryDesign, 'plain' | 'team'>;
  /** Paint finish (default: the car's own). */
  finish?: PaintFinish;
  /** `pearl` only: the colour the paint turns to where the body curves away. */
  flip?: string;
  /** Two-tone paint: the lower body (a car whose painter knows where the line runs). */
  lower?: string;
  /** Colour of the car's `liveryParts` (default: the body colour, their own colours in the car's `own` design). */
  parts?: string;
  /** Wheel colour (default: the car's own). */
  rim?: string;
  /** Brake caliper colour (default: the car's own). */
  caliper?: string;
  /** The player's car number on the bonnet (race cars; default: only on the door plates). */
  bonnetNumber?: BonnetNumber;
}

/** A livery's colours and graphics, as the painters get them. */
export interface LiveryInfo {
  base: string;
  /** The two graphics colours of a `team` livery (every other design has its own). */
  accent: string;
  accent2: string;
  design: LiveryDesign;
  finish?: PaintFinish;
  flip?: string;
  lower?: string;
  parts?: string;
  rim?: string;
  caliper?: string;
  bonnetNumber?: BonnetNumber;
}

/**
 * A livery is stored, shared in links and kept in replays as one number: the index in the car's `model.paints` (so
 * entries are only ever added at the end), or `CUSTOM_LIVERY` + 0xrrggbb for the player's own colour (in the finish of
 * the car's first plain colour).
 */
export const CUSTOM_LIVERY = 0x1000000;
export const MAX_LIVERY = CUSTOM_LIVERY + 0xffffff;

export const customLivery = (hex: string): number =>
  CUSTOM_LIVERY + parseInt(hex.slice(1), 16);

/** The player's own colour of a livery number (`#rrggbb`), undefined for one of the car's paints. */
export const customColor = (livery: number): string | undefined =>
  livery >= CUSTOM_LIVERY && livery <= MAX_LIVERY
    ? `#${(livery - CUSTOM_LIVERY).toString(16).padStart(6, '0')}`
    : undefined;

/** A livery number the car has: its own colour or an entry of its list, else 0 (the first). */
export const validLivery = (def: CarDef, livery: number): number =>
  customColor(livery) || def.model.paints[livery] ? livery : 0;

/** A car's livery numbers in menu order: the liveries, then the plain colours. */
export const liveryOrder = (def: CarDef): number[] =>
  def.model.paints
    .map((_, i) => i)
    .sort(
      (a, b) =>
        Number(!def.model.paints[a].design) -
        Number(!def.model.paints[b].design),
    );

/** Player-facing name of a livery number. */
export const liveryName = (def: CarDef, livery: number): string =>
  customColor(livery)
    ? 'Custom colour'
    : def.model.paints[validLivery(def, livery)].name;

/**
 * Colours and graphics of livery number `livery` on a car. No lettering: the car number + rally name are separate
 * decals (rally-badge.ts).
 */
export function liveryInfo(def: CarDef, livery: number): LiveryInfo {
  const p: CarPaint = customColor(livery)
    ? {
        name: '',
        base: customColor(livery)!,
        finish: def.model.paints.find((q) => !q.design)?.finish,
      }
    : def.model.paints[validLivery(def, livery)];
  return {
    base: p.base,
    accent: p.base,
    accent2: p.base,
    design: p.design ?? 'plain',
    finish: p.finish,
    flip: p.flip,
    lower: p.lower,
    parts: p.parts,
    rim: p.rim,
    caliper: p.caliper,
    bonnetNumber: p.bonnetNumber,
  };
}

/** The shape of a livery's graphics, as far as a suit or a helmet can carry it. */
export type CrewMotif =
  'plain' | 'stripes' | 'slant' | 'split' | 'peaks' | 'swoosh' | 'checker';

/**
 * What the crew wears with a livery (assets/builders/crew.ts): the suit's own colour, the colour of its graphics and a
 * second colour in them, and the motif they are drawn in. Suit and helmet match the car without copying it.
 */
export interface CrewLivery {
  main: string;
  second: string;
  third: string;
  motif: CrewMotif;
  /** The suit's own design, where the car's graphics carry onto it (else the motif). */
  suit?: SuitId;
}

/** How far apart two colours are (0 = the same, ~1.7 = black to white). */
export const colorGap = (a: string, b: string): number => {
  const h = (c: string, i: number): number =>
    parseInt(c.slice(1 + i * 2, 3 + i * 2), 16) / 255;
  return Math.hypot(h(a, 0) - h(b, 0), h(a, 1) - h(b, 1), h(a, 2) - h(b, 2));
};

const CREW_WHITE = '#eeeeea';
const CREW_DARK = '#23252b';
const CREW_SILVER = '#9aa0a8';

/** The crew of a car in one plain colour: that colour with white panels (charcoal on a light car) and a dark trim. */
export function plainCrew(base: string): CrewLivery {
  const second =
    colorGap(base, CREW_WHITE) >= colorGap(base, CREW_DARK)
      ? CREW_WHITE
      : CREW_DARK;
  const rest = second === CREW_WHITE ? CREW_DARK : CREW_WHITE;
  return {
    main: base,
    second,
    third: colorGap(base, rest) > 0.3 ? rest : CREW_SILVER,
    motif: 'plain',
  };
}

/** What the crew of a car wears: its livery's own answer (`CarAtlas.crew`), else the plain suit in its paint. */
export function crewLivery(def: CarDef, info: LiveryInfo): CrewLivery {
  if (info.design === 'plain') return plainCrew(info.base);
  const atlas = def.model.gltf?.atlas ?? def.model.custom?.atlas;
  return atlas?.crew?.(info) ?? plainCrew(info.base);
}
