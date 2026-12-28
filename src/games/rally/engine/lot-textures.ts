import { hash3, Rng } from '../../../shared/rng';

/**
 * Textures of the hand-modelled lots (maps/ajvatovci/start-row): render, sandwich panels, trapezoid
 * sheeting, roller doors, glass, yard asphalt, pavers, concrete, wire fence, roof membrane, solar
 * panels, striped barrier, signs; and of the hilltop church (maps/ajvatovci/hilltop): cut limestone,
 * rubble stone, clay roof tiles; the terracotta brick infill of the Vodno crossroad hotel. Drawn on canvases like every texture in `textures.ts`, which
 * registers them (`LOT_DEFS`). Wall textures are light neutrals: the meshes multiply a per-building
 * vertex colour on top. The metres each texture covers is written on its entry, and
 * `build/materials.ts` sets the UVs to match.
 *
 * (The noise helpers are small copies of the ones in `textures.ts`: that file imports this one.)
 */
export type LotTextureId =
  | 'lot_render'
  | 'lot_panel'
  | 'lot_sheet'
  | 'lot_roller_door'
  | 'lot_glass'
  | 'lot_asphalt'
  | 'lot_pavers'
  | 'lot_concrete'
  | 'lot_fence'
  | 'lot_roofing'
  | 'lot_shingles'
  | 'lot_solar'
  | 'lot_barrier'
  | 'lot_sign_mileks'
  | 'lot_sign_station'
  | 'lot_sign_village'
  | 'lot_ashlar'
  | 'lot_rubble'
  | 'lot_roof_tiles'
  | 'lot_pantiles'
  | 'lot_brick'
  | 'lot_brick_pale'
  | 'lot_rust_post'
  | 'lot_shade_net';

export interface LotTexDef {
  name: string;
  size: [number, number];
  color: boolean;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
}

type Ctx = CanvasRenderingContext2D;
type RGB = [number, number, number];

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const lattice = (i: number, j: number, o: number, seed: number) =>
  hash3(i, j, o, seed) / 4294967296;

/** Tileable value-noise fbm, w*h values in [0,1]. */
function tileNoise(
  w: number,
  h: number,
  period: number,
  octaves: number,
  seed: number,
  gain = 0.5,
): Float32Array {
  const out = new Float32Array(w * h);
  let amp = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const px = period << o;
    const py = Math.max(1, Math.round((period * h) / w)) << o;
    for (let y = 0; y < h; y++) {
      const v = (y / h) * py;
      const j0 = Math.floor(v);
      const fy = v - j0;
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < w; x++) {
        const u = (x / w) * px;
        const i0 = Math.floor(u);
        const fx = u - i0;
        const sx = fx * fx * (3 - 2 * fx);
        const a = lattice(i0 % px, j0 % py, o, seed);
        const b = lattice((i0 + 1) % px, j0 % py, o, seed);
        const c = lattice(i0 % px, (j0 + 1) % py, o, seed);
        const d = lattice((i0 + 1) % px, (j0 + 1) % py, o, seed);
        out[y * w + x] +=
          amp * (a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy);
      }
    }
    norm += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

/** Per-pixel colour from a coarse (`n`) and a fine (`n2`) noise field. */
function fillNoise(
  ctx: Ctx,
  w: number,
  h: number,
  colorAt: (n: number, n2: number, x: number, y: number) => RGB,
  period: number,
  seed: number,
): void {
  const n1 = tileNoise(w, h, period, 5, seed);
  const n2 = tileNoise(w, h, period * 4, 3, seed + 99);
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const [r, g, b] = colorAt(n1[i], n2[i], i % w, Math.floor(i / w));
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** Draw at every wrap offset that touches the tile, so the shape tiles seamlessly. */
function wrap(
  w: number,
  h: number,
  x: number,
  y: number,
  r: number,
  draw: (x: number, y: number) => void,
): void {
  for (const ox of [-w, 0, w])
    for (const oy of [-h, 0, h]) {
      const px = x + ox;
      const py = y + oy;
      if (px + r < 0 || px - r > w || py + r < 0 || py - r > h) continue;
      draw(px, py);
    }
}

/** Random 1-3 px grains over the whole tile (cheap surface grit). */
function grit(
  ctx: Ctx,
  w: number,
  h: number,
  seed: number,
  count: number,
  alpha: number,
): void {
  const rng = new Rng(seed);
  for (let i = 0; i < count; i++) {
    const dark = rng.chance(0.55);
    ctx.fillStyle = `rgba(${dark ? '0,0,0' : '255,255,255'},${rng.range(0.3, 1) * alpha})`;
    const s = rng.range(0.8, 2.4);
    ctx.fillRect(rng.next() * w, rng.next() * h, s, s);
  }
}

/** Vertical rain / run-off streaks that fade out downwards. */
function streaks(
  ctx: Ctx,
  w: number,
  h: number,
  seed: number,
  count: number,
  alpha: number,
  color = '40,36,30',
): void {
  const rng = new Rng(seed);
  for (let i = 0; i < count; i++) {
    const x = rng.next() * w;
    const y = rng.next() * h;
    const len = rng.range(h * 0.12, h * 0.6);
    const sw = rng.range(1.5, 6);
    wrap(w, h, x, y, len, (px, py) => {
      const g = ctx.createLinearGradient(0, py, 0, py + len);
      g.addColorStop(0, `rgba(${color},${alpha * rng.range(0.4, 1)})`);
      g.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(px - sw / 2, py, sw, len);
    });
  }
}

/** A hairline crack: a short random walk. */
function crack(
  ctx: Ctx,
  w: number,
  h: number,
  rng: Rng,
  steps: number,
  step: number,
  color: string,
  width: number,
  heading?: number,
): void {
  let x = rng.next() * w;
  let y = rng.next() * h;
  let a = heading ?? rng.next() * Math.PI * 2;
  const pts: [number, number][] = [[x, y]];
  for (let k = 0; k < steps; k++) {
    a += rng.range(-0.6, 0.6);
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    pts.push([x, y]);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  wrap(w, h, pts[0][0], pts[0][1], steps * step, (px, py) => {
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (const [qx, qy] of pts)
      ctx.lineTo(px + qx - pts[0][0], py + qy - pts[0][1]);
    ctx.stroke();
  });
}

/** Multiplies every pixel by 1 +- `amount` of a fine noise field (stone grain over drawn shapes). */
function grain(
  ctx: Ctx,
  w: number,
  h: number,
  seed: number,
  amount: number,
): void {
  const n = tileNoise(w, h, 32, 3, seed);
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < w * h; i++) {
    const k = 1 + (n[i] - 0.5) * 2 * amount;
    img.data[i * 4] = Math.min(255, img.data[i * 4] * k);
    img.data[i * 4 + 1] = Math.min(255, img.data[i * 4 + 1] * k);
    img.data[i * 4 + 2] = Math.min(255, img.data[i * 4 + 2] * k);
  }
  ctx.putImageData(img, 0, 0);
}

export const LOT_DEFS: Record<LotTextureId, LotTexDef> = {
  lot_render: {
    // 4 m x 4 m. Painted render: light mottled grey-white with trowel texture, rain run-off and a
    // few hairline cracks. Tint per building with the vertex colour.
    name: 'Lot: painted render (4 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      fillNoise(
        ctx,
        w,
        h,
        (n, n2) => mix([212, 210, 204], [240, 238, 232], n * 0.55 + n2 * 0.45),
        6,
        701,
      );
      streaks(ctx, w, h, 702, 70, 0.07);
      const rng = new Rng(703);
      for (let i = 0; i < 5; i++)
        crack(ctx, w, h, rng, 14, 7, 'rgba(60,56,50,0.35)', 0.8);
      grit(ctx, w, h, 704, 5000, 0.07);
    },
  },
  lot_panel: {
    // 4 m x 4 m. Insulated sandwich panels, 1 m wide, vertical micro-ribs and a shadow joint; each
    // panel a touch different in tone; a little dirt run-off.
    name: 'Lot: sandwich panel cladding (4 m, 1 m panels)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      const panel = w / 4;
      fillNoise(
        ctx,
        w,
        h,
        (n, n2, x) => {
          const k =
            0.965 +
            (0.05 * hash3(Math.floor(x / panel), 0, 7, 711)) / 4294967296;
          return mix([214, 215, 212], [236, 237, 234], n * 0.4 + n2 * 0.6).map(
            (c) => c * k,
          ) as RGB;
        },
        4,
        712,
      );
      // Micro-ribs (every 6 cm) as faint light / dark pairs.
      for (let x = 0; x < w; x += 7.7) {
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fillRect(x, 0, 1.2, h);
        ctx.fillStyle = 'rgba(0,0,0,0.055)';
        ctx.fillRect(x + 1.8, 0, 1.4, h);
      }
      // Joints between panels: a dark groove with a lit edge.
      for (let i = 0; i < 4; i++) {
        const x = i * panel;
        ctx.fillStyle = 'rgba(30,32,34,0.55)';
        ctx.fillRect(x - 1.5, 0, 3, h);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(x + 1.5, 0, 1.4, h);
      }
      streaks(ctx, w, h, 713, 40, 0.06);
      grit(ctx, w, h, 714, 2500, 0.05);
    },
  },
  lot_sheet: {
    // 2 m x 2 m. Trapezoid-profile steel sheeting: 25 cm pitch, lit left flank, shaded right flank,
    // screw heads on the crests every 50 cm, light weathering. Tint with the vertex colour.
    name: 'Lot: trapezoid steel sheeting (2 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      const pitch = w / 8;
      const img = ctx.createImageData(w, h);
      const n = tileNoise(w, h, 8, 4, 721);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const p = (x % pitch) / pitch;
          // valley 0-.36, rising flank .36-.46, crest .46-.74, falling flank .74-.84, valley .84-1
          let k: number;
          if (p < 0.36) k = 0.86;
          else if (p < 0.46) k = 0.86 + ((p - 0.36) / 0.1) * 0.22;
          else if (p < 0.74) k = 1.0;
          else if (p < 0.84) k = 1.0 - ((p - 0.74) / 0.1) * 0.3;
          else k = 0.78 + ((p - 0.84) / 0.16) * 0.08;
          const v = (200 + n[y * w + x] * 36) * k;
          const i = (y * w + x) * 4;
          img.data[i] = v;
          img.data[i + 1] = v * 1.01;
          img.data[i + 2] = v * 1.03;
          img.data[i + 3] = 255;
        }
      ctx.putImageData(img, 0, 0);
      // Screws on the crests.
      for (let c = 0; c < 8; c++)
        for (let r = 0; r < 4; r++) {
          const x = c * pitch + pitch * 0.6;
          const y = (r + 0.5) * (h / 4);
          ctx.fillStyle = 'rgba(40,42,44,0.55)';
          ctx.beginPath();
          ctx.arc(x, y, 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.25)';
          ctx.fillRect(x - 1, y - 1.6, 1.2, 1);
        }
      streaks(ctx, w, h, 722, 24, 0.08, '70,50,34');
      grit(ctx, w, h, 723, 1800, 0.05);
    },
  },
  lot_roller_door: {
    // 1 m wide x 0.9 m tall = 12 slats of 7.5 cm. Embossed ribbed steel slats with a groove between
    // each, a faint dent here and there. Tint (white, grey, blue, green) with the vertex colour.
    name: 'Lot: roller door slats (1 m x 0.9 m)',
    size: [256, 256],
    color: true,
    draw(ctx, w, h) {
      const slat = h / 12;
      const rng = new Rng(731);
      ctx.fillStyle = '#d6d8d8';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 12; i++) {
        const y = i * slat;
        const g = ctx.createLinearGradient(0, y, 0, y + slat);
        g.addColorStop(0, '#f0f1f1');
        g.addColorStop(0.18, '#e2e4e4');
        g.addColorStop(0.62, '#cfd2d3');
        g.addColorStop(1, '#a9adae');
        ctx.fillStyle = g;
        ctx.fillRect(0, y, w, slat - 1.5);
        // Embossed rib in the middle of the slat.
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(0, y + slat * 0.42, w, 1.2);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(0, y + slat * 0.42 + 1.4, w, 1.2);
        // Groove between slats.
        ctx.fillStyle = 'rgba(20,22,24,0.75)';
        ctx.fillRect(0, y + slat - 1.5, w, 1.5);
      }
      // Soft dents and smudges.
      for (let i = 0; i < 16; i++) {
        const x = rng.next() * w;
        const y = rng.next() * h;
        const r = rng.range(8, 26);
        wrap(w, h, x, y, r, (px, py) => {
          const g = ctx.createRadialGradient(px, py, 0, px, py, r);
          g.addColorStop(0, `rgba(0,0,0,${rng.range(0.04, 0.1)})`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(px - r, py - r, r * 2, r * 2);
        });
      }
      grit(ctx, w, h, 732, 500, 0.06);
    },
  },
  lot_glass: {
    // One pane (UV 0..1 per pane): dark blue-green glass, sky gradient from the top, a soft diagonal
    // reflection band, faint reflected skyline at the bottom. Reads as glazing at any size.
    name: 'Lot: glazing (one pane)',
    size: [128, 256],
    color: true,
    draw(ctx, w, h) {
      const g = ctx.createLinearGradient(0, 0, w * 0.5, h);
      g.addColorStop(0, '#8fb0c4');
      g.addColorStop(0.28, '#51707f');
      g.addColorStop(0.7, '#27363f');
      g.addColorStop(1, '#1b252c');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Reflected skyline.
      const rng = new Rng(741);
      ctx.fillStyle = 'rgba(20,28,34,0.45)';
      for (let x = 0; x < w; x += 12) {
        const bh = rng.range(0.05, 0.22) * h;
        ctx.fillRect(x, h - bh, 12, bh);
      }
      // Diagonal glare bands.
      for (const [x0, bw, a] of [
        [0.15, 0.16, 0.16],
        [0.55, 0.07, 0.1],
      ] as const) {
        ctx.save();
        ctx.translate(w * x0, 0);
        ctx.transform(1, 0, -0.45, 1, 0, 0);
        const b = ctx.createLinearGradient(0, 0, w * bw, 0);
        b.addColorStop(0, 'rgba(255,255,255,0)');
        b.addColorStop(0.5, `rgba(255,255,255,${a})`);
        b.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = b;
        ctx.fillRect(0, 0, w * bw, h);
        ctx.restore();
      }
    },
  },
  lot_asphalt: {
    // 5 m x 5 m. Worn yard asphalt: dark aggregate, tar-filled cracks, repair patches, oil stains,
    // polished tyre tracks, a dusty film. Not tinted.
    name: 'Lot: yard asphalt (5 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      fillNoise(
        ctx,
        w,
        h,
        (n, n2) => mix([66, 66, 68], [104, 103, 100], n * 0.5 + n2 * 0.5),
        5,
        751,
      );
      const rng = new Rng(752);
      // Repair patches: slightly darker blocks with a tar edge.
      for (let i = 0; i < 5; i++) {
        const x = rng.next() * w;
        const y = rng.next() * h;
        const pw = rng.range(30, 90);
        const ph = rng.range(20, 60);
        wrap(w, h, x, y, 100, (px, py) => {
          ctx.fillStyle = 'rgba(30,30,32,0.28)';
          ctx.fillRect(px, py, pw, ph);
          ctx.strokeStyle = 'rgba(14,14,16,0.6)';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(px, py, pw, ph);
        });
      }
      // Oil stains.
      for (let i = 0; i < 9; i++) {
        const x = rng.next() * w;
        const y = rng.next() * h;
        const r = rng.range(8, 24);
        wrap(w, h, x, y, r, (px, py) => {
          const g = ctx.createRadialGradient(px, py, 0, px, py, r);
          g.addColorStop(0, 'rgba(12,10,8,0.55)');
          g.addColorStop(0.6, 'rgba(20,18,14,0.22)');
          g.addColorStop(1, 'rgba(20,18,14,0)');
          ctx.fillStyle = g;
          ctx.fillRect(px - r, py - r, r * 2, r * 2);
        });
      }
      for (let i = 0; i < 16; i++)
        crack(
          ctx,
          w,
          h,
          rng,
          rng.int(8, 22),
          8,
          'rgba(14,14,16,0.7)',
          rng.range(0.8, 1.8),
        );
      // Aggregate speckle.
      for (let i = 0; i < 9000; i++) {
        const v = rng.range(40, 170);
        ctx.fillStyle = `rgba(${v},${v},${v * 0.98},${rng.range(0.25, 0.7)})`;
        const s = rng.range(0.6, 1.6);
        ctx.fillRect(rng.next() * w, rng.next() * h, s, s);
      }
    },
  },
  lot_pavers: {
    // 3.2 m x 3.2 m = 16 x 32 concrete blocks of 20 x 10 cm in stretcher bond. Per-block tone, lit
    // top-left edge, dark joints, dirt in the joints and a few moss-green blocks.
    name: 'Lot: concrete block paving (3.2 m)',
    size: [320, 320],
    color: true,
    draw(ctx, w, h) {
      const bw = 20;
      const bh = 10;
      const rng = new Rng(761);
      ctx.fillStyle = '#6f6c66';
      ctx.fillRect(0, 0, w, h);
      for (let row = 0; row < h / bh; row++) {
        const off = row % 2 ? bw / 2 : 0;
        for (let col = -1; col < w / bw + 1; col++) {
          const x = col * bw + off;
          const y = row * bh;
          const k = rng.range(0.9, 1.1);
          const moss = rng.chance(0.04);
          const base: RGB = moss ? [128, 134, 112] : [158, 155, 148];
          ctx.fillStyle = `rgb(${base[0] * k},${base[1] * k},${base[2] * k})`;
          for (const ox of [-w, 0, w])
            ctx.fillRect(x + ox + 0.8, y + 0.8, bw - 1.6, bh - 1.6);
          ctx.fillStyle = 'rgba(255,255,255,0.18)';
          for (const ox of [-w, 0, w]) {
            ctx.fillRect(x + ox + 0.8, y + 0.8, bw - 1.6, 0.8);
            ctx.fillRect(x + ox + 0.8, y + 0.8, 0.8, bh - 1.6);
          }
          ctx.fillStyle = 'rgba(0,0,0,0.16)';
          for (const ox of [-w, 0, w]) {
            ctx.fillRect(x + ox + 0.8, y + bh - 1.6, bw - 1.6, 0.8);
            ctx.fillRect(x + ox + bw - 1.6, y + 0.8, 0.8, bh - 1.6);
          }
        }
      }
      grit(ctx, w, h, 762, 1500, 0.1);
    },
  },
  lot_concrete: {
    // 4 m x 4 m: one concrete slab, joint along its left and top edge, hairline cracks, tyre and
    // damp stains. Light, so it can be tinted for kerbs and aprons.
    name: 'Lot: concrete slab (4 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      fillNoise(
        ctx,
        w,
        h,
        (n, n2) => mix([176, 174, 168], [208, 206, 199], n * 0.55 + n2 * 0.45),
        4,
        771,
      );
      const rng = new Rng(772);
      for (let i = 0; i < 6; i++) {
        const x = rng.next() * w;
        const y = rng.next() * h;
        const r = rng.range(30, 90);
        wrap(w, h, x, y, r, (px, py) => {
          const g = ctx.createRadialGradient(px, py, 0, px, py, r);
          g.addColorStop(0, 'rgba(60,56,50,0.12)');
          g.addColorStop(1, 'rgba(60,56,50,0)');
          ctx.fillStyle = g;
          ctx.fillRect(px - r, py - r, r * 2, r * 2);
        });
      }
      for (let i = 0; i < 5; i++)
        crack(ctx, w, h, rng, 16, 9, 'rgba(50,48,44,0.5)', 0.9);
      ctx.fillStyle = 'rgba(40,40,40,0.5)';
      ctx.fillRect(0, 0, w, 2.5);
      ctx.fillRect(0, 0, 2.5, h);
      grit(ctx, w, h, 773, 3500, 0.07);
    },
  },
  lot_fence: {
    // 0.5 m x 0.5 m, alpha: diamond wire mesh (6 cm), thin galvanised wire.
    name: 'Lot: wire mesh fence (0.5 m, alpha)',
    size: [128, 128],
    color: true,
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(170,176,182,1)';
      ctx.lineWidth = 2.6;
      const p = 16;
      ctx.beginPath();
      for (let k = -h; k <= w + h; k += p) {
        ctx.moveTo(k, 0);
        ctx.lineTo(k + h, h);
        ctx.moveTo(k, h);
        ctx.lineTo(k + h, 0);
      }
      ctx.stroke();
      // Knuckles at the crossings.
      ctx.fillStyle = 'rgba(190,196,202,0.9)';
      for (let y = 0; y <= h; y += p)
        for (let x = 0; x <= w; x += p) ctx.fillRect(x - 1, y - 1, 2, 2);
    },
  },
  lot_roofing: {
    // 4 m x 4 m. Flat-roof membrane: 1 m strips with a welded seam, grey with weathering and darker
    // damp patches. Tint per roof with the vertex colour.
    name: 'Lot: flat roof membrane (4 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      fillNoise(
        ctx,
        w,
        h,
        (n, n2) => mix([150, 150, 146], [196, 195, 190], n * 0.5 + n2 * 0.5),
        4,
        781,
      );
      for (let i = 0; i < 4; i++) {
        const x = (i * w) / 4;
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillRect(x, 0, 2, h);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(x + 2, 0, 2.2, h);
      }
      const rng = new Rng(782);
      for (let i = 0; i < 7; i++) {
        const x = rng.next() * w;
        const y = rng.next() * h;
        const rx = rng.range(20, 60);
        const ry = rng.range(14, 40);
        wrap(w, h, x, y, rx, (px, py) => {
          ctx.fillStyle = `rgba(40,40,38,${rng.range(0.08, 0.2)})`;
          ctx.beginPath();
          ctx.ellipse(px, py, rx, ry, rng.next() * 3, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      grit(ctx, w, h, 783, 3000, 0.08);
    },
  },
  lot_shingles: {
    // 2 m x 2 m. Bitumen shingles: courses 0.145 m high (v up the slope), tabs 0.33 m wide, every other course half a
    // tab over; each tab its own shade, a shadow under each course's lower edge and in the slots. Tint with the vertex colour.
    name: 'Lot: bitumen roof shingles (2 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      const rng = new Rng(785);
      const rows = 14;
      const tabs = 6;
      const rh = h / rows;
      const tw = w / tabs;
      for (let r = 0; r < rows; r++) {
        const y = r * rh;
        for (let c = 0; c <= tabs; c++) {
          const x = (c - (r % 2) / 2) * tw;
          // (the tab over the right edge is the one cut by the left: the courses run on)
          const k = 176 + 44 * lattice(c % tabs, r, 0, 786);
          ctx.fillStyle = `rgb(${k},${k},${k * 0.97})`;
          ctx.fillRect(x, y, tw + 1, rh + 1);
          ctx.fillStyle = 'rgba(20,20,18,0.45)';
          ctx.fillRect(x, y + rh * 0.12, 2, rh * 0.88);
        }
        ctx.fillStyle = 'rgba(15,15,13,0.5)';
        ctx.fillRect(0, y, w, 3);
        ctx.fillStyle = 'rgba(15,15,13,0.2)';
        ctx.fillRect(0, y + 3, w, 3);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(0, y + rh - 2.5, w, 2.5);
      }
      for (let i = 0; i < 6; i++) {
        const [x, y] = [rng.next() * w, rng.next() * h];
        const rad = rng.range(40, 90);
        wrap(w, h, x, y, rad, (px, py) => {
          const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
          g.addColorStop(0, 'rgba(40,42,30,0.16)');
          g.addColorStop(1, 'rgba(40,42,30,0)');
          ctx.fillStyle = g;
          ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        });
      }
      grit(ctx, w, h, 787, 9000, 0.12);
    },
  },
  lot_solar: {
    // One panel, 1.65 m x 1.0 m (UV 0..1): 6 x 10 monocrystalline cells with silver busbars in a
    // white frame.
    name: 'Lot: solar panel (1.65 m x 1 m)',
    size: [330, 200],
    color: true,
    draw(ctx, w, h) {
      ctx.fillStyle = '#e4e6e8';
      ctx.fillRect(0, 0, w, h);
      const m = 7;
      const cw = (w - m * 2) / 10;
      const ch = (h - m * 2) / 6;
      for (let r = 0; r < 6; r++)
        for (let c = 0; c < 10; c++) {
          const x = m + c * cw;
          const y = m + r * ch;
          const g = ctx.createLinearGradient(x, y, x + cw, y + ch);
          g.addColorStop(0, '#2a3a63');
          g.addColorStop(0.5, '#1c284a');
          g.addColorStop(1, '#25345a');
          ctx.fillStyle = g;
          ctx.fillRect(x + 0.8, y + 0.8, cw - 1.6, ch - 1.6);
          ctx.fillStyle = 'rgba(190,200,215,0.55)';
          for (const f of [0.33, 0.66])
            ctx.fillRect(x + cw * f, y + 0.8, 0.7, ch - 1.6);
        }
      const sheen = ctx.createLinearGradient(0, 0, w, h);
      sheen.addColorStop(0, 'rgba(255,255,255,0.18)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
      sheen.addColorStop(1, 'rgba(255,255,255,0.08)');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, w, h);
    },
  },
  lot_barrier: {
    // 1 m x 1 m: red and white diagonal stripes of 25 cm, for striped concrete barriers.
    name: 'Lot: red-white striped barrier (1 m)',
    size: [256, 256],
    color: true,
    draw(ctx, w, h) {
      ctx.fillStyle = '#efede8';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#c4322c';
      const s = w / 4;
      for (let k = -h; k < w + h; k += s * 2) {
        ctx.beginPath();
        ctx.moveTo(k, h);
        ctx.lineTo(k + s, h);
        ctx.lineTo(k + s + h, 0);
        ctx.lineTo(k + h, 0);
        ctx.fill();
      }
      grit(ctx, w, h, 791, 800, 0.1);
    },
  },
  lot_sign_mileks: {
    // 8 : 1 fascia sign of the Mileks building: teal lettering on white.
    name: 'Lot: Mileks-AS fascia sign',
    size: [1024, 128],
    color: true,
    draw(ctx, w, h) {
      ctx.fillStyle = '#f4f5f3';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1f7f86';
      ctx.font = '700 88px system-ui, "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('MILEKS-AS', w / 2, h / 2 + 4);
      ctx.fillStyle = '#1f7f86';
      ctx.fillRect(0, h - 6, w, 6);
    },
  },
  lot_sign_station: {
    // 6 : 1 station name board (Ilinden): white Cyrillic name over the Latin one on railway blue, white border.
    // A place name only - no operator logo.
    name: 'Lot: Ilinden station name board',
    size: [1024, 192],
    color: true,
    draw(ctx, w, h) {
      ctx.fillStyle = '#f2f2ee';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1d4f91';
      ctx.fillRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 92px "Arial Narrow", Arial, Helvetica, sans-serif';
      ctx.fillText('ИЛИНДЕН', w / 2, h * 0.38);
      ctx.font = '600 50px "Arial Narrow", Arial, Helvetica, sans-serif';
      ctx.fillText('ILINDEN', w / 2, h * 0.78);
    },
  },
  lot_sign_village: {
    // Two 6 : 1 boards of a village (Ginovci), the market's over the post office's: the plain words, no real names.
    name: 'Lot: village market and post office boards',
    size: [768, 256],
    color: true,
    draw(ctx, w, h) {
      const boards = [
        ['#2b2d31', '#8d9094', '#f3f3ef', 'МАРКЕТ'],
        ['#e8b923', '#1d2f5c', '#1d2f5c', 'ПОШТА'],
      ];
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 84px "Arial Narrow", Arial, Helvetica, sans-serif';
      ctx.lineWidth = 5;
      boards.forEach(([ground, rim, ink, word], i) => {
        const y = (i * h) / 2;
        ctx.fillStyle = ground;
        ctx.fillRect(0, y, w, h / 2);
        ctx.strokeStyle = rim;
        ctx.strokeRect(5, y + 5, w - 10, h / 2 - 10);
        ctx.fillStyle = ink;
        ctx.fillText(word, w / 2, y + h * 0.27);
      });
    },
  },
  lot_ashlar: {
    // 2 m x 2 m. Rough-cut limestone blocks of the hilltop church: courses 0.2-0.32 m, blocks
    // 0.25-0.65 m, cream / peach / tan / grey stones in pale mortar, each block a little pillowed.
    name: 'Lot: cut limestone blocks (church walls, 2 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      const px = w / 2; // pixels per metre
      ctx.fillStyle = 'rgb(196,190,178)';
      ctx.fillRect(0, 0, w, h);
      const palette: RGB[] = [
        [236, 214, 184],
        [230, 202, 166],
        [224, 190, 150],
        [216, 202, 182],
        [232, 210, 178],
        [220, 180, 140],
        [240, 224, 200],
      ];
      const rng = new Rng(811);
      // Course heights scaled to fill the tile exactly (so it tiles vertically).
      const raw: number[] = [];
      let sum = 0;
      while (sum < 2) {
        const c = rng.range(0.2, 0.32);
        raw.push(c);
        sum += c;
      }
      const scale = h / (sum * px);
      let y = 0;
      for (const c of raw) {
        const ch = c * px * scale;
        const x0 = -rng.range(0, 0.5) * px;
        let x = x0;
        while (x < x0 + w - 1) {
          const bw = Math.min(rng.range(0.25, 0.65) * px, x0 + w - x);
          const base = palette[rng.int(0, palette.length - 1)];
          const tone = rng.range(0.9, 1.06);
          for (const ox of [0, -w, w]) {
            const bx = x + ox;
            if (bx + bw < 0 || bx > w) continue;
            ctx.fillStyle = `rgb(${base.map((v) => Math.min(255, v * tone)).join(',')})`;
            ctx.fillRect(bx + 2, y + 2, bw - 4, ch - 4);
            // Pillowed face: a darker rim and a lit top edge.
            ctx.strokeStyle = 'rgba(70,55,40,0.18)';
            ctx.lineWidth = 4;
            ctx.strokeRect(bx + 4, y + 4, bw - 8, ch - 8);
            ctx.fillStyle = 'rgba(255,250,240,0.22)';
            ctx.fillRect(bx + 3, y + 3, bw - 6, 2);
          }
          x += bw;
        }
        y += ch;
      }
      grain(ctx, w, h, 812, 0.14);
      streaks(ctx, w, h, 813, 25, 0.05);
      grit(ctx, w, h, 814, 6000, 0.08);
    },
  },
  lot_rubble: {
    // 2 m x 2 m. Random rubble masonry of the bell tower: irregular stones 0.15-0.3 m (grey, beige,
    // rust, slate) in a lot of pale mortar. A tileable Voronoi (nearest / second-nearest seed).
    name: 'Lot: rubble stone masonry (bell tower, 2 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      const rng = new Rng(821);
      const cols = 9;
      const rows = 12;
      const palette: RGB[] = [
        [168, 162, 150],
        [196, 184, 160],
        [150, 132, 112],
        [176, 140, 104],
        [128, 124, 120],
        [210, 200, 180],
        [158, 112, 86],
        [112, 108, 100],
      ];
      const seeds: { x: number; y: number; c: RGB }[] = [];
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const base = palette[rng.int(0, palette.length - 1)];
          const k = rng.range(0.88, 1.1);
          seeds.push({
            x: ((i + 0.5 + rng.range(-0.35, 0.35)) * w) / cols,
            y: ((j + 0.5 + rng.range(-0.3, 0.3)) * h) / rows,
            c: base.map((v) => v * k) as RGB,
          });
        }
      const n = tileNoise(w, h, 24, 3, 822);
      const img = ctx.createImageData(w, h);
      // Stones are wider than tall: squash horizontal distances.
      const ax = 0.78;
      // Seeds stay inside their grid cell (+- 0.35 / 0.3 of it): the 5 x 3 cells round a pixel's
      // own hold its nearest two.
      const cw = w / cols;
      const chh = h / rows;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let d1 = Infinity;
          let d2 = Infinity;
          let best = 0;
          const ci = Math.floor(x / cw);
          const cj = Math.floor(y / chh);
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -2; di <= 2; di++) {
              const s =
                ((cj + dj + rows) % rows) * cols + ((ci + di + cols) % cols);
              let dx = Math.abs(x - seeds[s].x);
              let dy = Math.abs(y - seeds[s].y);
              if (dx > w / 2) dx = w - dx;
              if (dy > h / 2) dy = h - dy;
              const d = Math.hypot(dx * ax, dy);
              if (d < d1) {
                d2 = d1;
                d1 = d;
                best = s;
              } else if (d < d2) d2 = d;
            }
          const i = (y * w + x) * 4;
          const gap = d2 - d1;
          const g = 0.85 + n[y * w + x] * 0.3;
          if (gap < 5) {
            // Mortar, recessed: darker right at the stone edge.
            const m = 186 * g * (0.82 + 0.18 * Math.min(1, gap / 5));
            img.data[i] = m;
            img.data[i + 1] = m * 0.98;
            img.data[i + 2] = m * 0.93;
          } else {
            // Stone: rounded face, darker towards the joint.
            const edge = 0.78 + 0.22 * Math.min(1, (gap - 5) / 9);
            const c = seeds[best].c;
            img.data[i] = Math.min(255, c[0] * g * edge);
            img.data[i + 1] = Math.min(255, c[1] * g * edge);
            img.data[i + 2] = Math.min(255, c[2] * g * edge);
          }
          img.data[i + 3] = 255;
        }
      ctx.putImageData(img, 0, 0);
      grit(ctx, w, h, 823, 5000, 0.1);
    },
  },
  lot_roof_tiles: {
    // 2 m x 2 m. Terracotta interlocking clay tiles: 6 courses (u along the eaves, v up the slope:
    // canvas down = down the roof), 8 tiles per course with a rounded roll each, the nose of the
    // course above shading the top of the one below. Tint per roof with the vertex colour.
    name: 'Lot: clay roof tiles (2 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      const courses = 6;
      const across = 8;
      const ch = h / courses;
      const tw = w / across;
      const n = tileNoise(w, h, 16, 3, 831);
      const img = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        const row = Math.floor(y / ch);
        const fy = (y - row * ch) / ch;
        // Shadow of the course above (top of the course), lit nose at its bottom edge.
        const shade =
          fy < 0.16
            ? 0.55 + (fy / 0.16) * 0.4
            : fy > 0.93
              ? 1.08
              : 0.95 + (fy - 0.16) * 0.12;
        for (let x = 0; x < w; x++) {
          // Courses are offset by half a tile, like laid tiles.
          const xs = (x + (row % 2) * tw * 0.5) % w;
          const col = Math.floor(xs / tw);
          const fx = (xs - col * tw) / tw;
          const roll =
            0.86 + 0.2 * Math.sin(fx * Math.PI) ** 0.6 - (fx > 0.94 ? 0.25 : 0);
          const jitter = 0.9 + (0.2 * hash3(col, row, 3, 832)) / 4294967296;
          const g = 0.88 + n[y * w + x] * 0.24;
          const k = shade * roll * jitter * g;
          const i = (y * w + x) * 4;
          img.data[i] = Math.min(255, 192 * k);
          img.data[i + 1] = Math.min(255, 86 * k);
          img.data[i + 2] = Math.min(255, 56 * k);
          img.data[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      // Lichen / dust specks.
      grit(ctx, w, h, 833, 2500, 0.1);
    },
  },
  lot_pantiles: {
    // 2 m x 2 m. Interlocking pantiles of a German village roof: 6 courses (canvas down = down the roof), 8 tiles across
    // in straight columns, each a flat trough and a round roll whose far side lies in shade, the nose of the course above
    // shading the top of the one below. A light neutral: the vertex colour is the clay.
    name: 'Lot: pantiles (2 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      const [courses, across] = [6, 8];
      const ch = h / courses;
      const tw = w / across;
      const n = tileNoise(w, h, 12, 3, 851);
      const img = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        const row = Math.floor(y / ch);
        for (let x = 0; x < w; x++) {
          const col = Math.floor(x / tw);
          const fx = (x - col * tw) / tw;
          // (the noses bow down over the rolls: a wavy course line)
          const roll = fx > 0.42 ? Math.sin(((fx - 0.42) / 0.58) * Math.PI) : 0;
          const fy = ((y - row * ch) / ch - roll * 0.09 + 1) % 1;
          const lit =
            fx > 0.42
              ? 1.1 - 0.42 * ((fx - 0.42) / 0.58) ** 1.6
              : 0.72 + 0.2 * Math.min(1, fx / 0.2);
          const nose =
            fy < 0.13 ? 0.5 + (fy / 0.13) * 0.45 : fy > 0.94 ? 1.1 : 1;
          const jitter = 0.94 + (0.12 * hash3(col, row, 3, 852)) / 4294967296;
          const k = lit * nose * jitter * (0.9 + n[y * w + x] * 0.2);
          const i = (y * w + x) * 4;
          const v = Math.min(255, 218 * k);
          img.data[i] = v;
          img.data[i + 1] = v * 0.985;
          img.data[i + 2] = v * 0.965;
          img.data[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      grit(ctx, w, h, 853, 2500, 0.1);
    },
  },
  lot_shade_net: {
    // 1 m x 1 m, alpha: a building site's knitted shade cloth (HDPE tape): rows of flat tapes 4 mm apart with pinholes
    // between their loops, a fine lace of thinner yarn, sun-faded blotches. Near white: the vertex colour dyes it.
    name: 'Lot: knitted shade net (1 m, alpha)',
    size: [256, 256],
    color: true,
    draw(ctx, w, h) {
      const fade = tileNoise(w, h, 3, 4, 941, 0.55);
      const fine = tileNoise(w, h, 32, 2, 947, 0.5);
      const img = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const row = y % 4;
          const course = Math.floor(y / 4) % 2;
          // (a tape's ridge catches the light, the dip between rows is darker)
          let v = row === 1 ? 236 : row === 0 ? 214 : row === 2 ? 222 : 190;
          // (the lace: diagonal yarns crossing every other course)
          if ((x + y + course * 3) % 8 === 0) v -= 22;
          v *= 0.82 + 0.3 * fade[i] + 0.08 * (fine[i] - 0.5);
          // (pinholes between the loops, staggered course to course)
          const hole = row === 3 && (x + course * 3) % 6 < 2;
          const a = hole ? 40 : row === 3 ? 200 : 250;
          img.data.set([v, v, v * 0.98, a], i * 4);
        }
      ctx.putImageData(img, 0, 0);
    },
  },
  lot_rust_post: {
    // Round around (u) x one 1 m bollard (v, bottom to top): bare rust with flakes of its old white paint, the faded
    // reflective squares of its top band and a black ring under the cap.
    name: 'Lot: rusty bollard (old white paint, reflectors)',
    size: [128, 512],
    color: true,
    draw(ctx, w, h) {
      const n = tileNoise(w, h, 4, 5, 911, 0.55);
      const p = tileNoise(w, h, 6, 4, 917, 0.6);
      const img = ctx.createImageData(w, h);
      const dark: RGB = [74, 38, 20];
      const orange: RGB = [150, 72, 32];
      const paint: RGB = [214, 208, 196];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          let c = mix(dark, orange, Math.min(1, Math.max(0, n[i] * 1.6 - 0.3)));
          // (old paint holds on more near the top, where the car bumpers never reached)
          const keep = p[i] + (1 - y / h) * 0.18;
          if (keep > 0.66)
            c = mix(paint, c, Math.min(1, (0.72 - keep) * 8 + 0.15));
          // (the reflector band: two faded squares round the post, rust eating in from their edges)
          const fy = y / h;
          const fx = (x / w) % 0.5;
          if (fy > 0.1 && fy < 0.2 && fx > 0.08 && fx < 0.42 && n[i] > 0.38)
            c = mix([196, 190, 160], c, 0.25);
          // (the black ring under the cap)
          if (fy < 0.05 && p[i] > 0.4) c = mix([34, 32, 30], c, 0.2);
          img.data.set([c[0], c[1], c[2], 255], i * 4);
        }
      ctx.putImageData(img, 0, 0);
      grit(ctx, w, h, 919, 600, 0.25);
    },
  },
  lot_brick: {
    // 2 m x 2 m. Terracotta facing brick in stretcher bond: 8 bricks (25 cm pitch) x 26 courses, pale
    // mortar joints, every brick its own tone with a few darker / fired ones, light dust. The colour is
    // baked (like the roof tiles): the vertex colour only nudges it.
    name: 'Lot: terracotta brick (hotel infill, 2 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      const courses = 26;
      const across = 8;
      const ch = h / courses;
      const bw = w / across;
      ctx.fillStyle = 'rgb(196,188,174)';
      ctx.fillRect(0, 0, w, h);
      const palette: RGB[] = [
        [208, 104, 68],
        [196, 94, 60],
        [216, 114, 76],
        [186, 86, 56],
        [210, 108, 72],
        [176, 80, 54],
      ];
      for (let row = 0; row < courses; row++) {
        const y = row * ch;
        const shift = (row % 2) * bw * 0.5;
        for (let col = -1; col < across; col++) {
          const x = col * bw + shift;
          const base =
            palette[hash3(col + across * 4, row, 5, 842) % palette.length];
          const tone =
            0.88 + (0.2 * hash3(col + across * 4, row, 9, 843)) / 4294967296;
          for (const ox of [0, -w, w]) {
            const bx = x + ox;
            if (bx + bw < 0 || bx > w) continue;
            ctx.fillStyle = `rgb(${base.map((v) => Math.min(255, v * tone)).join(',')})`;
            ctx.fillRect(bx + 2, y + 1.5, bw - 4, ch - 3);
            // Lit top edge and a shaded bottom edge give each brick a little relief.
            ctx.fillStyle = 'rgba(255,225,200,0.16)';
            ctx.fillRect(bx + 2, y + 1.5, bw - 4, 1.4);
            ctx.fillStyle = 'rgba(40,10,0,0.18)';
            ctx.fillRect(bx + 2, y + ch - 3.4, bw - 4, 1.9);
          }
        }
      }
      grain(ctx, w, h, 844, 0.16);
      streaks(ctx, w, h, 845, 22, 0.05);
      grit(ctx, w, h, 846, 5000, 0.08);
    },
  },
  lot_brick_pale: {
    // 2 m x 2 m. Modular face brick in running bond, as on New York apartment blocks: 10 bricks (20 cm pitch) x 30
    // courses (6.7 cm), each brick its own tone (a few darker fired ones), recessed mortar joints a little paler, light
    // grime. Near white: the vertex colour gives each building its brick (red-brown, liver, buff, tan).
    name: 'Lot: pale face brick (tinted per building, 2 m)',
    size: [512, 512],
    color: true,
    draw(ctx, w, h) {
      const courses = 30;
      const across = 10;
      const ch = h / courses;
      const bw = w / across;
      ctx.fillStyle = 'rgb(226,224,218)';
      ctx.fillRect(0, 0, w, h);
      for (let row = 0; row < courses; row++) {
        const y = row * ch;
        const shift = (row % 2) * bw * 0.5;
        for (let col = -1; col < across; col++) {
          const x = col * bw + shift;
          const r = hash3(col + across * 4, row, 3, 851) / 4294967296;
          const dark = hash3(col + across * 4, row, 7, 852) % 9 === 0;
          const tone = (dark ? 0.74 : 0.86) + 0.16 * r;
          const warm = 0.97 + 0.05 * (hash3(col, row, 11, 853) / 4294967296);
          const rgb = [218 * tone * warm, 208 * tone, (200 * tone) / warm];
          for (const ox of [0, -w, w]) {
            const bx = x + ox;
            if (bx + bw < 0 || bx > w) continue;
            ctx.fillStyle = `rgb(${rgb.map((v) => Math.min(255, v)).join(',')})`;
            ctx.fillRect(bx + 2, y + 1.6, bw - 3.5, ch - 3.2);
            // Lit top edge, shaded bottom edge: the joints read recessed.
            ctx.fillStyle = 'rgba(255,250,240,0.14)';
            ctx.fillRect(bx + 2, y + 1.6, bw - 3.5, 1.2);
            ctx.fillStyle = 'rgba(30,20,10,0.22)';
            ctx.fillRect(bx + 2, y + ch - 3.2, bw - 3.5, 1.6);
          }
        }
      }
      grain(ctx, w, h, 854, 0.14);
      streaks(ctx, w, h, 855, 26, 0.06);
      grit(ctx, w, h, 856, 5000, 0.08);
    },
  },
};
