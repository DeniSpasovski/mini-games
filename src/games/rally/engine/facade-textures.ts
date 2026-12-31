import { Rng } from '../../../shared/rng';
import renderUrl from './facades/render.webp';
import clayUrl from './facades/clay_brick.webp';
import brickUrl from './facades/brick_red.webp';
import rubbleUrl from './facades/rubble.webp';
import blockUrl from './facades/block.webp';
import sheetUrl from './facades/sheet.webp';
import slabUrl from './facades/slab.webp';
import ashlarUrl from './facades/ashlar.webp';
import sidingUrl from './facades/siding.webp';
import drystoneUrl from './facades/drystone.webp';
import timberUrl from './facades/timber.webp';
import timberVUrl from './facades/timber_v.webp';
import castPoleUrl from './facades/cast-pole.webp';
import cutFaceUrl from './props/cut-face.color.webp';
import pineBarkUrl from '../trees/bark/pine.webp';
import pileSandUrl from './props/pile-sand.webp';
import pileAggregateUrl from './props/pile-aggregate.webp';

/** One 3.2 m bay of a Poly Haven (CC0) scan, 512 px, neutralised where the vertex colour supplies the paint. */
const PHOTO_URLS = {
  render: renderUrl,
  clay: clayUrl,
  brick: brickUrl,
  rubble: rubbleUrl,
  block: blockUrl,
  sheet: sheetUrl,
  slab: slabUrl,
  ashlar: ashlarUrl,
  siding: sidingUrl,
  drystone: drystoneUrl,
  // (the Vodno gazebos' timber: boards along u, and turned so the grain runs up the posts; kit keys `timber` / `timberPost`)
  timber: timberUrl,
  timberV: timberVUrl,
  // (not facades: the Vodno trail start's stones and roots, landmark kit keys `limestone` / `bark`)
  cutFace: cutFaceUrl,
  pineBark: pineBarkUrl,
  // (the heaps of maps/shared/piles.ts, kit keys `sand` / `aggregate`)
  pileSand: pileSandUrl,
  pileAggregate: pileAggregateUrl,
  // (concrete power poles, kit key `castPole`; scripts/facades/bake-pole.py)
  castPole: castPoleUrl,
};
type PhotoId = keyof typeof PHOTO_URLS;
const photos = new Map<PhotoId, HTMLImageElement>();
export let facadePhotosReady = false;
Promise.all(
  (Object.keys(PHOTO_URLS) as PhotoId[]).map(async (id) => {
    const img = new Image();
    img.src = PHOTO_URLS[id];
    await img.decode();
    photos.set(id, img);
  }),
).then(
  () => (facadePhotosReady = true),
  () => (facadePhotosReady = true),
);

function photo(
  ctx: CanvasRenderingContext2D,
  id: PhotoId,
  w: number,
  h: number,
): void {
  const img = photos.get(id);
  if (img) ctx.drawImage(img, 0, 0, w, h);
  else {
    ctx.fillStyle = '#c9c4bb';
    ctx.fillRect(0, 0, w, h);
  }
}

/**
 * Building facade textures: ONE bay (3.2 m wide) x ONE floor (3.2 m tall) per tile, repeated across a
 * wall by world/building-mesh.ts (u = bays along the wall, v = floors up it). Drawn in light neutral
 * tones: the mesh multiplies a per-building vertex colour (brick red, tan, cream ...) on top, so a
 * handful of textures give every building its own colour while windows stay dark.
 */
export type FacadeId =
  | 'facade_brick'
  | 'facade_stucco'
  | 'facade_concrete'
  | 'facade_commercial'
  | 'facade_industrial'
  | 'facade_stone'
  | 'facade_plainstone'
  | 'facade_garage'
  | 'facade_clay'
  | 'facade_rubble'
  | 'facade_block'
  | 'facade_siding'
  | 'facade_drystone'
  | 'facade_limestone'
  | 'facade_bark'
  | 'facade_timber'
  | 'facade_timber_v'
  | 'facade_sand'
  | 'facade_aggregate'
  | 'facade_cast_pole'
  // The New York houses (world/period-building.ts): plain walls, and windows / doors drawn as their own quads.
  | 'facade_wall_brick'
  | 'facade_wall_siding'
  | 'facade_wall_render'
  | 'facade_win_sash'
  | 'facade_win_frame'
  | 'facade_win_shutter'
  | 'facade_door'
  | 'facade_shop'
  | 'facade_roller';

export interface FacadeDef {
  name: string;
  size: [number, number];
  color: boolean;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

type Ctx = CanvasRenderingContext2D;

function speckle(
  ctx: Ctx,
  w: number,
  h: number,
  seed: number,
  amount: number,
): void {
  const rng = new Rng(seed);
  for (let i = 0; i < (w * h) / 14; i++) {
    const v = rng.chance(0.5) ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${rng.range(0.02, 0.07) * amount})`;
    ctx.fillRect(
      rng.next() * w,
      rng.next() * h,
      rng.range(1, 3),
      rng.range(1, 3),
    );
  }
}

function glass(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  const g = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
  g.addColorStop(0, '#5b6f80');
  g.addColorStop(0.55, '#2c3944');
  g.addColorStop(1, '#202a33');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

/** Double-hung window: frame, two sashes, sill (stone) and an optional lintel. */
function window2(
  ctx: Ctx,
  cx: number,
  top: number,
  w: number,
  h: number,
  frame: string,
  sill: boolean,
  lintel: boolean,
): void {
  const x = cx - w / 2;
  ctx.fillStyle = frame;
  ctx.fillRect(x - 3, top - 3, w + 6, h + 6);
  glass(ctx, x, top, w, h);
  ctx.fillStyle = frame;
  ctx.fillRect(x, top + h / 2 - 1.5, w, 3); // meeting rail
  ctx.fillRect(cx - 1, top, 2, h); // mullion
  if (sill) {
    ctx.fillStyle = '#e9e5dc';
    ctx.fillRect(x - 6, top + h + 3, w + 12, 5);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x - 6, top + h + 8, w + 12, 2);
  }
  if (lintel) {
    ctx.fillStyle = '#e4e0d6';
    ctx.fillRect(x - 5, top - 9, w + 10, 6);
  }
}

function floorLine(
  ctx: Ctx,
  w: number,
  h: number,
  color = 'rgba(0,0,0,0.16)',
): void {
  ctx.fillStyle = color;
  ctx.fillRect(0, h - 2, w, 2);
}

/** One whole 3.2 m bay of a scan, nothing drawn on it. */
function plainWall(name: string, id: PhotoId): FacadeDef {
  return {
    name,
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      photo(ctx, id, W, H);
    },
  };
}

/** A window unit filling the whole tile (its quad is the window): frame, two sashes, `panes` muntin columns up top. */
function unit(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  panes: number,
): void {
  const frame = '#efece4';
  ctx.fillStyle = frame;
  ctx.fillRect(x, y, w, h);
  const t = 12;
  const mid = y + h * 0.5;
  glass(ctx, x + t, y + t, w - 2 * t, mid - y - 1.5 * t);
  glass(ctx, x + t, mid + t / 2, w - 2 * t, y + h - mid - 1.5 * t);
  ctx.fillStyle = frame;
  for (let i = 1; i < panes; i++)
    ctx.fillRect(x + (w * i) / panes - 2, y + t, 4, mid - y - 1.5 * t);
  if (panes > 1) ctx.fillRect(x + t, y + (mid - y) * 0.5, w - 2 * t, 4);
  // the upper sash's shadow on the lower one
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(x + t, mid + t / 2, w - 2 * t, 5);
}

export const FACADE_DEFS: Record<FacadeId, FacadeDef> = {
  facade_wall_brick: plainWall('House wall: brick', 'brick'),
  facade_wall_siding: {
    name: 'House wall: clapboard siding',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      // (the scan's boards stand upright: laid on their side, with the shadow under each lap)
      ctx.save();
      ctx.translate(W, 0);
      ctx.rotate(Math.PI / 2);
      photo(ctx, 'siding', H, W);
      ctx.restore();
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      for (let i = 0; i < 18; i++) ctx.fillRect(0, (H * i) / 18, W, H / 160);
    },
  },
  facade_wall_render: plainWall('House wall: render', 'render'),
  facade_win_sash: {
    name: 'House window: six-over-one sash, stone lintel and sill',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      ctx.fillStyle = '#d8d2c4';
      ctx.fillRect(0, 0, 192, 192);
      speckle(ctx, 192, 192, 57, 1.5);
      unit(ctx, 10, 20, 172, 154, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(10, 20, 172, 5);
      ctx.fillRect(0, 186, 192, 6);
    },
  },
  facade_win_frame: {
    name: 'House window: painted casing, one-over-one sash',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      ctx.fillStyle = '#f7f5ef';
      ctx.fillRect(0, 0, 192, 192);
      unit(ctx, 16, 14, 160, 160, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(16, 14, 160, 5);
      ctx.fillRect(0, 183, 192, 9);
    },
  },
  facade_win_shutter: {
    name: 'House window: sash between louvred shutters',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      ctx.fillStyle = '#3d4a44';
      ctx.fillRect(0, 0, 192, 192);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      for (let y = 8; y < 186; y += 9) ctx.fillRect(3, y, 186, 3);
      ctx.fillStyle = '#f7f5ef';
      ctx.fillRect(38, 0, 116, 192);
      unit(ctx, 46, 10, 100, 172, 1);
    },
  },
  facade_door: {
    name: 'House door leaf (tint with vertex colour)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      ctx.fillStyle = '#d6d6d6';
      ctx.fillRect(0, 0, 192, 192);
      glass(ctx, 48, 16, 96, 56);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 7;
      for (const [x, y, w, h] of [
        [26, 88, 60, 40],
        [106, 88, 60, 40],
        [26, 138, 60, 40],
        [106, 138, 60, 40],
      ])
        ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = '#6b5a2e';
      ctx.fillRect(160, 98, 12, 6);
    },
  },
  facade_shop: {
    name: 'Shopfront: glazing and door in a metal frame',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      ctx.fillStyle = '#54585c';
      ctx.fillRect(0, 0, 192, 192);
      glass(ctx, 6, 8, 122, 150);
      glass(ctx, 138, 8, 48, 176);
      ctx.fillStyle = 'rgba(235,240,245,0.12)';
      ctx.fillRect(10, 12, 40, 142);
      ctx.fillStyle = '#54585c';
      ctx.fillRect(65, 8, 4, 150);
      ctx.fillRect(138, 96, 48, 4);
      ctx.fillStyle = '#8d8a82';
      ctx.fillRect(6, 164, 122, 28);
    },
  },
  facade_roller: {
    name: 'Garage door: panelled roll-up (tint with vertex colour)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      ctx.fillStyle = '#d0d0d0';
      ctx.fillRect(0, 0, 192, 192);
      speckle(ctx, 192, 192, 91, 1.2);
      for (let y = 0; y < 192; y += 32) {
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(0, y + 29, 192, 3);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(0, y, 192, 2);
      }
    },
  },
  facade_brick: {
    name: 'Facade: brick row house (tint with vertex colour)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      const w = 192;
      const h = 192;
      photo(ctx, 'brick', w, h);
      window2(ctx, w / 2, 40, 62, 82, '#f1eee6', true, true);
      floorLine(ctx, w, h);
    },
  },
  facade_stucco: {
    name: 'Facade: stucco / siding house',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      const w = 192;
      const h = 192;
      photo(ctx, 'render', w, h);
      window2(ctx, w / 2, 48, 54, 74, '#fbfaf6', true, false);
      floorLine(ctx, w, h, 'rgba(0,0,0,0.1)');
    },
  },
  facade_concrete: {
    name: 'Facade: concrete apartment block (window band)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      const w = 192;
      const h = 192;
      photo(ctx, 'slab', w, h);
      // Spandrel panel, then a ribbon window with mullions.
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, h * 0.7, w, h * 0.3);
      glass(ctx, 12, 34, w - 24, 78);
      ctx.fillStyle = '#e4e1da';
      for (const x of [12, w / 2 - 2, w - 14]) ctx.fillRect(x, 34, 3, 78);
      ctx.fillRect(12, 34, w - 24, 3);
      ctx.fillRect(12, 109, w - 24, 3);
      floorLine(ctx, w, h, 'rgba(0,0,0,0.22)');
    },
  },
  facade_commercial: {
    name: 'Facade: commercial / institutional (large glazing)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      const w = 192;
      const h = 192;
      ctx.fillStyle = '#dcd9d1';
      ctx.fillRect(0, 0, w, h);
      speckle(ctx, w, h, 331, 1.2);
      glass(ctx, 14, 20, w - 28, 112);
      ctx.fillStyle = '#9ea4a8';
      ctx.fillRect(14, 20, w - 28, 4);
      ctx.fillRect(14, 128, w - 28, 4);
      for (const x of [14, w / 3 + 4, (2 * w) / 3 - 4, w - 18])
        ctx.fillRect(x, 20, 4, 112);
      floorLine(ctx, w, h, 'rgba(0,0,0,0.2)');
    },
  },
  facade_industrial: {
    name: 'Facade: industrial hall (corrugated cladding)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      const w = 192;
      const h = 192;
      photo(ctx, 'sheet', w, h);
      // High strip window.
      glass(ctx, 22, 18, w - 44, 22);
      ctx.fillStyle = '#9da2a5';
      ctx.fillRect(22, 18, w - 44, 2);
      ctx.fillRect(22, 38, w - 44, 2);
      floorLine(ctx, w, h, 'rgba(0,0,0,0.1)');
    },
  },
  facade_stone: {
    name: 'Facade: stone (church) with an arched window',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      const w = 192;
      const h = 192;
      photo(ctx, 'ashlar', w, h);
      const cx = w / 2;
      ctx.fillStyle = '#ece8de';
      ctx.beginPath();
      ctx.moveTo(cx - 24, 150);
      ctx.lineTo(cx - 24, 62);
      ctx.arc(cx, 62, 24, Math.PI, 0);
      ctx.lineTo(cx + 24, 150);
      ctx.fill();
      ctx.fillStyle = '#26323c';
      ctx.beginPath();
      ctx.moveTo(cx - 17, 148);
      ctx.lineTo(cx - 17, 62);
      ctx.arc(cx, 62, 17, Math.PI, 0);
      ctx.lineTo(cx + 17, 148);
      ctx.fill();
      ctx.fillStyle = '#ece8de';
      ctx.fillRect(cx - 1.5, 45, 3, 103);
    },
  },
  facade_plainstone: {
    name: 'Facade: plain stone blocks (mausoleum)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      const w = 192;
      const h = 192;
      photo(ctx, 'ashlar', w, h);
    },
  },
  facade_garage: {
    name: 'Facade: garage (block wall + roll-up door)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      const w = 192;
      const h = 192;
      photo(ctx, 'block', w, h);
      // Roll-up door.
      ctx.fillStyle = '#8f969b';
      ctx.fillRect(28, 46, w - 56, 140);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      for (let y = 52; y < 186; y += 11) ctx.fillRect(28, y, w - 56, 1.5);
    },
  },
  facade_clay: {
    name: 'Facade: unfinished red clay brick house',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      photo(ctx, 'clay', 192, 192);
      window2(ctx, 96, 48, 54, 74, '#f1eee6', true, false);
      floorLine(ctx, 192, 192, 'rgba(0,0,0,0.12)');
    },
  },
  facade_rubble: {
    name: 'Facade: lime-plastered rubble stone house',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      photo(ctx, 'rubble', 192, 192);
      window2(ctx, 96, 52, 46, 66, '#e8e4da', true, true);
      floorLine(ctx, 192, 192, 'rgba(0,0,0,0.1)');
    },
  },
  facade_block: {
    name: 'Facade: bare concrete block wall (shed, no door)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      photo(ctx, 'block', 192, 192);
      floorLine(ctx, 192, 192, 'rgba(0,0,0,0.12)');
    },
  },
  facade_siding: {
    name: 'Facade: clapboard / vinyl siding house',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      ctx.scale(W / 192, H / 192);
      photo(ctx, 'siding', 192, 192);
      window2(ctx, 96, 48, 54, 74, '#fbfaf6', true, false);
      ctx.fillStyle = 'rgba(40,60,70,0.5)';
      ctx.fillRect(96 - 27 - 17, 48, 13, 74);
      ctx.fillRect(96 + 27 + 4, 48, 13, 74);
      floorLine(ctx, 192, 192, 'rgba(0,0,0,0.1)');
    },
  },
  facade_drystone: {
    // No building wears it: the bare scan for landmark dry-stone walls (kit key `drystone`), grey limestone.
    name: 'Facade: dry-stone limestone wall (scan only)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      photo(ctx, 'drystone', W, H);
    },
  },
  facade_limestone: {
    // No building wears it: the rock cuts' layered limestone scan for landmark stones (kit key `limestone`).
    name: 'Landmark: layered limestone (scan only)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      photo(ctx, 'cutFace', W, H);
    },
  },
  facade_bark: {
    // No building wears it: the trees' pine bark scan (grey, the vertex colour browns it) for landmark roots (kit key `bark`).
    name: 'Landmark: pine bark (scan only)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      photo(ctx, 'pineBark', W, H);
    },
  },
  facade_timber: {
    // No building wears it: the gazebos' weathered timber boards (Poly Haven `wood_plank_wall`), browned by the vertex colour.
    name: 'Landmark: timber boards (scan only)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      photo(ctx, 'timber', W, H);
    },
  },
  facade_timber_v: {
    // The same turned a quarter way: grain up the gazebo posts.
    name: 'Landmark: timber posts (scan only)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      photo(ctx, 'timberV', W, H);
    },
  },
  facade_sand: {
    // No building wears it: dumped sand (Poly Haven `dense_sand`), tinted by the vertex colour (maps/shared/piles.ts).
    name: 'Landmark: sand heap (scan only)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      photo(ctx, 'pileSand', W, H);
    },
  },
  facade_aggregate: {
    // No building wears it: crushed stone (Poly Haven `gravel_floor_02`) for stone heaps and their spill.
    name: 'Landmark: crushed stone heap (scan only)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      photo(ctx, 'pileAggregate', W, H);
    },
  },
  facade_cast_pole: {
    // No building wears it: a spun-concrete power pole, once round (1.2 m) x 2.4 m of its height.
    name: 'Landmark: concrete power pole (scan only)',
    size: [512, 512],
    color: true,
    draw(ctx, W, H) {
      photo(ctx, 'castPole', W, H);
    },
  },
};
