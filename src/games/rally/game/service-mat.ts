/**
 * The mat under the car in the setup screen's service park: a used one. Dark PVC with gravel dust walked and driven
 * onto it, tyre tracks in from the back edge, mud where the wheels stand, oil drips, boot prints, loose stones and
 * creases, painted once on a canvas. A single flat quad where the tyres stand (`MAT_THICKNESS`), so they sit on it.
 */
import {
  CanvasTexture,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { Rng } from '../../../shared/rng';
import type { CarSize } from './setup-park-layout';

/**
 * How far the mat stands proud of the ground round it (m). It lies at height 0, where the tyres stand; the showroom
 * sinks the gravel by this much under it.
 */
export const MAT_THICKNESS = 0.006;
const PX_PER_M = 200;

export function createServiceMat(car: CarSize, anisotropy = 8): Mesh {
  const width = car.halfWidth * 2 + 2.1;
  const length = car.halfLength * 2 + 2.2;
  const map = new CanvasTexture(paint(car, width, length));
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = anisotropy;
  const mat = new Mesh(
    new PlaneGeometry(width, length).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({
      map,
      roughness: 0.9,
      metalness: 0,
      alphaTest: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  mat.receiveShadow = true;
  mat.name = 'service mat';
  return mat;
}

function paint(car: CarSize, width: number, length: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(width * PX_PER_M);
  c.height = Math.round(length * PX_PER_M);
  const g = c.getContext('2d')!;
  const rng = new Rng(4127);
  const W = c.width;
  const H = c.height;
  // Canvas (u, v) of a spot on the mat: +X right, the nose (+Z) at the bottom (the plane's uv after the turn).
  const px = (x: number) => W / 2 + x * PX_PER_M;
  const pz = (z: number) => H / 2 + z * PX_PER_M;
  const dust = (a: number) => `rgba(142,120,90,${a})`;
  const mud = (a: number) => `rgba(78,60,42,${a})`;

  g.fillStyle = '#44464a';
  g.fillRect(0, 0, W, H);
  const blob = (x: number, y: number, r: number, color: string) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  // Scuffed, uneven cloth.
  for (let i = 0; i < 260; i++)
    blob(
      rng.range(0, W),
      rng.range(0, H),
      rng.range(20, 110),
      rng.chance(0.5) ? 'rgba(20,20,22,0.16)' : 'rgba(140,140,144,0.09)',
    );
  // Dust, thickest along the edges where it is walked on from the gravel.
  for (let i = 0; i < 900; i++) {
    const edge = rng.chance(0.65);
    let x = rng.range(0, W);
    let y = rng.range(0, H);
    if (edge) {
      const d = rng.range(0, 1) ** 2 * 110;
      if (rng.chance(0.5)) x = rng.chance(0.5) ? d : W - d;
      else y = rng.chance(0.5) ? d : H - d;
    }
    blob(x, y, rng.range(8, edge ? 70 : 45), dust(rng.range(0.08, 0.3)));
  }
  // The car drove on from the back: a muddy band under each side's wheels with the tread blocks printed in it.
  for (const side of [-1, 1]) {
    const x = px(side * car.halfTrack);
    const to = pz(car.frontZ);
    for (let y = 0; y < to; y += 14) {
      blob(x + rng.range(-8, 8), y, rng.range(24, 36), mud(0.16));
      for (const dx of [-25, 3]) {
        if (rng.chance(0.12)) continue;
        g.save();
        g.translate(x + dx + rng.range(-2, 2), y);
        g.rotate(dx < 0 ? 0.35 : -0.35);
        g.fillStyle = dust(rng.range(0.25, 0.6));
        g.fillRect(0, 0, 23, rng.range(5, 9));
        g.restore();
      }
    }
  }
  // Mud dropped round the wheels.
  for (const z of [car.frontZ, car.rearZ])
    for (const side of [-1, 1])
      for (let i = 0; i < 70; i++)
        blob(
          px(side * car.halfTrack) + rng.range(-75, 75),
          pz(z) + rng.range(-95, 95),
          rng.range(3, 20) * (rng.chance(0.08) ? 2 : 1),
          mud(rng.range(0.25, 0.75)),
        );
  // Boot prints: walking trails up and down both sides and across the ends, lugged sole and heel.
  const print = (x: number, y: number, turn: number, color: string) => {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.fillStyle = color;
    // The sole's outline, faintly, and its lugs.
    g.globalAlpha = 0.55;
    g.beginPath();
    g.ellipse(0, -10, 13, 22, 0, 0, Math.PI * 2);
    g.ellipse(0, 23, 11, 11, 0, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
    g.beginPath();
    for (let bar = 0; bar < 5; bar++)
      g.rect(
        -11 + Math.abs(bar - 2),
        -28 + bar * 8,
        22 - 2 * Math.abs(bar - 2),
        4.5,
      );
    for (let bar = 0; bar < 2; bar++) g.rect(-9, 17 + bar * 8, 18, 5);
    g.fill();
    g.restore();
  };
  for (let trail = 0; trail < 14; trail++) {
    const side = rng.chance(0.5) ? -1 : 1;
    let x = px(side * (car.halfWidth + rng.range(0.05, 0.8)));
    let y = rng.range(0, H);
    const heading =
      (trail < 10 ? 0 : Math.PI / 2) +
      (rng.chance(0.5) ? Math.PI : 0) +
      rng.range(-0.5, 0.5);
    const color = rng.chance(0.6)
      ? dust(rng.range(0.3, 0.6))
      : mud(rng.range(0.4, 0.75));
    for (let n = 0; n < rng.int(3, 8); n++) {
      const foot = n % 2 ? 22 : -22;
      print(
        x + Math.cos(heading) * foot,
        y + Math.sin(heading) * foot,
        heading + rng.range(-0.12, 0.12),
        color,
      );
      x += Math.sin(heading) * 75;
      y -= Math.cos(heading) * 75;
    }
  }
  // Oil and coolant under the engine, a few older drips elsewhere.
  for (let i = 0; i < 34; i++) {
    const engine = i < 20;
    const x = px(engine ? rng.range(-0.45, 0.45) : rng.range(-1.5, 1.5));
    const y = pz(
      engine ? car.frontZ + rng.range(-0.4, 0.55) : rng.range(-2.6, 2.6),
    );
    blob(x, y, rng.range(5, engine ? 30 : 14), 'rgba(8,7,6,0.8)');
  }
  // Creases where it was folded.
  g.lineWidth = 3;
  for (const f of [0.26, 0.51, 0.76]) {
    for (const [dy, color] of [
      [0, 'rgba(0,0,0,0.28)'],
      [4, 'rgba(255,255,255,0.09)'],
    ] as const) {
      g.strokeStyle = color;
      g.beginPath();
      g.moveTo(0, H * f + dy);
      for (let x = 0; x <= W; x += 40)
        g.lineTo(x, H * f + dy + Math.sin(x * 0.021 + f * 9) * 3);
      g.stroke();
    }
  }
  // Grit: the fine stuff that never sweeps off.
  for (let i = 0; i < 16000; i++) {
    g.fillStyle = rng.chance(0.6)
      ? dust(rng.range(0.2, 0.55))
      : 'rgba(12,12,12,0.35)';
    g.fillRect(rng.range(0, W), rng.range(0, H), 2, 2);
  }
  // Loose stones off the boots and the tyres, in little spills, most of them near the edges.
  for (let i = 0; i < 190; i++) {
    let x = rng.range(0, W);
    let y = rng.range(0, H);
    if (rng.chance(0.6)) {
      const d = rng.range(0, 1) ** 2 * 80;
      if (rng.chance(0.5)) x = rng.chance(0.5) ? d : W - d;
      else y = rng.chance(0.5) ? d : H - d;
    }
    for (let n = rng.int(1, 7); n > 0; n--) {
      const sx = x + rng.range(-22, 22);
      const sy = y + rng.range(-22, 22);
      const r = rng.range(1, 3.4) * (rng.chance(0.03) ? 2.2 : 1);
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.beginPath();
      g.arc(sx + 1.5, sy + 1.5, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = rng.pick(['#7f715a', '#665a48', '#93856a', '#4d4438']);
      g.beginPath();
      g.ellipse(sx, sy, r, r * rng.range(0.55, 1), rng.range(0, 3), 0, 7);
      g.fill();
    }
  }
  // Frayed edge: bites out of the outline (alpha test).
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 420; i++) {
    const along = rng.range(0, 1);
    const flat = rng.chance(W / (W + H));
    const far = rng.chance(0.5);
    g.beginPath();
    g.arc(
      flat ? along * W : far ? W : 0,
      flat ? (far ? H : 0) : along * H,
      rng.range(1, 9),
      0,
      Math.PI * 2,
    );
    g.fill();
  }
  return c;
}
