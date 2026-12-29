import {
  BoxGeometry,
  type BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Matrix3,
  DynamicDrawUsage,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector2,
  Vector3,
  type Texture,
} from 'three';
import { EVENT_COLOR } from '../assets/builders/teams';
import { merge, paint, planarUV } from '../engine/geo';
import { getMaterial, SIGN_FACE } from '../engine/materials';
import {
  boardTexture,
  clockTexture,
  headerTexture,
  HEADER_ASPECT,
  sideTexture,
  type StageTitle,
} from '../engine/stage-sign-textures';
import type { RoadSample } from './road';
import type { ScatterInstance } from './scatter';
import {
  BLOWER_FWD,
  BLOWER_OUT,
  BOARD_H,
  BOARD_LEAN,
  BOARD_W,
  boardYaw,
  PLATE_H,
  PLATE_LIFT,
  PLATE_W,
  type BoardPlan,
  type GantryPlan,
} from './stage-signs';
import { Rng } from '../../../shared/rng';
import { farShadowCaster } from './far-shadow';
import type { World } from './world';

/**
 * Draws world.signs (stage-signs.ts): inflatable start / finish gantries with the map name and year
 * in the header, and the split boards. Everything is built in
 * the local frame of the road at its `along` (x = left, y = up from the road centre, z = travel) and
 * baked into world space, merged per material: a handful of draw calls for the whole stage.
 */

const matCache = new Map<string, MeshStandardMaterial>();

function textured(t: Texture): MeshStandardMaterial {
  let m = matCache.get(t.uuid);
  if (!m) {
    m = new MeshStandardMaterial({ map: t, roughness: 0.7, ...SIGN_FACE });
    matCache.set(t.uuid, m);
  }
  return m;
}

const nonIndexed = (g: BufferGeometry): BufferGeometry =>
  g.index ? g.toNonIndexed() : g;

/** Vertex-coloured solid (shared `props` material). */
const solid = (g: BufferGeometry, color: Color | string): BufferGeometry =>
  planarUV(paint(g, color), 1.3);

const frameOf = (s: RoadSample): Matrix4 =>
  new Matrix4()
    .makeRotationY(Math.atan2(s.tx, s.tz))
    .setPosition(s.x, s.y, s.z);

const box = (
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: Color | string,
): BufferGeometry => solid(new BoxGeometry(w, h, d).translate(x, y, z), color);

/** Image plane (front normal +Z) at (x, y, z), turned by `yaw` about Y around its own centre. */
function plane(
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  yaw = 0,
): BufferGeometry {
  return nonIndexed(new PlaneGeometry(w, h).rotateY(yaw).translate(x, y, z));
}

/** A plane readable from both sides: [seen by the approaching driver (-Z side), seen after passing]. */
function bothSides(
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
): BufferGeometry[] {
  return [plane(w, h, x, y, -z, Math.PI), plane(w, h, x, y, z)];
}

/** Half width of a gantry pillar's rounded-square section (m); its banners lie on the front and back faces. */
const PILLAR_HALF = 0.46;

/** Rounded square (superellipse, n = 4): the distance factor of the section at angle `t` from +Z. */
const squircle = (t: number): number =>
  1 / Math.pow(Math.abs(Math.cos(t)) ** 4 + Math.abs(Math.sin(t)) ** 4, 0.25);

/** A pillar's air sections: about 1 m each from `y0` to `top`, and the radius (at the flat faces) at height `y`. */
function pillarProfile(y0: number, top: number) {
  const R = PILLAR_HALF - 0.02;
  const sections = Math.max(4, Math.round((top - y0) / 0.95));
  const len = (top - y0) / sections;
  const radius = (y: number): number => {
    const f = (y - y0) / len;
    return R + 0.02 * Math.sin(Math.PI * (f - Math.floor(f)));
  };
  return { R, sections, len, radius };
}

/**
 * Inflatable column, `y0` ground .. `top`, a rounded top: a rounded-square section (the banner faces flat, like the
 * real arches) with faint air seams every ~1 m, the bottom ~0.7 m in the accent colour.
 */
function pillar(
  y0: number,
  top: number,
  main: Color,
  accent: Color,
): BufferGeometry {
  const { R, sections, len } = pillarProfile(y0, top);
  const pts: Vector2[] = [new Vector2(0, y0), new Vector2(R, y0)];
  for (let i = 0; i < sections; i++)
    for (let k = 1; k <= 4; k++) {
      const f = k / 4;
      pts.push(
        new Vector2(R + 0.02 * Math.sin(Math.PI * f), y0 + (i + f) * len),
      );
    }
  for (let k = 1; k <= 6; k++) {
    const a = (k / 6) * (Math.PI / 2);
    pts.push(new Vector2(R * Math.cos(a), top + 0.3 * Math.sin(a)));
  }
  const g = new LatheGeometry(pts, 32);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const k = squircle(Math.atan2(x, z));
    p.setXYZ(i, x * k, p.getY(i), z * k);
  }
  g.computeVertexNormals();
  const out = paint(g, main);
  const op = out.getAttribute('position');
  const c = out.getAttribute('color');
  for (let i = 0; i < op.count; i++) {
    const col = op.getY(i) < y0 + 0.95 ? accent : main;
    c.setXYZ(i, col.r, col.g, col.b);
  }
  return planarUV(out, 1.3);
}

/**
 * A banner `w` x `h` m wrapped round the +Z face of a pillar (pillarProfile), centred at height `yc`: it follows the
 * rounded section into the corners and the air seams up the pillar, a few mm off the fabric (like a printed sleeve).
 */
function wrappedBanner(
  radius: (y: number) => number,
  w: number,
  h: number,
  yc: number,
): BufferGeometry {
  // Arc length of the unit section from t = 0, to turn a distance along the face into an angle.
  const N = 256;
  const ts: number[] = [0];
  const arc: number[] = [0];
  for (let i = 1; i <= N; i++) {
    const t = (i / N) * (Math.PI / 2);
    const t0 = ts[i - 1];
    const ax = squircle(t0) * Math.sin(t0);
    const az = squircle(t0) * Math.cos(t0);
    const bx = squircle(t) * Math.sin(t);
    const bz = squircle(t) * Math.cos(t);
    ts.push(t);
    arc.push(arc[i - 1] + Math.hypot(bx - ax, bz - az));
  }
  const angleAt = (s: number): number => {
    const a = Math.abs(s);
    let i = 1;
    while (i < N && arc[i] < a) i++;
    const f = (a - arc[i - 1]) / Math.max(1e-9, arc[i] - arc[i - 1]);
    return Math.sign(s) * (ts[i - 1] + (ts[i] - ts[i - 1]) * f);
  };
  const nu = 16;
  const nv = 24;
  const pos: number[] = [];
  const uv: number[] = [];
  for (let j = 0; j <= nv; j++) {
    const y = yc - h / 2 + (h * j) / nv;
    const r = radius(y) + 0.006;
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      const t = angleAt(((u - 0.5) * w) / r);
      const k = r * squircle(t);
      pos.push(k * Math.sin(t), y, k * Math.cos(t));
      uv.push(u, j / nv);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + 1;
      const c = b + nu + 1;
      const d = a + nu + 1;
      idx.push(a, b, c, a, c, d);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/** Round tube along X from -half to +half with rounded ends. */
function tube(
  half: number,
  y: number,
  r: number,
  color: Color,
): BufferGeometry[] {
  const t = new CylinderGeometry(r, r, half * 2, 14, 1)
    .rotateZ(Math.PI / 2)
    .translate(0, y, 0);
  return [
    solid(t, color),
    ...[-half, half].map((x) =>
      solid(new SphereGeometry(r, 12, 8).translate(x, y, 0), color),
    ),
  ];
}

interface Colors {
  main: Color;
  accent: Color;
  flag: [string, string];
}

const PALETTE: Record<GantryPlan['kind'], Colors> = {
  start: {
    main: new Color(EVENT_COLOR),
    accent: new Color('#f4f4f0'),
    flag: ['#22b04b', '#22b04b'],
  },
  finish: {
    main: new Color('#d62a1f'),
    accent: new Color('#f4f4f0'),
    flag: ['#f4f4f0', '#101010'],
  },
};

const DARK = new Color('#1b1e23');
/** Woven polypropylene sandbags (faded tan / olive), the guy lines' braided rope, the blower's cable. */
const SANDBAG = ['#a8986f', '#c2b796', '#857b5a', '#b0a37e'].map(
  (c) => new Color(c),
);
const ROPE = new Color('#d8d2b8');
const CABLE = new Color('#16181b');

/**
 * A filled sandbag lying flat (~62 x 38 x 16 cm), its long side turned by `yaw`: a pillow (full in the middle, thin
 * seams at the edges, flat underside) gathered into a tied neck at +X.
 */
function sandbag(
  x: number,
  y: number,
  z: number,
  yaw: number,
  color: Color,
  tilt = 0,
): BufferGeometry {
  const g = new BoxGeometry(1, 1, 1, 6, 1, 4);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i);
    let py = p.getY(i);
    let pz = p.getZ(i);
    const fx = Math.sqrt(Math.max(0, 1 - (2 * px) ** 4));
    const fz = Math.sqrt(Math.max(0, 1 - (2 * pz) ** 4));
    py = (py + 0.5) * (0.12 + 0.88 * fx * fz) * (py > 0 ? 1 : 0.3);
    // The neck: the last eighth on +X pinched to a third of the width.
    if (px > 0.38) pz *= 1 - 0.65 * Math.min(1, (px - 0.38) / 0.12);
    p.setXYZ(i, px, py, pz);
  }
  g.computeVertexNormals();
  return solid(
    g.scale(0.62, 0.16, 0.38).rotateZ(tilt).rotateY(yaw).translate(x, y, z),
    color,
  );
}

/** A thin straight line (rope, strap) from a to b, `r` m thick. */
function line(
  a: [number, number, number],
  b: [number, number, number],
  r: number,
  color: Color,
): BufferGeometry {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const g = new CylinderGeometry(r, r, len, 4, 1, true);
  // Cylinder runs along +Y: turn it onto the line.
  g.applyQuaternion(
    new Quaternion().setFromUnitVectors(
      new Vector3(0, 1, 0),
      new Vector3(dx / len, dy / len, dz / len),
    ),
  );
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return solid(g, color);
}

/**
 * What holds a real inflatable arch down: sandbags over each pillar's foot mat, a guy line from high on each pillar to a
 * sandbag stack on a stake ahead of and behind it, and the blower at the foot of one pillar with its cable to the
 * generator (a catalog asset, placed by the world).
 */
function rigging(g: GantryPlan, top: number, rng: Rng): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const bag = () => rng.pick(SANDBAG);
  [g.half, -g.half].forEach((x, i) => {
    const y0 = -g.drop[i]; // top of the foot mat
    // Two bags across each side of the foot mat (the mat is 1.5 m square round the pillar).
    for (const side of [-1, 1]) {
      out.push(
        sandbag(x + side * 0.55, y0, -0.36, (side * Math.PI) / 2, bag()),
        sandbag(x + side * 0.55, y0, 0.36, (side * Math.PI) / 2, bag()),
        sandbag(x, y0, side * 0.58, rng.range(-0.15, 0.15), bag()),
      );
    }
  });
  // Guy lines: from the pillar's outer side two thirds up to the anchors (stake + 3 stacked bags round it).
  g.guys.forEach((a, k) => {
    const pillarX = a.lat > 0 ? g.half : -g.half;
    const out1 = Math.sign(a.lat);
    const attachY = top * 0.72;
    const ay = -a.drop;
    const stake: [number, number, number] = [a.lat, ay + 0.35, a.fwd];
    out.push(
      line(
        [pillarX + out1 * 0.4, attachY, Math.sign(a.fwd) * 0.25],
        stake,
        0.011,
        ROPE,
      ),
      solid(
        new CylinderGeometry(0.018, 0.012, 0.5, 5).translate(
          a.lat,
          ay + 0.2,
          a.fwd,
        ),
        '#5d6166',
      ),
    );
    const yaw = Math.atan2(a.lat - pillarX, a.fwd) + rng.range(-0.3, 0.3);
    out.push(
      sandbag(a.lat - 0.05, ay, a.fwd + 0.18, yaw + Math.PI / 2, bag()),
      sandbag(a.lat + 0.05, ay, a.fwd - 0.18, yaw + Math.PI / 2, bag()),
      sandbag(a.lat, ay + 0.1, a.fwd, yaw + Math.PI / 2 + 0.2, bag(), 0.05),
    );
    if (k % 2 && rng.chance(0.5))
      out.push(sandbag(a.lat + 0.35, ay, a.fwd, yaw, bag()));
  });
  // The blower: a drum fan on a tube stand, grille out, motor on the back, its sleeve into the pillar foot.
  const side = g.powerSide;
  const px = side * g.half;
  const bi = side > 0 ? 0 : 1;
  const by = -g.drop[bi];
  const bx = side * (g.half + BLOWER_OUT);
  const fz = BLOWER_FWD;
  const drum = (r: number, len: number, x: number, color: string) =>
    solid(
      new CylinderGeometry(r, r, len, 16)
        .rotateZ(Math.PI / 2)
        .translate(x, by + 0.38, fz),
      color,
    );
  out.push(
    drum(0.25, 0.3, bx, '#c23a2c'),
    drum(0.255, 0.03, bx + side * 0.15, '#3a3d42'),
    drum(0.21, 0.02, bx + side * 0.165, '#8d9196'),
    drum(0.11, 0.2, bx + side * 0.25, '#2a2d31'),
    // Stand: two tube feet across the drum.
    box(0.05, 0.12, 0.5, bx - 0.08, by + 0.07, fz, '#2a2d31'),
    box(0.05, 0.12, 0.5, bx + 0.08, by + 0.07, fz, '#2a2d31'),
    solid(
      new CylinderGeometry(0.17, 0.2, BLOWER_OUT - 0.15 - 0.4, 10)
        .rotateZ(Math.PI / 2)
        .translate(px + (side * (0.4 + BLOWER_OUT - 0.15)) / 2, by + 0.38, fz),
      '#30343a',
    ),
  );
  // The power cable lying on the ground.
  for (let i = 1; i < g.cable.length; i++) {
    const a = g.cable[i - 1];
    const b = g.cable[i];
    out.push(
      line(
        [a.lat, -a.drop + 0.025, a.fwd],
        [b.lat, -b.drop + 0.025, b.fwd],
        0.012,
        CABLE,
      ),
    );
  }
  return out;
}

/** Geometry (road-local) of one gantry, split by material. */
function gantry(
  g: GantryPlan,
  title: StageTitle,
): { solid: BufferGeometry[]; textured: Map<Texture, BufferGeometry[]> } {
  const col = PALETTE[g.kind];
  const solids: BufferGeometry[] = [];
  const maps = new Map<Texture, BufferGeometry[]>();
  const add = (t: Texture, ...geo: BufferGeometry[]) =>
    maps.set(t, [...(maps.get(t) ?? []), ...geo]);

  const panelW = 2 * g.half - 1.5;
  const panelH = panelW / HEADER_ASPECT;
  const panelBottom = 4.8;
  const lowerTubeY = panelBottom - 0.3;
  const upperTubeY = panelBottom + panelH + 0.3;
  const top = upperTubeY + 0.4;

  // Pillars (left = +X, right = -X): inflatable column on a rubber foot, flag on top.
  [g.half, -g.half].forEach((x, i) => {
    const y0 = -g.drop[i] - 0.25;
    solids.push(pillar(y0, top, col.main, col.accent).translate(x, 0, 0));
    solids.push(box(1.5, 0.3, 1.5, x, y0 + 0.1, 0, DARK));
    const poleTop = top + 0.42;
    solids.push(
      solid(
        new CylinderGeometry(0.025, 0.03, 1.6, 6).translate(
          x,
          poleTop + 0.7,
          0,
        ),
        '#c8ccd0',
      ),
    );
    // Pennant pointing away from the road, two colours (green / chequer halves), both faces.
    const out = Math.sign(x);
    col.flag.forEach((c, k) => {
      const fy = poleTop + 1.35 - k * 0.27;
      for (const face of [-1, 1])
        solids.push(
          solid(
            plane(
              0.9,
              0.27,
              x + out * 0.5,
              fy,
              face * 0.004,
              face < 0 ? Math.PI : 0,
            ),
            c,
          ),
        );
    });
    // Vertical banner wrapped round the pillar's front and back faces with the name / year.
    const { radius } = pillarProfile(y0, top);
    add(
      sideTexture(g.kind, title),
      ...[0, Math.PI].map((turn) =>
        wrappedBanner(radius, 0.8, 3.2, 2.9).rotateY(turn).translate(x, 0, 0),
      ),
    );
  });

  // Header: two tubes, dark backing and the banner (map name + year) on both faces.
  solids.push(...tube(g.half, lowerTubeY, 0.27, col.accent));
  solids.push(...tube(g.half, upperTubeY, 0.3, col.main));
  const panelY = panelBottom + panelH / 2;
  solids.push(box(panelW + 0.3, panelH + 0.26, 0.3, 0, panelY, 0, DARK));
  add(
    headerTexture(g.kind, title),
    ...bothSides(panelW, panelH, 0, panelY, 0.155),
  );

  // Clock hung under the header on two straps.
  const clockY = lowerTubeY - 0.27 - 0.1 - 0.33;
  solids.push(
    box(1.8, 0.7, 0.3, 0, clockY, 0, DARK),
    box(0.08, 0.14, 0.08, -0.6, clockY + 0.42, 0, '#8a8f96'),
    box(0.08, 0.14, 0.08, 0.6, clockY + 0.42, 0, '#8a8f96'),
  );
  add(clockTexture(g.kind), ...bothSides(1.7, 0.64, 0, clockY, 0.155));
  solids.push(...rigging(g, top, new Rng(g.kind === 'start' ? 11 : 23)));
  return { solid: solids, textured: maps };
}

/**
 * Geometry (road-local) of one split board: a temporary A-frame sign standing on the ground - two
 * panels hinged at the top ridge and leaning apart, printed on the outside (the front one faces the
 * oncoming driver), dark rubber feet and a hinge cap.
 */
function board(b: BoardPlan): {
  solid: BufferGeometry[];
  texture: Texture;
  faces: BufferGeometry[];
} {
  if (b.onBarrier) return plate(b, b.onBarrier.base);
  // In its own frame (on its feet, facing +Z): `b.stand` places it, so it can be knocked over.
  const lean = BOARD_LEAN;
  const nz = Math.cos(lean);
  const ny = Math.sin(lean);
  const solids: BufferGeometry[] = [];
  const faces: BufferGeometry[] = [];
  // Front panel in A-frame space (facing +Z, ridge at z = 0, feet on y = 0); the rear panel is its mirror.
  const panel = (g: BufferGeometry, offset = 0): BufferGeometry =>
    g
      .rotateX(-lean)
      .translate(
        0,
        BOARD_H - (BOARD_H / 2) * nz + offset * ny,
        (BOARD_H / 2) * ny + offset * nz,
      );
  for (const turn of [0, Math.PI]) {
    const at = (g: BufferGeometry): BufferGeometry => g.rotateY(turn);
    solids.push(
      at(
        solid(
          panel(new BoxGeometry(BOARD_W + 0.04, BOARD_H + 0.04, 0.03), -0.016),
          '#d9dce0',
        ),
      ),
    );
    faces.push(at(panel(new PlaneGeometry(BOARD_W, BOARD_H), 0.002)));
    // Rubber foot under the panel.
    solids.push(
      at(
        solid(
          new BoxGeometry(BOARD_W + 0.1, 0.05, 0.07).translate(
            0,
            0.025,
            BOARD_H * ny,
          ),
          '#26282c',
        ),
      ),
    );
  }
  solids.push(
    solid(
      new BoxGeometry(BOARD_W + 0.06, 0.06, 0.08).translate(
        0,
        BOARD_H + 0.01,
        0,
      ),
      '#26282c',
    ),
  );
  return {
    solid: solids,
    texture: boardTexture({ split: b.split, distance: b.distance }),
    faces: faces.map((g) => nonIndexed(g)),
  };
}

/**
 * A small split plate on top of a barrier (where an A-frame would stand behind it): a thin two-sided board on a
 * short post and a clamp over the barrier top, turned towards the oncoming driver like the A-frame.
 */
function plate(
  b: BoardPlan,
  top: number,
): {
  solid: BufferGeometry[];
  texture: Texture;
  faces: BufferGeometry[];
} {
  const yaw = boardYaw(b.side);
  const y0 = top - b.drop;
  const at = (g: BufferGeometry): BufferGeometry =>
    g.rotateY(yaw).translate(b.side * b.lateral, y0, 0);
  const bottom = PLATE_LIFT;
  const solids = [
    // the board's grey backing, a little larger than the print
    at(
      solid(
        new BoxGeometry(PLATE_W + 0.03, PLATE_H + 0.03, 0.025).translate(
          0,
          bottom + PLATE_H / 2,
          0,
        ),
        '#d9dce0',
      ),
    ),
    // the post up from the clamp
    at(
      solid(
        new BoxGeometry(0.05, bottom + 0.06, 0.04).translate(
          0,
          (bottom - 0.06) / 2 + 0.03,
          0,
        ),
        '#26282c',
      ),
    ),
    // the clamp over the barrier top
    at(
      solid(
        new BoxGeometry(0.22, 0.05, 0.1).translate(0, -0.015, 0),
        '#26282c',
      ),
    ),
  ];
  const faces = [0, Math.PI].map((turn) =>
    nonIndexed(
      new PlaneGeometry(PLATE_W, PLATE_H)
        .translate(0, bottom + PLATE_H / 2, 0.0135)
        .rotateY(turn)
        .rotateY(yaw)
        .translate(b.side * b.lateral, y0, 0),
    ),
  );
  return {
    solid: solids,
    texture: boardTexture({ split: b.split, distance: b.distance }),
    faces,
  };
}

function shadowed(m: Mesh): Mesh {
  m.castShadow = true;
  farShadowCaster(m);
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  return m;
}

/** An A-frame's vertices inside one of the merged sign meshes, as built (standing). */
interface Part {
  mesh: Mesh;
  start: number;
  position: Float32Array;
  normal: Float32Array;
}

/** A knockable A-frame: where it stands and its vertices in the merged meshes. */
interface Standing {
  at: Matrix4;
  parts: Part[];
}

const boardsByInstance = new WeakMap<ScatterInstance, Standing>();

/** The world matrix of an A-frame standing where `inst` says. */
const standingAt = (inst: ScatterInstance): Matrix4 =>
  new Matrix4().compose(
    new Vector3(inst.x, inst.y, inst.z),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), inst.rotY),
    new Vector3(1, 1, 1),
  );

/** The vertices `[start, start + count)` of a merged mesh, kept as built. */
function partOf(mesh: Mesh, start: number, count: number): Part {
  const copy = (name: 'position' | 'normal'): Float32Array => {
    const a = mesh.geometry.getAttribute(name) as BufferAttribute;
    // `moveBoard` writes it: not one to let go once uploaded (engine/free-arrays.ts).
    a.setUsage(DynamicDrawUsage);
    return (a.array as Float32Array).slice(start * 3, (start + count) * 3);
  };
  return { mesh, start, position: copy('position'), normal: copy('normal') };
}

/**
 * Draws a knocked split board at `m` (null = standing again): its vertices are rewritten where they are, so the boards
 * cost no draw of their own. False: `inst` is no split board.
 */
export function moveBoard(inst: ScatterInstance, m: Matrix4 | null): boolean {
  const board = boardsByInstance.get(inst);
  if (!board) return false;
  const delta = m
    ? m.clone().multiply(board.at.clone().invert())
    : new Matrix4();
  const turn = new Matrix3().getNormalMatrix(delta);
  const v = new Vector3();
  for (const part of board.parts)
    for (const [name, from] of [
      ['position', part.position],
      ['normal', part.normal],
    ] as const) {
      const attr = part.mesh.geometry.getAttribute(name) as BufferAttribute;
      for (let i = 0; i < from.length / 3; i++) {
        v.fromArray(from, i * 3);
        if (name === 'position') v.applyMatrix4(delta);
        else v.applyMatrix3(turn).normalize();
        attr.setXYZ(part.start + i, v.x, v.y, v.z);
      }
      attr.needsUpdate = true;
    }
  return true;
}

export function* stageSignMeshJob(
  world: World,
): Generator<void, Group | undefined> {
  const signs = world.signs;
  if (!signs.gantries.length && !signs.boards.length) return undefined;
  const group = new Group();
  group.name = 'stage-signs';
  const title: StageTitle = {
    name: world.stageDef.name,
    year: world.stageDef.year,
  };
  const solids: BufferGeometry[] = [];
  const maps = new Map<Texture, BufferGeometry[]>();
  const bake = (geo: BufferGeometry, s: RoadSample): BufferGeometry =>
    geo.applyMatrix4(frameOf(s));

  for (const g of signs.gantries) {
    const s = world.stageRoad.at(g.along);
    const built = gantry(g, title);
    for (const geo of built.solid) solids.push(bake(geo, s));
    for (const [t, geos] of built.textured)
      maps.set(t, [...(maps.get(t) ?? []), ...geos.map((geo) => bake(geo, s))]);
    yield;
  }
  // Where each A-frame's vertices start in the lists about to be merged (world/breakables.ts knocks them over).
  const count = (geos: BufferGeometry[]): number =>
    geos.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const knockable: {
    inst: ScatterInstance;
    at: Matrix4;
    ranges: [BufferGeometry[], start: number, count: number][];
  }[] = [];
  for (const b of signs.boards) {
    const built = board(b);
    let faces = maps.get(built.texture);
    if (!faces) maps.set(built.texture, (faces = []));
    if (b.stand) {
      const at = standingAt(b.stand);
      for (const geo of [...built.solid, ...built.faces]) geo.applyMatrix4(at);
      knockable.push({
        inst: b.stand,
        at,
        ranges: [
          [solids, count(solids), count(built.solid)],
          [faces, count(faces), count(built.faces)],
        ],
      });
    } else {
      const s = world.stageRoad.at(b.along);
      for (const geo of [...built.solid, ...built.faces]) bake(geo, s);
    }
    solids.push(...built.solid);
    faces.push(...built.faces);
  }
  yield;

  const merged = new Map<BufferGeometry[], Mesh>();
  if (solids.length) {
    const m = shadowed(new Mesh(merge(solids), getMaterial('props')));
    merged.set(solids, m);
    group.add(m);
  }
  for (const [t, geos] of maps) {
    const m = shadowed(new Mesh(merge(geos), textured(t)));
    m.castShadow = false;
    merged.set(geos, m);
    group.add(m);
  }
  for (const k of knockable) {
    const parts = k.ranges.map(([list, start, n]) =>
      partOf(merged.get(list)!, start, n),
    );
    // (room for a fallen board inside the meshes' bounds)
    for (const p of parts) p.mesh.geometry.boundingSphere!.radius += 2;
    boardsByInstance.set(k.inst, { at: k.at, parts });
  }
  yield;
  return group;
}
