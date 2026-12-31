import { Vector3 } from 'three';
import { SURFACES } from '../../physics/surfaces';
import type { GroundSample } from '../../physics/types';
import type { World } from '../../world/world';
import type { Issue } from './checks';
import type { Group, Thing } from './things';

/**
 * A top-down drawing of a stretch of a stage from the data alone (no 3D picture): the ground's surfaces, every thing as
 * its footprint, distances along the stage and the checks' findings, numbered. Turned so the stretch runs left to right;
 * with a photo underneath (`photo`), north up.
 */

const FILL: Record<Group, string> = {
  tree: '#2f6b2f',
  bush: '#6fa84f',
  crop: '#c9b23a',
  rock: '#8d8d85',
  person: '#e0569b',
  vehicle: '#2b62d9',
  fence: '#1a1a1a',
  barrier: '#f08a1f',
  building: '#b8543c',
  sign: '#7a3fc4',
  prop: '#12a5a0',
  solid: '#8a6d5c',
};

/** Ground colour by surface; the grass mix comes from the splat. */
const GROUND: Record<string, [number, number, number]> = {
  tarmac: [120, 122, 128],
  asphalt_city: [105, 107, 112],
  concrete: [185, 183, 176],
  paint: [220, 220, 220],
  gravel: [196, 172, 132],
  gravel_loose: [205, 188, 156],
  tarmac_gravel: [150, 142, 128],
  dirt: [168, 130, 92],
  mud: [140, 108, 78],
  plough: [150, 112, 76],
  rock: [160, 158, 150],
  snow: [240, 244, 248],
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export interface PlanOptions {
  from: number;
  to: number;
  /** m shown to each side of the road. */
  margin: number;
  /** A north-up picture under the drawing: its data URL and the world box it covers. */
  photo?: { url: string; box: [number, number, number, number] };
  /** A PNG data URL of an RGB image, made by the caller (node's zlib). */
  png: (w: number, h: number, rgb: Uint8Array) => string;
}

export function planSvg(
  world: World,
  things: readonly Thing[],
  issues: readonly Issue[],
  o: PlanOptions,
): { svg: string; width: number; height: number } {
  const road = world.stageRoad;
  const a = road.at(o.from);
  const b = road.at(o.to);
  // The chord from start to end points right.
  const turn = o.photo ? 0 : Math.atan2(b.z - a.z, b.x - a.x);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const spin = (x: number, z: number): [number, number] => [
    x * c + z * s,
    -x * s + z * c,
  ];
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let d = o.from; ; d = Math.min(o.to, d + 5)) {
    const p = road.at(d);
    const [u, v] = spin(p.x, p.z);
    minU = Math.min(minU, u - o.margin);
    maxU = Math.max(maxU, u + o.margin);
    minV = Math.min(minV, v - o.margin);
    maxV = Math.max(maxV, v + o.margin);
    if (d >= o.to) break;
  }
  const scale = Math.min(12, 2400 / Math.max(maxU - minU, maxV - minV));
  const width = Math.round((maxU - minU) * scale);
  const height = Math.round((maxV - minV) * scale);
  const px = (x: number, z: number): [number, number] => {
    const [u, v] = spin(x, z);
    return [(u - minU) * scale, (v - minV) * scale];
  };

  // The ground, a sample every 2 px (at most 0.4 m apart close up).
  const step = Math.max(2, Math.round(scale * 0.4));
  const gw = Math.ceil(width / step);
  const gh = Math.ceil(height / step);
  const rgb = new Uint8Array(gw * gh * 3);
  const sample: GroundSample = {
    height: 0,
    normal: new Vector3(),
    surface: SURFACES.grass,
  };
  const splat = [0, 0, 0, 0];
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const u = minU + ((i + 0.5) * step) / scale;
      const v = minV + ((j + 0.5) * step) / scale;
      const x = u * c - v * s;
      const z = u * s + v * c;
      world.sampleGround(x, z, sample);
      let id: string = sample.surface.id;
      for (const l of world.landmarks) id = l.surfaceAt?.(x, z) ?? id;
      let col = GROUND[id];
      if (!col) {
        world.heightfield.splatAt(x, z, splat);
        const bare = Math.min(1, splat[1] + splat[3]);
        col = [150 + 40 * bare, 182 - 26 * bare, 118 - 4 * bare];
      }
      rgb.set(col, (j * gw + i) * 3);
    }

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="sans-serif">`,
  );
  if (o.photo) {
    const [x0, x1, z0, z1] = o.photo.box;
    const [u0, v0] = px(x0, z0);
    const [u1, v1] = px(x1, z1);
    out.push(
      `<image href="${o.photo.url}" x="${u0}" y="${v0}" width="${u1 - u0}" height="${v1 - v0}" preserveAspectRatio="none"/>`,
    );
  }
  out.push(
    `<image href="${o.png(gw, gh, rgb)}" x="0" y="0" width="${gw * step}" height="${gh * step}" opacity="${o.photo ? 0.35 : 1}" style="image-rendering:pixelated"/>`,
  );
  const line: string[] = [];
  for (let d = o.from; d <= o.to; d += 3)
    line.push(px(road.at(d).x, road.at(d).z).join(','));
  out.push(
    `<polyline points="${line.join(' ')}" fill="none" stroke="#fff" stroke-width="1" stroke-dasharray="8 6"/>`,
  );
  // Low things first, so what is small stays on top.
  const order: Group[] = [
    'crop',
    'bush',
    'building',
    'solid',
    'rock',
    'prop',
    'vehicle',
    'fence',
    'barrier',
    'sign',
    'person',
    'tree',
  ];
  for (const group of order)
    for (const t of things) {
      if (t.group !== group) continue;
      const [x, y] = px(t.x, t.z);
      if (x < -50 || y < -50 || x > width + 50 || y > height + 50) continue;
      if (group === 'tree') {
        out.push(
          `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${Math.max(2, 1.4 * scale * 0.6).toFixed(1)}" fill="${FILL.tree}" fill-opacity="0.45"/>`,
        );
        continue;
      }
      // (local +X = (cos rot, -sin rot) on x, z; the drawing is turned by -turn)
      const deg = (-(t.rot + turn) * 180) / Math.PI;
      const w = Math.max(1.5, 2 * t.hx * scale);
      const h = Math.max(1.5, 2 * t.hz * scale);
      out.push(
        `<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" transform="rotate(${deg.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="${FILL[group]}" fill-opacity="${group === 'building' || group === 'solid' ? 0.75 : 0.9}" stroke="#000" stroke-opacity="0.35" stroke-width="0.6"/>`,
      );
    }
  // Distances along the stage.
  const every = o.to - o.from > 600 ? 100 : o.to - o.from > 250 ? 50 : 20;
  for (let d = Math.ceil(o.from / every) * every; d <= o.to; d += every) {
    const p = road.at(d);
    const [x, y] = px(p.x, p.z);
    out.push(
      `<circle cx="${x}" cy="${y}" r="3" fill="#fff"/><text x="${x}" y="${y - 6}" font-size="13" text-anchor="middle" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${d}</text>`,
    );
  }
  let n = 0;
  for (const i of issues) {
    const [x, y] = px(i.x, i.z);
    n++;
    out.push(
      `<circle cx="${x}" cy="${y}" r="9" fill="none" stroke="#ff1744" stroke-width="2.5"/><text x="${x + 10}" y="${y - 8}" font-size="12" font-weight="bold" fill="#ff1744" stroke="#fff" stroke-width="3" paint-order="stroke">${n}</text><title>${esc(i.text)}</title>`,
    );
  }
  let y = 16;
  for (const [group, fill] of Object.entries(FILL)) {
    out.push(
      `<rect x="6" y="${y - 10}" width="12" height="12" fill="${fill}"/><text x="22" y="${y}" font-size="12" fill="#000" stroke="#fff" stroke-width="3" paint-order="stroke">${group}</text>`,
    );
    y += 15;
  }
  out.push('</svg>');
  return { svg: out.join('\n'), width, height };
}
