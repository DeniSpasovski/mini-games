import type { NightSkyDef } from '../../maps/shared/types';
import {
  litBy,
  luminance,
  sampleSkyView,
  type AtmosphereOptions,
} from '../atmosphere';
import { skyAt, type SkyAt } from './ephemeris';

/**
 * The light of a real night (DOM-free, tests run it in node): the moon from the ephemeris, the moonlit sky from the
 * day's atmosphere model (engine/atmosphere.ts) lit by the moon, the natural night sky (airglow, zodiacal light,
 * unresolved stars) and the glow of the map's towns, all in physical units, then in scene units. The whole diffuse sky
 * is baked into one table the dome, the stars (their limiting magnitude), the env map and the fog all read.
 *
 * Units: `LUX` scene units per lux; a radiance of 1 cd/m^2 is `LUX` in scene radiance (Lambert: L = albedo E / pi in
 * both). The full moon (~0.25 lux) gives the moon light of the old night look (0.2).
 */
export const LUX = 0.8;
/** cd/m^2 of a surface brightness of 0 mag / arcsec^2 (V). */
const MAG0 = 10.8e4;
export const cdOfMag = (s: number): number => MAG0 * 10 ** (-0.4 * s);
export const magOfCd = (l: number): number =>
  -2.5 * Math.log10(Math.max(1e-12, l) / MAG0);
/** The natural zenith sky of a dark site, average airglow (V mag / arcsec^2). */
export const NATURAL_SQM = 21.6;
/** The year the night runs in: the moon's phase and place on the stage's month depend on it. */
const YEAR = 2026;

/** Sky table: azimuth 0..360 deg (from +Z = south towards +X = east) x elevation (rows, square-root scale). */
export const NIGHT_TABLE_W = 256;
export const NIGHT_TABLE_H = 48;

type RGB = [number, number, number];

/** Moonlight's colour over sunlight's (the moon reflects red a little better than blue). */
const MOON_TINT: RGB = [1.05, 1.0, 0.91];
/** The natural night sky's colour (airglow green / red, starlight): near white to the eye. */
const NATURAL_TINT: RGB = [1.0, 1.0, 0.96];
/** Town light scattered in the air: sodium orange with white LED mixed in. */
const GLOW_TINT: RGB = [1.38, 0.92, 0.52];
/**
 * Rod vision (Purkinje shift): below ~0.1 cd/m^2 colour fades and what is left leans blue-green; the dim sky takes up to
 * `SCOTOPIC_MAX` of this tint over its own colour.
 */
const SCOTOPIC_TINT: RGB = [0.78, 0.97, 1.3];
const SCOTOPIC_MAX = 0.85;

function norm(c: RGB): RGB {
  const l = luminance(c);
  return [c[0] / l, c[1] / l, c[2] / l];
}
const MOON_N = norm(MOON_TINT);
const NATURAL_N = norm(NATURAL_TINT);
const GLOW_N = norm(GLOW_TINT);
const SCOTOPIC_N = norm(SCOTOPIC_TINT);

/** Share of rod vision at a luminance (cd/m^2): none above 0.1, `SCOTOPIC_MAX` from ~3e-4 down. */
export function scotopic(cd: number): number {
  const t = Math.min(
    1,
    Math.max(0, (-1 - Math.log10(Math.max(cd, 1e-9))) / 2.5),
  );
  return t * t * (3 - 2 * t) * SCOTOPIC_MAX;
}
function eyeColour(c: RGB, cdLum: number): RGB {
  const l = luminance(c);
  const s = scotopic(cdLum);
  return [
    c[0] + (l * SCOTOPIC_N[0] - c[0]) * s,
    c[1] + (l * SCOTOPIC_N[1] - c[1]) * s,
    c[2] + (l * SCOTOPIC_N[2] - c[2]) * s,
  ];
}

/** Relative air mass at an elevation (deg), Kasten-Young. */
export function airMass(el: number): number {
  const e = Math.max(0, el);
  return (
    1 / (Math.sin((e * Math.PI) / 180) + 0.50572 * (e + 6.07995) ** -1.6364)
  );
}

export interface GlowSource {
  name: string;
  /** Bearing (deg, from +Z = south towards +X = east) and distance (km). */
  azimuth: number;
  distance: number;
  /** Added zenith luminance (cd/m^2). */
  zenith: number;
  /** Its dome toward the town: peak over `zenith`, height scale and half-width (deg). */
  peak: number;
  height: number;
  width: number;
}

/** The towns' glow over a place, scaled so the moonless zenith comes out at `sqm` (Walker's law: pop x d^-2.5). */
export function glowSources(def: NightSkyDef): GlowSource[] {
  const kx = 111.32 * Math.cos((def.lat * Math.PI) / 180);
  const raw = def.towns.map((t) => {
    const east = (t.lon - def.lon) * kx;
    const south = -(t.lat - def.lat) * 110.57;
    const d = Math.max(0.3, Math.hypot(east, south));
    const radius = t.radius ?? 1.2 * Math.sqrt(t.pop / 1e4);
    // Walker's law holds from ~10 km out; nearer, a town lights less of the sky overhead than it predicts.
    const near = Math.max(d, radius, 6);
    return {
      name: t.name,
      azimuth: ((Math.atan2(east, south) * 180) / Math.PI + 360) % 360,
      distance: d,
      w: t.pop * near ** -2.5,
      peak: Math.max(1, Math.min(60, 6 + 2 * d) * (def.domes ?? 1)),
      height: Math.min(
        30,
        Math.max(5, (0.7 * Math.atan2(6, d) * 180) / Math.PI),
      ),
      width: Math.min(
        90,
        Math.max(12, (Math.atan2(radius, d) * 180) / Math.PI + 10),
      ),
    };
  });
  const total = raw.reduce((a, r) => a + r.w, 0);
  const added = Math.max(0, cdOfMag(def.sqm) - cdOfMag(NATURAL_SQM));
  return raw.map(({ w, ...r }) => ({
    ...r,
    zenith: total > 0 ? (added * w) / total : 0,
  }));
}

/**
 * An overcast night's cloud base in scene radiance, as the dark-adapted eye sees it: the towns' light bounced back off
 * the deck (clouds over a town are ~3x its clear-night zenith glow, so a city's overcast sky is a lit orange-grey and a
 * dark site's stays black). The moon and stars are gone behind it.
 */
export function overcastNight(def: NightSkyDef): RGB {
  const glow = Math.max(0, cdOfMag(def.sqm) - cdOfMag(NATURAL_SQM)) * 3;
  const c: RGB = [0, 0, 0];
  for (let k = 0; k < 3; k++) c[k] = glow * (0.3 + 0.7 * GLOW_N[k]) * LUX;
  return eyeColour(c, luminance(c) / LUX);
}

/** Moonless sky luminance (cd/m^2, no colour) and its town-glow share at a view direction: natural + towns. */
function moonless(
  el: number,
  az: number,
  glows: GlowSource[],
  extK: number,
): { natural: number; glow: number; dome: number } {
  const s = Math.sin((Math.max(0, el) * Math.PI) / 180);
  // Airglow brightens toward the horizon (longer path through its layer) until extinction takes over.
  const ext = 10 ** (-0.4 * extK * (airMass(el) - 1));
  const natural =
    cdOfMag(NATURAL_SQM) * (1 + 1.6 * (1 - s) ** 3) * Math.max(0.35, ext);
  // The towns' light overhead (scattered over long paths, mixed) and its domes over each town (their lamps' colour).
  let glow = 0;
  let dome = 0;
  for (const g of glows) {
    let da = Math.abs(az - g.azimuth) % 360;
    if (da > 180) da = 360 - da;
    glow += g.zenith * (1 + 0.5 * (1 - s));
    dome +=
      g.zenith *
      g.peak *
      Math.exp(-Math.max(0, el) / g.height) *
      Math.exp(-(da * da) / (2 * g.width * g.width));
  }
  return { natural, glow, dome };
}

export interface NightLight {
  sky: SkyAt;
  /** The date drawn (the full-moon night of the stage's month unless offset). */
  date: { year: number; month: number; day: number };
  /** Moonlight on the scene (RGB irradiance, normal to its light; 0 with the moon down). */
  moonLight: RGB;
  /** The moon disc's colour through the air, as cones see it (luminance 1 at the zenith, less low down). */
  moonDisc: RGB;
  /** Diffuse sky radiance in scene units after the eye's colour shift, `NIGHT_TABLE_W` x `NIGHT_TABLE_H` RGB. */
  table: Float32Array;
  /** The sky's irradiance on flat ground (scene) and the horizon's mean colour (scene radiance). */
  irradiance: RGB;
  horizon: RGB;
  /** Zenith brightness now (V mag / arcsec^2). */
  zenithSqm: number;
  /** Star extinction (mag per air mass). */
  extK: number;
  glows: GlowSource[];
}

/**
 * A night at `hour` (local solar, 12 = noon) in a month: the night of its first day in `YEAR`, so the moon's phase and
 * place follow the time of year (2026: full in April - July, waning gibbous in September - November, waxing gibbous in
 * January), `moonDays` later (`?moonday=`: 14 = about new moon).
 */
export function nightLight(
  def: NightSkyDef,
  month: number,
  hour: number,
  atmosphere: AtmosphereOptions,
  turbidity: number,
  moonDays = 0,
): NightLight {
  const when = new Date(Date.UTC(YEAR, month - 1, 1 + Math.round(moonDays)));
  const date = {
    year: when.getUTCFullYear(),
    month: when.getUTCMonth() + 1,
    day: when.getUTCDate(),
  };
  const sky = skyAt(def.lat, def.lon, date.year, date.month, date.day, hour);
  // Extinction (mag per air mass, V): ~0.2 in clean air, more in a hazy valley.
  const extK = Math.min(0.45, 0.12 + 0.05 * turbidity);
  const glows = glowSources(def);
  const moonUp = sky.moonElevation > -0.5;
  const lit = moonUp ? litBy(Math.max(0, sky.moonElevation), atmosphere) : null;
  const moonAz = Math.atan2(sky.moon[0], sky.moon[2]);
  const lux = sky.moonLux;

  const moonLight: RGB = [0, 0, 0];
  const moonDisc: RGB = [0, 0, 0];
  if (lit) {
    const z = luminance(litBy(90, atmosphere).beam);
    for (let i = 0; i < 3; i++) moonDisc[i] = (lit.beam[i] * MOON_N[i]) / z;
  }
  // The eye's adaptation: moonlit ground of albedo ~0.15 (cd/m^2).
  let adapt = 0;
  if (lit && sky.moonElevation > 0) {
    const ground =
      lux * luminance(lit.beam) * Math.sin((sky.moonElevation * Math.PI) / 180);
    adapt = (ground * 0.15) / Math.PI;
    const c = eyeColour(
      [
        lit.beam[0] * MOON_N[0] * lux,
        lit.beam[1] * MOON_N[1] * lux,
        lit.beam[2] * MOON_N[2] * lux,
      ],
      adapt,
    );
    for (let i = 0; i < 3; i++) moonLight[i] = c[i] * LUX;
  }

  const W = NIGHT_TABLE_W;
  const H = NIGHT_TABLE_H;
  const table = new Float32Array(W * H * 3);
  const px: RGB = [0, 0, 0];
  const irr: RGB = [0, 0, 0];
  const hor: RGB = [0, 0, 0];
  let horN = 0;
  for (let j = 0; j < H; j++) {
    const v = j / (H - 1);
    const el = Math.max(0.2, v * v * 90);
    const elR = (el * Math.PI) / 180;
    for (let i = 0; i < W; i++) {
      const azD = ((i + 0.5) / W) * 360;
      const azR = (azD * Math.PI) / 180;
      const c: RGB = [0, 0, 0];
      const m = moonless(el, azD, glows, extK);
      for (let k = 0; k < 3; k++)
        c[k] =
          m.natural * NATURAL_N[k] +
          m.glow * (0.5 + 0.5 * GLOW_N[k]) +
          m.dome * GLOW_N[k];
      // Town light keeps its colour where it is bright; the moonlit sky shifts with the eye's adaptation (the moonlit
      // land), not spot by spot, so the haze round the moon stays the night's blue-grey instead of turning beige.
      const e = eyeColour(c, luminance(c));
      if (lit) {
        let rel = Math.abs(azR - moonAz) % (2 * Math.PI);
        if (rel > Math.PI) rel = 2 * Math.PI - rel;
        sampleSkyView(lit.lut, elR, rel, px);
        const mc: RGB = [
          px[0] * MOON_N[0] * lux,
          px[1] * MOON_N[1] * lux,
          px[2] * MOON_N[2] * lux,
        ];
        const me = eyeColour(mc, adapt);
        for (let k = 0; k < 3; k++) e[k] += me[k];
      }
      const o = (j * W + i) * 3;
      for (let k = 0; k < 3; k++) table[o + k] = e[k] * LUX;
    }
  }
  // Irradiance on flat ground: integrate the table (rows are at square-root spaced elevations).
  for (let j = 0; j < H; j++) {
    const v0 = Math.max(0, (j - 0.5) / (H - 1));
    const v1 = Math.min(1, (j + 0.5) / (H - 1));
    const e0 = (v0 * v0 * 90 * Math.PI) / 180;
    const e1 = (v1 * v1 * 90 * Math.PI) / 180;
    // Solid angle of the band x cos(zenith) = 2 pi int sin(e) cos(e) de, split over W columns.
    const band = (Math.PI * (Math.sin(e1) ** 2 - Math.sin(e0) ** 2)) / W;
    for (let i = 0; i < W; i++) {
      const o = (j * W + i) * 3;
      for (let k = 0; k < 3; k++) irr[k] += table[o + k] * band;
    }
  }
  const row = Math.round(Math.sqrt(1.5 / 90) * (H - 1));
  for (let i = 0; i < W; i++) {
    const o = (row * W + i) * 3;
    for (let k = 0; k < 3; k++) hor[k] += table[o + k];
    horN++;
  }
  const zo = (H - 1) * W * 3;
  return {
    sky,
    date,
    moonLight,
    moonDisc,
    table,
    irradiance: irr,
    horizon: [hor[0] / horN, hor[1] / horN, hor[2] / horN],
    zenithSqm: magOfCd(
      luminance([table[zo], table[zo + 1], table[zo + 2]]) / LUX,
    ),
    extK,
    glows,
  };
}
