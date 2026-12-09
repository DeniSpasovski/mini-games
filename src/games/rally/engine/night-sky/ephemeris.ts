/**
 * Where the moon, the sun and the stars stand over a place on a date (low-precision ephemeris after Paul Schlyter's
 * "How to compute planetary positions": the moon to ~0.1 deg with its main perturbations and topocentric parallax,
 * plenty for a sky drawn a few pixels per degree). DOM-free (tests run it in node).
 *
 * Scene axes: +X east, +Y up, +Z south (north = -Z). Equatorial axes: x -> RA 0h, y -> RA 6h, z -> north pole.
 */

const RAD = Math.PI / 180;
const rev = (x: number): number => x - Math.floor(x / 360) * 360;
const sind = (x: number): number => Math.sin(x * RAD);
const cosd = (x: number): number => Math.cos(x * RAD);

export type Vec3 = [number, number, number];
/** Row-major 3 x 3. */
export type Mat3 = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** Schlyter's day number: days from 2000 Jan 0.0 UT (JD - 2451543.5). */
export function dayNumber(
  year: number,
  month: number,
  day: number,
  utHours: number,
): number {
  return (
    Date.UTC(year, month - 1, day) / 86400000 +
    2440587.5 -
    2451543.5 +
    utHours / 24
  );
}

/** Mean obliquity of the ecliptic (deg). */
const obliquity = (d: number): number => 23.4393 - 3.563e-7 * d;

interface SunState {
  lon: number;
  M: number;
  w: number;
  r: number;
}
function sunState(d: number): SunState {
  const w = 282.9404 + 4.70935e-5 * d;
  const e = 0.016709 - 1.151e-9 * d;
  const M = rev(356.047 + 0.9856002585 * d);
  const E = M + (e / RAD) * sind(M) * (1 + e * cosd(M));
  const xv = cosd(E) - e;
  const yv = Math.sqrt(1 - e * e) * sind(E);
  return {
    lon: rev(Math.atan2(yv, xv) / RAD + w),
    M,
    w,
    r: Math.hypot(xv, yv),
  };
}

/** Moon: geocentric ecliptic longitude / latitude (deg, equinox of date) and distance (Earth radii). */
function moonEcliptic(d: number): { lon: number; lat: number; r: number } {
  const N = rev(125.1228 - 0.0529538083 * d);
  const i = 5.1454;
  const w = rev(318.0634 + 0.1643573223 * d);
  const a = 60.2666;
  const e = 0.0549;
  const M = rev(115.3654 + 13.0649929509 * d);
  let E = M + (e / RAD) * sind(M) * (1 + e * cosd(M));
  for (let k = 0; k < 5; k++)
    E = E - (E - (e / RAD) * sind(E) - M) / (1 - e * cosd(E));
  const xv = a * (cosd(E) - e);
  const yv = a * Math.sqrt(1 - e * e) * sind(E);
  const v = Math.atan2(yv, xv) / RAD;
  let r = Math.hypot(xv, yv);
  const xh = r * (cosd(N) * cosd(v + w) - sind(N) * sind(v + w) * cosd(i));
  const yh = r * (sind(N) * cosd(v + w) + cosd(N) * sind(v + w) * cosd(i));
  const zh = r * sind(v + w) * sind(i);
  let lon = Math.atan2(yh, xh) / RAD;
  let lat = Math.atan2(zh, Math.hypot(xh, yh)) / RAD;
  const sun = sunState(d);
  const Ms = sun.M;
  const Ls = sun.M + sun.w;
  const Lm = M + w + N;
  const D = Lm - Ls;
  const F = Lm - N;
  lon +=
    -1.274 * sind(M - 2 * D) +
    0.658 * sind(2 * D) -
    0.186 * sind(Ms) -
    0.059 * sind(2 * M - 2 * D) -
    0.057 * sind(M - 2 * D + Ms) +
    0.053 * sind(M + 2 * D) +
    0.046 * sind(2 * D - Ms) +
    0.041 * sind(M - Ms) -
    0.035 * sind(D) -
    0.031 * sind(M + Ms) -
    0.015 * sind(2 * F - 2 * D) +
    0.011 * sind(M - 4 * D);
  lat +=
    -0.173 * sind(F - 2 * D) -
    0.055 * sind(M - F - 2 * D) -
    0.046 * sind(M + F - 2 * D) +
    0.033 * sind(F + 2 * D) +
    0.017 * sind(2 * M + F);
  r += -0.58 * cosd(M - 2 * D) - 0.46 * cosd(2 * D);
  return { lon: rev(lon), lat, r };
}

/** Ecliptic (deg) -> equatorial unit vector (equinox of date). */
function eclToEq(lon: number, lat: number, ecl: number): Vec3 {
  const x = cosd(lat) * cosd(lon);
  const y = cosd(lat) * sind(lon);
  const z = sind(lat);
  return [x, y * cosd(ecl) - z * sind(ecl), y * sind(ecl) + z * cosd(ecl)];
}

function mul(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}
function mulM(a: Mat3, b: Mat3): Mat3 {
  const o = new Array(9).fill(0) as Mat3;
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      for (let k = 0; k < 3; k++) o[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c];
  return o;
}
const rotX = (a: number): Mat3 => [
  1,
  0,
  0,
  0,
  cosd(a),
  -sind(a),
  0,
  sind(a),
  cosd(a),
];
const rotZ = (a: number): Mat3 => [
  cosd(a),
  -sind(a),
  0,
  sind(a),
  cosd(a),
  0,
  0,
  0,
  1,
];

export interface SkyAt {
  /** Equatorial of date -> scene. */
  fromDate: Mat3;
  /** J2000 equatorial (star catalogue, Milky Way map) -> scene: precession to the date, then `fromDate`. */
  fromJ2000: Mat3;
  /** Unit directions in scene axes. The moon's is topocentric (parallax ~1 deg). */
  moon: Vec3;
  sun: Vec3;
  /** Elevations (deg). */
  moonElevation: number;
  sunElevation: number;
  /** Sun-moon-earth phase angle (deg): 0 = full, 180 = new. */
  phaseAngle: number;
  /** Lit share of the disc, 0..1. */
  illuminated: number;
  /** Moon distance (Earth radii) and its apparent angular radius (deg, topocentric). */
  moonDistance: number;
  moonRadius: number;
  /** The moon's illuminance (lux) above the atmosphere, normal to its light. */
  moonLux: number;
}

/**
 * The sky over a place (`lat`, `lon` deg, east +) at a local solar hour (12 = the sun due south, as the game's own sun
 * path in engine/environment.ts) on a date.
 */
export function skyAt(
  lat: number,
  lon: number,
  year: number,
  month: number,
  day: number,
  solarHour: number,
): SkyAt {
  const ut = solarHour - lon / 15;
  const d = dayNumber(year, month, day, ut);
  const ecl = obliquity(d);
  const sun = sunState(d);
  // Local sidereal time (deg) from the sun's mean longitude.
  const lst = rev(sun.M + sun.w + 180 + ut * 15 + lon);
  // Equatorial of date -> local meridian frame -> scene (east, up, south).
  const S: Mat3 = [0, 1, 0, cosd(lat), 0, sind(lat), sind(lat), 0, -cosd(lat)];
  const fromDate = mulM(S, rotZ(-lst));
  // Precession J2000 -> date: a turn about the ecliptic pole by the general precession in longitude.
  const p = (1.396971 * d) / 36525;
  const prec = mulM(rotX(ecl), mulM(rotZ(p), rotX(-ecl)));
  const fromJ2000 = mulM(fromDate, prec);

  const sunEq = eclToEq(sun.lon, 0, ecl);
  const m = moonEcliptic(d);
  const moonEq = eclToEq(m.lon, m.lat, ecl);
  const sunV = mul(fromDate, sunEq);
  let moonV = mul(fromDate, moonEq);
  // Topocentric: the moon stands lower by its parallax x cos(elevation).
  const par = Math.asin(1 / m.r) / RAD;
  const el = Math.asin(Math.max(-1, Math.min(1, moonV[1]))) / RAD;
  const az = Math.atan2(moonV[0], moonV[2]);
  const elT = el - par * cosd(el);
  moonV = [cosd(elT) * Math.sin(az), sind(elT), cosd(elT) * Math.cos(az)];

  const elong =
    Math.acos(
      Math.max(
        -1,
        Math.min(
          1,
          sunEq[0] * moonEq[0] + sunEq[1] * moonEq[1] + sunEq[2] * moonEq[2],
        ),
      ),
    ) / RAD;
  // The sun is ~390 x farther than the moon: the phase angle is 180 - elongation to within ~0.15 deg.
  const phase = 180 - elong;
  const a = Math.abs(phase);
  // Full moon at its mean distance: 0.267 lux; the lunar phase law (Allen) and the distance.
  const moonLux =
    0.267 * 10 ** (-0.4 * (0.026 * a + 4e-9 * a ** 4)) * (60.27 / m.r) ** 2;
  return {
    fromDate,
    fromJ2000,
    moon: moonV,
    sun: sunV,
    moonElevation: elT,
    sunElevation: Math.asin(Math.max(-1, Math.min(1, sunV[1]))) / RAD,
    phaseAngle: phase,
    illuminated: (1 + cosd(phase)) / 2,
    moonDistance: m.r,
    moonRadius: Math.asin(0.2725 / (m.r - sind(Math.max(0, elT)))) / RAD,
    moonLux,
  };
}

/**
 * The day (1..31) of a month whose night is nearest full moon at the hour (the game's night runs are full-moon nights
 * unless a stage says otherwise), checked at that hour each day.
 */
export function fullMoonDay(
  lat: number,
  lon: number,
  year: number,
  month: number,
  solarHour: number,
): number {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let best = 1;
  let bestA = Infinity;
  for (let day = 1; day <= days; day++) {
    const a = Math.abs(skyAt(lat, lon, year, month, day, solarHour).phaseAngle);
    if (a < bestA) {
      bestA = a;
      best = day;
    }
  }
  return best;
}

export { mul as mat3MulVec };
