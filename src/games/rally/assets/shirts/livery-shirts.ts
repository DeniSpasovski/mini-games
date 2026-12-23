/**
 * Spectator shirts after the cars' liveries: each design takes a point of the shirt in the person's rest pose (metres,
 * pelvis frame: x = their left, y up, z front) and returns its colour; `sleeve` = the point is on a sleeve. No lettering
 * and no sponsor marks, as the liveries.
 */
export type ShirtPaint = (
  x: number,
  y: number,
  z: number,
  sleeve?: boolean,
) => string;

const hash = (i: number, j: number): number => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** 0..1 triangle wave of period `p`. */
const saw = (v: number, p: number): number =>
  Math.abs(((((v / p) % 1) + 1) % 1) - 0.5) * 2;
/** Across the body's round, so a pattern carries over the sides. */
const around = (x: number, z: number): number => Math.atan2(x, z) * 0.16;

/** Colour `t` of the way (0..1) from `#rrggbb` `a` to `b`. */
function mix(a: string, b: string, t: number): string {
  const k = Math.min(1, Math.max(0, t));
  let out = '#';
  for (let i = 1; i < 6; i += 2) {
    const p = parseInt(a.slice(i, i + 2), 16);
    const q = parseInt(b.slice(i, i + 2), 16);
    out += Math.round(p + (q - p) * k)
      .toString(16)
      .padStart(2, '0');
  }
  return out;
}

export const LIVERY_SHIRTS: Record<string, ShirtPaint> = {
  // Bimmers: pixel blocks running diagonally, blue into red.
  blocks(x, y) {
    const c = 0.028;
    const i = Math.floor(x / c);
    const j = Math.floor(y / c);
    const t = (j + 0.5) * c - (i + 0.5) * c * 0.75 + (hash(i, j) - 0.5) * 0.09;
    const k = Math.floor(hash(j, i) * 3);
    if (t < 0.13) return ['#d71f26', '#ee2f33', '#b0141f'][k];
    if (t < 0.27) return ['#0b3a8f', '#1252b8', '#1b78e0'][k];
    if (t < 0.34 && hash(i + 9, j) < 0.45)
      return ['#3aa0f2', '#6cc3fb', '#1b78e0'][k];
    return '#ece4d8';
  },
  // Bimmers: white with a waving chequered flag in red, navy and blue, climbing to one shoulder.
  flag(x, y) {
    const c = 0.05;
    // Columns lean and sway up the shirt, rows ripple across it.
    const u = x - 0.22 * y - 0.017 * Math.sin((y / 0.3) * 2 * Math.PI);
    const v = y + 0.22 * x + 0.016 * Math.sin((x / 0.24) * 2 * Math.PI);
    const i = Math.floor((u + 0.11) / c);
    const j = Math.floor(v / c);
    const white = '#f1f1ef';
    if ((((i + j) % 2) + 2) % 2) return white;
    // Two columns of navy between red and blue, each colour starting lower than the last.
    if (i < 0) return mix('#e0262b', '#a50f16', (-0.1 - x) / 0.12);
    if (i < 2) return j < 8 ? '#232668' : white;
    if (j < 1 || j > 5 || x > 0.19) return white;
    return mix('#38b7de', '#0a5aa4', (x - 0.07) / 0.1);
  },
  // Bimmers: the three stripes, across the chest and sleeves.
  tricolour(x, y) {
    const t = y - 0.255 - Math.max(0, Math.abs(x) - 0.2) * 0.45;
    if (t > 0 && t < 0.034) return '#d4232b';
    if (t >= 0.034 && t < 0.068) return '#1f2c6c';
    if (t >= 0.068 && t < 0.102) return '#3f9be0';
    return '#eeede8';
  },
  // Audi: white, a red side cut on the slant and a red and grey stripe.
  audiRed(x, y) {
    const d = -x - (y - 0.2) * 0.55;
    if (d > 0.07) return '#c8141c';
    if (d > 0.052) return '#26272a';
    if (x > 0.035 && x < 0.075) return '#c8141c';
    if (x > 0.018 && x <= 0.035) return '#6d7278';
    return '#f1f2f3';
  },
  // Audi: white over yellow, short slanted bars on the chest.
  audiYellow(x, y) {
    if (y < 0.15) return '#f2bd0a';
    const s = x - (y - 0.4) * 0.7;
    if (y > 0.36 && y < 0.405) {
      if (s > 0.02 && s < 0.062) return '#26272a';
      if (s >= 0.062 && s < 0.104) return '#8a8178';
      if (s >= 0.104 && s < 0.146) return '#c8141c';
    }
    return '#e4e4df';
  },
  // Citroen: blue with white sleeves, red up the sides to half height, a yellow circle on the chest.
  citroenNavy(x, y, _z, sleeve) {
    if (sleeve) return '#f1f2f4';
    if (Math.hypot(x, y - 0.43) < 0.062) return '#f2c318';
    return Math.abs(x) > 0.095 && y < 0.24 ? '#a90810' : '#001f60';
  },
  // Citroen: red into blue up a slanted line, white shoulders.
  citroenBlend(x, y) {
    if (y > 0.415) return '#e6e6e2';
    const d = y - 0.11 - x * 0.55;
    if (d < 0) return '#12338f';
    if (d < 0.014) return '#e6e6e2';
    if (d < 0.028) return '#f2b01c';
    return '#c80d14';
  },
  // Citroen: white, a grey shoulder and red slashes.
  citroenSweep(x, y) {
    if (y - 0.9 * x > 0.45) return '#8b8885';
    if (y > 0.03 && y < 0.1 + x * 0.35) return '#c4101a';
    if (Math.abs(y - (0.245 + x * 0.42)) < 0.011 && x > -0.13) return '#c4101a';
    return '#e8e8e5';
  },
  // Fiesta: blue mountain ridges round the lower half.
  mountains(x, y, z) {
    const a = around(x, z);
    if (y < 0.08 + 0.075 * saw(a + 0.02, 0.17)) return '#1c4da6';
    if (y < 0.14 + 0.085 * saw(a + 0.11, 0.23)) return '#4fb0df';
    if (y < 0.2 + 0.07 * saw(a + 0.07, 0.14)) return '#a9c8e4';
    return '#f3f4f6';
  },
  // Fiesta and Mustang: two broad blue stripes, front to back.
  twin(x) {
    const a = Math.abs(x);
    return a > 0.018 && a < 0.066 ? '#16357f' : '#ecebe2';
  },
  // Mustang: navy, fine white contour lines, a white and red hem.
  contours(x, y, z) {
    const a = around(x, z);
    const d = y - 0.14 - 0.5 * x;
    if (d < -0.07) return y < 0.045 ? '#c8141c' : '#eceef0';
    if (d < 0.05 && saw(a * 0.9 + y * 0.45, 0.026) > 0.55) return '#eceef0';
    if (d > 0.14 && d < 0.19 && x > 0.05) return '#1f86d8';
    return '#1a2b55';
  },
  // Lancer: red with two white stripes off centre.
  lancerRed(x) {
    if ((x > 0.03 && x < 0.062) || (x > 0.078 && x < 0.094)) return '#eef0ee';
    return '#d11a20';
  },
  // Lancer: yellow with black blades sweeping back off each flank.
  blades(x, y, z) {
    const a = Math.abs(around(x, z));
    const u = y - 0.55 * a;
    if (a > 0.09 && u > 0.02 && u < 0.02 + (a - 0.09) * 0.45) return '#17181b';
    if (a > 0.1 && u > 0.105 && u < 0.105 + (a - 0.1) * 0.3) return '#17181b';
    if (a > 0.12 && u > 0.165 && u < 0.18) return '#2a62c8';
    return '#f2d312';
  },
  // The flag of North Macedonia: a yellow sun with eight widening rays on red, centred on the chest.
  macedonia(x, y) {
    const r = Math.hypot(x, y - 0.29);
    if (r < 0.058) return '#ffdd00';
    if (r < 0.07) return '#d20000';
    const eighth = Math.PI / 4;
    const a = Math.atan2(y - 0.29, x);
    const off = Math.abs(a - Math.round(a / eighth) * eighth);
    return off < 0.17 ? '#ffdd00' : '#d20000';
  },
  // Porsche: silver with three stripes, light blue, dark blue and red.
  threeStripes(x) {
    const t = x + 0.02;
    if (t > -0.064 && t < -0.028) return '#4aa3df';
    if (t > -0.018 && t < 0.018) return '#17265c';
    if (t > 0.028 && t < 0.064) return '#cf2027';
    return '#b9bdc0';
  },
  // Porsche: sky blue with the orange centre stripe.
  centreStripe(x) {
    const a = Math.abs(x);
    if (a < 0.047) return '#ee6a1c';
    if (a < 0.059) return '#17265c';
    return '#a9d2ea';
  },
  // Skoda: white, green bars growing down one side.
  greenBars(x, y) {
    const bars: [number, number, string][] = [
      [0.3, 0.012, '#93e6d3'],
      [0.262, 0.017, '#21c7a3'],
      [0.215, 0.023, '#21c7a3'],
      [0.16, 0.028, '#0b5446'],
      [0.1, 0.034, '#0b5446'],
    ];
    for (const [at, h, c] of bars)
      if (y > at && y < at + h && x > 0.015 - (y - at) * 0.9 - (0.3 - at) * 0.3)
        return c;
    return '#eae8e1';
  },
  // Subarus: blue with the gold crescent sweeping up from each flank.
  crescent(x, y) {
    const u = (Math.abs(x) - 0.02) / 0.17;
    if (u > 0 && u < 1.15) {
      const lo = 0.07 + 0.2 * u * u;
      const w = 0.075 * Math.sin(Math.PI * Math.min(1, u / 1.15));
      if (y > lo && y < lo + w) return '#f4c51c';
      if (y > lo - 0.014 && y < lo - 0.004 && u > 0.2) return '#a8780c';
    }
    return '#1a56c0';
  },
  // Subaru: light blue fading to purple, dark claw marks climbing from the hem.
  fade(x, y, z) {
    const a = around(x, z);
    const claw = saw(a - y * 0.35, 0.055);
    if (y < 0.06 + 0.2 * saw(a + 0.03, 0.19) && claw > 0.62) return '#16142a';
    return mix('#4fc4e8', '#8a35d0', (0.12 - x + y * 0.3) / 0.36);
  },
};

export const LIVERY_SHIRT_IDS: readonly string[] = Object.keys(LIVERY_SHIRTS);
