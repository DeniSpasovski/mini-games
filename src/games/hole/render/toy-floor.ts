import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import { Rng } from '../../../shared/rng';

/**
 * Procedural floor textures of the toy store: greyscale tiles that multiply the vertex colour of a
 * floor patch, so every department keeps its mat colour and gains a surface (carpet, foam puzzle
 * mats, wood, water print, brick base plates...). Tileable, low contrast so small goods stay
 * readable; drawn on a 256 unit grid at 512 px. `metres` is
 * the world size one tile covers (the floor mesh derives its UVs from x / z).
 */
export type FloorKind =
  | 'terrazzo'
  | 'carpet'
  | 'foam'
  | 'wood'
  | 'waves'
  | 'concrete'
  | 'tile'
  | 'dots'
  | 'studs';

export const FLOOR_METRES: Record<FloorKind, number> = {
  terrazzo: 24,
  carpet: 10,
  foam: 14,
  wood: 14,
  waves: 16,
  concrete: 24,
  tile: 20,
  dots: 12,
  studs: 12,
};

/** Which texture a department mat gets (by zone name); everything else is terrazzo. */
export function floorKindOf(zoneName: string): FloorKind {
  const n = zoneName.toLowerCase();
  if (n.includes('plush')) return 'carpet';
  if (n.includes('doll')) return 'dots';
  if (n.includes('brick')) return 'studs';
  if (n.includes('splash')) return 'waves';
  if (n.includes('stock')) return 'concrete';
  if (n.includes('robot') || n.includes('checkout') || n.includes('atrium'))
    return 'tile';
  if (n.includes('game')) return 'wood';
  if (n.includes('vroom') || n.includes('figure')) return 'foam';
  return 'terrazzo';
}

const S = 256;
const cache = new Map<FloorKind, CanvasTexture>();

function grey(v: number): string {
  const c = Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${c},${c},${c})`;
}

/** Fill the tile with a base grey plus per-pixel noise of +-`amp`. */
function noiseFill(
  g: CanvasRenderingContext2D,
  rng: Rng,
  base: number,
  amp: number,
  step = 2,
): void {
  for (let y = 0; y < S; y += step)
    for (let x = 0; x < S; x += step) {
      g.fillStyle = grey(base + (rng.next() - 0.5) * 2 * amp);
      g.fillRect(x, y, step, step);
    }
}

/** Draw `fn` at every wrap of the tile, so shapes crossing an edge repeat seamlessly. */
function wrapped(fn: (ox: number, oy: number) => void): void {
  for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(ox, oy);
}

function disc(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string | CanvasGradient,
): void {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

function draw(kind: FloorKind, g: CanvasRenderingContext2D): void {
  const rng = new Rng(kind.length * 977 + kind.charCodeAt(0));
  g.lineCap = 'round';
  g.lineJoin = 'round';
  switch (kind) {
    case 'terrazzo': {
      noiseFill(g, rng, 242, 4, 4);
      for (let i = 0; i < 150; i++) {
        const x = rng.range(0, S);
        const y = rng.range(0, S);
        const r = rng.range(1.2, 3.6);
        const a = rng.range(0, Math.PI);
        const tone = grey(rng.chance(0.5) ? 214 + rng.range(0, 14) : 255);
        wrapped((ox, oy) => {
          g.fillStyle = tone;
          g.beginPath();
          g.ellipse(x + ox, y + oy, r, r * 0.65, a, 0, Math.PI * 2);
          g.fill();
        });
      }
      break;
    }
    case 'carpet': {
      // deep soft pile: short tufts in every direction
      noiseFill(g, rng, 234, 8, 2);
      for (let i = 0; i < 1500; i++) {
        const x = rng.range(0, S);
        const y = rng.range(0, S);
        const a = rng.range(0, Math.PI * 2);
        const tone = grey(rng.chance(0.5) ? 214 : 255);
        g.strokeStyle = tone;
        g.lineWidth = 1.6;
        wrapped((ox, oy) => {
          g.beginPath();
          g.moveTo(x + ox, y + oy);
          g.lineTo(x + ox + Math.cos(a) * 4, y + oy + Math.sin(a) * 4);
          g.stroke();
        });
      }
      break;
    }
    case 'foam': {
      // 4 x 4 puzzle mats: jigsaw tabs along the seams, alternating shade
      const t = S / 4;
      const edge = (
        x: number,
        y: number,
        dx: number,
        dy: number,
        out: number,
      ) => {
        // one tabbed edge of length t from (x, y) along (dx, dy)
        const px = -dy * out;
        const py = dx * out;
        const at = (a: number, b: number): [number, number] => [
          x + dx * a * t + px * b * t,
          y + dy * a * t + py * b * t,
        ];
        g.lineTo(...at(0.36, 0));
        g.bezierCurveTo(...at(0.3, 0.2), ...at(0.7, 0.2), ...at(0.64, 0));
        g.lineTo(...at(1, 0));
      };
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++)
          wrapped((ox, oy) => {
            const x = i * t + ox;
            const y = j * t + oy;
            const k = (i + j) % 2 ? 1 : -1;
            g.beginPath();
            g.moveTo(x, y);
            edge(x, y, 1, 0, k);
            edge(x + t, y, 0, 1, -k);
            edge(x + t, y + t, -1, 0, k);
            edge(x, y + t, 0, -1, -k);
            g.closePath();
            g.fillStyle = grey((i + j) % 2 ? 236 : 250);
            g.fill();
            g.strokeStyle = grey(212);
            g.lineWidth = 2.5;
            g.stroke();
          });
      for (let i = 0; i < 260; i++)
        disc(g, rng.range(0, S), rng.range(0, S), 1, 'rgba(0,0,0,0.05)');
      break;
    }
    case 'wood': {
      // staggered planks with soft grain
      const ph = S / 8;
      for (let row = 0; row < 8; row++) {
        const off = rng.range(0, S);
        for (let k = 0; k < 2; k++) {
          const x = off + (k * S) / 2;
          const tone = 232 + rng.range(0, 20);
          for (const ox of [-S, 0, S]) {
            g.fillStyle = grey(tone);
            g.fillRect(x + ox, row * ph, S / 2, ph);
            g.fillStyle = grey(206);
            g.fillRect(x + ox, row * ph, 2, ph);
          }
        }
        for (let n = 0; n < 5; n++) {
          const x = rng.range(0, S);
          const y = row * ph + rng.range(6, ph - 6);
          const len = rng.range(30, 90);
          g.strokeStyle = 'rgba(0,0,0,0.07)';
          g.lineWidth = 1.5;
          for (const ox of [-S, 0, S]) {
            g.beginPath();
            g.moveTo(x + ox, y);
            g.quadraticCurveTo(x + ox + len / 2, y + 3, x + ox + len, y);
            g.stroke();
          }
        }
        g.fillStyle = grey(208);
        g.fillRect(0, row * ph, S, 2);
        g.fillStyle = grey(255);
        g.fillRect(0, row * ph + 2, S, 1.5);
      }
      break;
    }
    case 'waves': {
      // water print: soft ripple lines and light patches
      g.fillStyle = grey(240);
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 26; i++) {
        const x = rng.range(0, S);
        const y = rng.range(0, S);
        const r = rng.range(14, 34);
        wrapped((ox, oy) => {
          const gr = g.createRadialGradient(
            x + ox,
            y + oy,
            0,
            x + ox,
            y + oy,
            r,
          );
          gr.addColorStop(0, 'rgba(255,255,255,0.8)');
          gr.addColorStop(1, 'rgba(255,255,255,0)');
          disc(g, x + ox, y + oy, r, gr);
        });
      }
      for (let row = 0; row < 6; row++) {
        for (const [dy, tone, lw] of [
          [0, 218, 5],
          [6, 255, 3],
        ]) {
          g.strokeStyle = grey(tone);
          g.lineWidth = lw;
          g.beginPath();
          for (let x = -4; x <= S + 4; x += 4) {
            const y =
              (row * S) / 6 +
              20 +
              dy +
              Math.sin((x / S) * Math.PI * 4 + row * 2.1) * 8;
            if (x === -4) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
          g.stroke();
        }
      }
      break;
    }
    case 'concrete': {
      noiseFill(g, rng, 238, 6, 4);
      g.strokeStyle = grey(216);
      g.lineWidth = 3;
      g.strokeRect(1, 1, S - 2, S - 2);
      for (let i = 0; i < 4; i++) {
        let x = rng.range(20, S - 20);
        let y = rng.range(20, S - 90);
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x, y);
        for (let k = 0; k < 6; k++) {
          x += rng.range(-12, 12);
          y += rng.range(4, 12);
          g.lineTo(x, y);
        }
        g.stroke();
      }
      break;
    }
    case 'tile': {
      // 4 x 4 glossy vinyl tiles: grout, a bevel and a diagonal sheen
      g.fillStyle = grey(214);
      g.fillRect(0, 0, S, S);
      const t = S / 4;
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          const x = i * t + 2;
          const y = j * t + 2;
          const w = t - 4;
          const gr = g.createLinearGradient(x, y, x + w, y + w);
          const k = (i + j) % 2 ? 240 : 249;
          gr.addColorStop(0, grey(k + 6));
          gr.addColorStop(0.45, grey(k));
          gr.addColorStop(0.55, grey(k + 5));
          gr.addColorStop(1, grey(k - 6));
          g.fillStyle = gr;
          g.beginPath();
          g.roundRect(x, y, w, w, 5);
          g.fill();
        }
      break;
    }
    case 'dots': {
      // a polka rug: woven ground, big dots with a stitched ring
      noiseFill(g, rng, 232, 7, 2);
      for (let row = 0; row < 4; row++)
        for (let col = 0; col < 4; col++) {
          const x = col * 64 + (row % 2 ? 64 : 32);
          const y = row * 64 + 32;
          wrapped((ox, oy) => {
            disc(g, x + ox, y + oy, 14, grey(253));
            g.strokeStyle = grey(216);
            g.lineWidth = 2;
            g.setLineDash([4, 5]);
            g.beginPath();
            g.arc(x + ox, y + oy, 18, 0, Math.PI * 2);
            g.stroke();
            g.setLineDash([]);
          });
        }
      break;
    }
    case 'studs': {
      // a brick base plate: 8 x 8 round studs, each with a cast shadow, a side and a lit top
      g.fillStyle = grey(234);
      g.fillRect(0, 0, S, S);
      const t = S / 8;
      const r = t * 0.31;
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 8; j++) {
          const cx = i * t + t / 2;
          const cy = j * t + t / 2;
          disc(g, cx + 3.5, cy + 4.5, r, grey(198));
          disc(g, cx + 1, cy + 2, r, grey(214));
          const gr = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
          gr.addColorStop(0, grey(255));
          gr.addColorStop(1, grey(236));
          disc(g, cx, cy, r, gr);
          g.strokeStyle = grey(255);
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(cx, cy, r - 1.5, Math.PI * 0.95, Math.PI * 1.75);
          g.stroke();
        }
      // plate seams
      g.fillStyle = grey(210);
      g.fillRect(0, 0, S, 1.5);
      g.fillRect(0, 0, 1.5, S);
      break;
    }
  }
}

/** Shared texture per kind (created once, repeats in both directions). */
export function floorTexture(kind: FloorKind): CanvasTexture {
  const hit = cache.get(kind);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = S * 2;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  draw(kind, g);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  cache.set(kind, tex);
  return tex;
}
