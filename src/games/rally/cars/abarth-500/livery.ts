import { atlasKit, rect, type Pt } from '../shared/atlas-painter';
import { plainCrew, type LiveryInfo } from '../shared/livery';
import type { CarAtlas } from '../shared/types';
import source from './model.source.json';

/**
 * Runtime paint of the Abarth 500's body (atlas layout in model.source.json): the two-colour scheme of the rally Abarth
 * (`own`: arches, sills, bumper lips and mirrors in the second colour, a stripe over bonnet and roof) and the sun strip
 * on the windscreen. The start numbers are not painted: door plates and `bonnetNumber`.
 */
const A = source.atlas;
const kit = atlasKit(A);
const { baseCoat, K, frontPx } = kit;

const RED = '#a8131b';
const GOLD = '#c9a13c';
const INK = '#17181b';
const WHITE = '#f1efea';

/** The axles and hub height the arch bands are drawn round (scripts/car-model/abarth-500/source.py). */
const HUB_Y = 0.351;
const AXLES = [0.9, -1.409];
/** The arch's opening and how wide the painted band round it is (m). */
const ARCH = { r: 0.336, band: 0.136 };
/** The sill band's top, level with the front bumper's lip so the two meet round the corner; higher behind. */
const SILL = 0.34;
const REAR_LIP = 0.45;
/** The sun strip's box on the front chart: half width, bottom and top (m). */
const STRIP = { x: 0.553, y0: 1.32, y1: 1.52 };

/** The painted band round a wheel, from the sill up and over. */
function archBand(z: number): Pt[] {
  const n = 24;
  const ring = (r: number): Pt[] => {
    const a0 = Math.asin((0.2 - HUB_Y) / r);
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = a0 + ((Math.PI - 2 * a0) * i) / n;
      return [z + Math.cos(a) * r, HUB_Y + Math.sin(a) * r];
    });
  };
  return [...ring(ARCH.r + ARCH.band), ...ring(ARCH.r - 0.03).reverse()];
}

/** The second colour of the own design: gold on a red car, red on a white one. */
const accentOf = (base: string): string => (base === RED ? GOLD : RED);

function twoTone(p: InstanceType<typeof kit.Painter>, base: string): void {
  const accent = accentOf(base);
  // Sills between the wheels, and the lower edge of both bumpers.
  p.side(rect(AXLES[1], 0.1, 1.75, SILL), accent);
  p.side(rect(-2.05, 0.1, AXLES[1], REAR_LIP), accent);
  for (const z of AXLES) p.side(archBand(z), accent);
  p.end('front', rect(0, 0.1, 0.98, SILL), accent);
  p.end('rear', rect(0, 0.1, 0.98, REAR_LIP), accent);
  // Mirror caps, whichever way their faces look.
  p.side(rect(0.2, 1.05, 0.4, 1.2), accent);
  p.top(rect(0.2, 0.79, 0.4, 0.97), accent);
  p.end('front', rect(0.79, 1.05, 0.97, 1.2), accent);
  p.end('rear', rect(0.79, 1.05, 0.97, 1.2), accent);
  // A stripe off centre, up the bonnet and over the roof.
  p.top(rect(0.85, 0.12, 1.75, 0.25), accent, false);
  p.top(rect(-1.45, 0.12, 0.12, 0.25), accent, false);
  p.end('front', rect(0.12, 0.6, 0.25, 0.98), accent, false);
}

function paint(ctx: CanvasRenderingContext2D, info: LiveryInfo): void {
  baseCoat(ctx, info.base);
  const p = new kit.Painter(ctx);
  if (info.design === 'own') twoTone(p, info.base);

  // Sun strip: white with dark letters.
  const [x0, y1] = frontPx(-STRIP.x, STRIP.y0);
  const [x1, y0] = frontPx(STRIP.x, STRIP.y1);
  ctx.fillStyle = WHITE;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.fillStyle = INK;
  ctx.font = `bold italic ${Math.round(0.072 * K)}px Arial, "Liberation Sans", Helvetica, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const [cx, cy] = frontPx(0, 1.437);
  ctx.fillText('GRAVEL RALLY', cx, cy, 0.82 * K);
}

export const abarth500Livery: CarAtlas = {
  width: Math.ceil(A.width * K),
  height: Math.ceil(A.height * K),
  layout: A,
  paint,
  crew: (info) =>
    info.design === 'own'
      ? {
          main: info.base,
          second: accentOf(info.base),
          third: WHITE,
          motif: 'stripes',
        }
      : plainCrew(info.base),
};
