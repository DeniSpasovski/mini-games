// The rally sky model against real clear skies (tests/rally/fixtures/sky-targets.json, from sky-targets.py): the same
// statistics at each real sky's sun height, for clear and hazy air, with and without the hue correction (`SKY_HUE`,
// on in the game).
//   node --experimental-strip-types scripts/rally/sky-check.mjs [turbidity,...]
import fs from 'node:fs';
import {
  daylight,
  mieFromTurbidity,
  skyStats,
} from '../../src/games/rally/engine/atmosphere.ts';

const targets = JSON.parse(
  fs.readFileSync(
    new URL('../../tests/rally/fixtures/sky-targets.json', import.meta.url),
  ),
);
const turbidities = (process.argv[2] ?? '2,4').split(',').map(Number);
const keys = [
  'skyShare',
  'sky_rg_bg',
  'total_rg_bg',
  'zenith_rg_bg',
  'midAnti_rg_bg',
  'horizonSide_rg_bg',
  'horizonAnti_rg_bg',
];
const fmt = (v) =>
  (Array.isArray(v)
    ? v.map((x) => x.toFixed(2)).join('/')
    : v.toFixed(3)
  ).padStart(10);
console.log(
  'sky'.padEnd(34) +
    'el'.padStart(5) +
    keys.map((k) => k.replace('_rg_bg', '').padStart(10)).join(''),
);
for (const [name, real] of Object.entries(targets)) {
  console.log(
    name.padEnd(34) +
      real.sunEl.toFixed(1).padStart(5) +
      keys.map((k) => fmt(real[k])).join(''),
  );
  for (const t of turbidities)
    for (const hue of [false, true]) {
      const opts = {
        mie: mieFromTurbidity(t),
        altitude: 600,
        albedo: 0.15,
        hue,
      };
      const s = skyStats(daylight(real.sunEl, opts), real.sunEl);
      console.log(
        `  model t${t}${hue ? ' hue' : ''}`.padEnd(34) +
          ''.padStart(5) +
          keys.map((k) => fmt(s[k])).join(''),
      );
    }
}
