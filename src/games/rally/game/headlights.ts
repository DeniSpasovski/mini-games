import {
  AdditiveBlending,
  Box3,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  type Object3D,
  ShaderMaterial,
  SpotLight,
  Vector3,
} from 'three';
import {
  HEAD_UNITS,
  HEAD_WALL_RAYS,
  HEAD_WALL_STEP,
  worldUniforms,
} from '../engine/world-shading';
import type { LampUnit } from '../cars/shared/lamp-halo';
import type { QualityName } from '../engine/quality';
import type { CarHeadlightsDef } from '../cars/shared/types';
import type { CarPhysicsDef, StaticCollider } from '../physics/types';
import type { WeatherLook } from '../weather';
import { gpuMaterial } from '../engine/gpu/switch';
import { shadowCasterLayers } from '../engine/layers';

/** Luminous intensity of the main low beam (scene units, physical falloff). */
const BEAM = 3200;
/** A car without its own `headlights` def. */
export const DEFAULT_HEADLIGHTS: CarHeadlightsDef = {
  power: 1,
  color: 0xfff1cf,
  angle: 0.42,
  penumbra: 0.55,
  spill: 0.2,
};
/** Daytime low beams (`day`): this share of the night beam, narrower and fully soft-edged - stronger, the road ahead
 * shows two hard-edged white pools in daylight. */
const DAY_BEAM = 0.15;
const DAY_ANGLE = 0.75;
/** The beam in the air: none under this haze (clear air, `carLights`), full from this one (rain of ~2 km visibility, fog). */
const MIN_HAZE = 0.02;
const FULL_HAZE = 0.3;
/** How much further (rad) than the car's beam angle its low beam fades out to the sides. */
const EDGE_FADE = 0.2;
/** Visible beam length (m) and the cone's radius at its far end. */
const CONE_LENGTH = 28;
const CONE_RADIUS = 5.5;
/** How far ahead of the lamp faces the spot lights sit (m), see `Headlights.moveTo`. */
const LIGHT_AHEAD = 0.35;
/** The default beam angle the cone radius is made for. */
const CONE_ANGLE = 0.42;
/** A lamp's lit face as a disc (m radius) until the model's own lamps are known (`moveTo`). */
const LENS = 0.08;
/** The low beam's cut-off softness (sine of the angle, `wsHeadSoft`) at penumbra 0 and its growth with it: a projector
 * (penumbra ~0.3) cuts within ~0.5 deg, an old halogen reflector (~0.9) over ~1.2 deg. */
const SOFT_MIN = 0.002;
const SOFT_PER_PENUMBRA = 0.021;
/** Where the beam in the air is cut by a wall (`clip`): rays straight ahead and this share of the beam angle to each side. */
const CLIP_SPREAD = 0.75;
/** No wall in the way: the cone's own length and more. */
const NO_CLIP = 1000;
/** Walls in the beam (`clip`): level rays this far apart (rad), as many as the arrays in world-shading.ts hold, this far (m). */
const WALL_RAYS = HEAD_WALL_RAYS;
const WALL_STEP = HEAD_WALL_STEP;
const WALL_REACH = 40;
/** Two rays' hits are one wall when the line between them is within ~25 deg of each hit box's run (`clip`). */
const JOIN_SIN = 0.42;

/** Lights level from which the car gets its full beams: spill + shadowed low beam (a rain / fog day stays under it, `Headlights` `day`). */
export const BEAM_MIN_NEED = 0.4;
/** Lamp glow (head and tail lamp lenses, `CarModel.setLamps`) with the lights on in rain / fog by day. */
const WEATHER_LAMPS = 0.8;

/**
 * How the car's lights run (the game and the car viewer): `need` = `Environment.lightNeed`, `look` its weather. In rain
 * / fog the lights are switched on, not faded in with the dusk: the lamps glow near full (`lamps`, the tail lamps read
 * red against a bright sky) while the light they throw stays at `need`; `day` = a rain / fog day (under `BEAM_MIN_NEED`),
 * `perLamp` / `haze` as `Headlights` takes them. Dry keeps the plain dusk / night lights.
 */
export function carLights(
  need: number,
  look: Pick<WeatherLook, 'rain' | 'fog' | 'visibility' | 'camera'>,
): { lamps: number; day: boolean; perLamp: boolean; haze: number } {
  const weather = look.rain > 0 || !!look.fog;
  const day = weather && need < BEAM_MIN_NEED;
  // (a camera that opens up for a dark day must not blow the lamps up with it)
  const lit = day
    ? WEATHER_LAMPS * Math.min(1, 1.3 / look.camera)
    : WEATHER_LAMPS;
  return {
    lamps: weather ? Math.max(need, lit) : need,
    day,
    perLamp: weather,
    haze: Math.max(
      look.fog ? 1 : 0,
      look.visibility ? Math.min(1, 600 / look.visibility) : 0,
    ),
  };
}

/** Lamp position on a car (`Headlights`): 0.8 of the widest half-track, 0.75 m ahead of the front axle, 0.7 m up. */
export function headlightMount(p: Pick<CarPhysicsDef, 'front' | 'rear'>): {
  x: number;
  y: number;
  z: number;
} {
  return {
    x: (Math.max(p.front.track, p.rear.track) / 2) * 0.8,
    y: 0.7,
    z: p.front.z + 0.75,
  };
}

/**
 * The car's headlights at night (`Environment.night`): a narrow bright low beam (both lamps as one; one from each lamp
 * with `perLamp`, the rain / fog lights), a wide dim spill for the verges and two soft additive cones for the beam seen
 * in rain / fog. Children of the car, so they follow its pitch and roll. One low beam casts shadows on high quality only
 * (one extra shadow pass over what the beam covers; medium / low keep the light and drop the shadow). Created before the
 * first compile: lights are compiled into every lit shader.
 * `day` (lights on in daytime rain / fog): the two low beams only, never shadowed - they show as a glare on the wet road
 * ahead; the spill, the shadow pass and the air cones show nothing in daylight (a cone seen from the side reads as a
 * glowing rod).
 * `haze` (0..1, rain / fog in the air) shows the cones at night: droplets scatter the beam (clear air: no cones).
 */
export class Headlights {
  readonly group = new Group();
  private readonly cones: Mesh[] = [];
  readonly spots: SpotLight[] = [];
  /** Each spot light's lamp (-1 / 1 = x side x the lamp spacing, 0 = centred), aim (m ahead of the lamps) and target height. */
  private readonly aims: { side: number; ahead: number; y: number }[] = [];
  readonly color: Color;
  /** The lamps (car space: x = half their spacing, y, z their face) and one lamp's lens radius, for `sync`. */
  private readonly lamp = { x: 0, y: 0, z: 0, lens: LENS };
  /** The lit units of the +x lamp (car space, mirrored for -x): `moveTo`, one at the lamp until the model's are known. */
  private units: LampUnit[] = [];
  /** The cut-off's softness (`wsHeadSoft`). */
  private readonly soft: number;
  private readonly at = new Vector3();
  private readonly mid = new Vector3();
  /** The car's root and its body's box in the root's own space (`bodyBox`): its own lamps never light it. */
  private readonly car: Object3D;
  private readonly body = new Box3();
  private readonly near: StaticCollider[] = [];
  /** Per wall ray (`clip`): where it hit (world x, z) and the run of the wall it hit (rad, NaN = none). */
  private readonly hits = Array.from({ length: WALL_RAYS }, () => ({
    x: 0,
    z: 0,
    axis: NaN,
  }));
  private readonly beamMat = gpuMaterial(
    new ShaderMaterial({
      uniforms: {
        uTint: { value: new Color() },
        uGain: { value: 1 },
        wsWet: worldUniforms.wsWet,
        // Distance (m) to the first wall along the beam: to the left, straight ahead and to the right (`clip`).
        uClip: { value: new Vector3(NO_CLIP, NO_CLIP, NO_CLIP) },
        uSpread: { value: 0.3 },
      },
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      vertexShader: /* glsl */ `
      varying vec2 vU;
      varying vec3 vN;
      varying vec3 vV;
      varying float vH;
      varying float vAlong;
      varying float vLamp;
      varying float vDist;
      varying vec3 vLocal;
      void main() {
        vU = uv;
        vLocal = position;
        vH = position.y;
        vN = normalize( normalMatrix * normal );
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        vV = normalize( - mv.xyz );
        vDist = length( mv.xyz );
        // The camera's distance from the lamp (m).
        vLamp = length( ( modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz );
        // The view ray against the beam's axis (+Z of the cone after its rotation): 1 = looking down the beam, -1 = into the lamps.
        vAlong = dot( - vV, normalize( ( modelViewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz ) );
        gl_Position = projectionMatrix * mv;
      }`,
      fragmentShader: /* glsl */ `
      varying vec2 vU;
      varying vec3 vN;
      varying vec3 vV;
      varying float vH;
      varying float vAlong;
      varying float vLamp;
      varying float vDist;
      varying vec3 vLocal;
      uniform vec3 uTint;
      uniform float uGain;
      uniform vec4 wsWet;
      uniform vec3 uClip;
      uniform float uSpread;
      void main() {
        float t = 1.0 - vU.y;
        float rim = 1.0 - abs( dot( normalize( vN ), vV ) );
        // Fades in over the first ~12 m: brighter near the lamps, the cones' tops show as a glowing blob over the
        // bonnet from the chase and bonnet cameras.
        float f = exp( - t * 2.0 ) * mix( 0.55 + 0.45 * ( 1.0 - rim ), smoothstep( 0.0, 0.6, 1.0 - rim ), wsWet.x ) * smoothstep( 0.03, 0.45, t ) * 0.55;
        // Only the part above the lamps shows: the lower half would draw bright arcs where the cone meets the road.
        f *= smoothstep( - 0.1, 0.5, vH );
        // Seen from in front (looking into the lamps) the beam is the lamps' glare, not a lit wall of air; close to the
        // camera the cone's surface would show as a hard plane.
        f *= smoothstep( - 0.75, - 0.1, vAlong ) * smoothstep( 1.5, 5.0, vDist );
        // A wall in the way stops the beam: no lit air behind it (it showed as a glowing column over a barrier).
        float side = clamp( atan( vLocal.x, max( vLocal.z, 1e-3 ) ) / uSpread, - 1.0, 1.0 );
        float hit = side < 0.0 ? mix( uClip.y, uClip.x, - side ) : mix( uClip.y, uClip.z, side );
        f *= 1.0 - smoothstep( hit - 1.5, hit, vLocal.z );
        f *= uGain;
        // In the rain the drops show the beam (rain.ts): the lit air is softer, gone at the cone's outline (above) and
        // thin when looking down the beam, or it reads as a solid ball.
        f *= 1.0 - 0.75 * wsWet.x * smoothstep( 0.7, 0.96, vAlong );
        // (and nothing from inside it, the bumper and hood views: its walls drew bright arches over the road)
        f *= 1.0 - wsWet.x * ( 1.0 - smoothstep( 3.0, 5.0, vLamp ) );
        gl_FragColor = vec4( uTint * f, f );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }),
    'beam',
  );

  /** `lamp` = lamp position on the car (x = half the lamp spacing, y height, z the nose), `car` = its root. */
  constructor(
    car: Object3D,
    lamp: { x: number; y: number; z: number },
    quality: QualityName,
    def: CarHeadlightsDef = DEFAULT_HEADLIGHTS,
    /** 0..1 (`Environment.lightNeed`): dusk lights are weaker, so the beam and its air cones fade with it. */
    level = 1,
    {
      day = false,
      perLamp = day,
      haze = 0,
    }: { day?: boolean; perLamp?: boolean; haze?: number } = {},
  ) {
    Object.assign(this.lamp, { x: lamp.x, y: lamp.y, z: lamp.z });
    this.units = [{ ...lamp, w: LENS, h: LENS, round: true }];
    this.soft = SOFT_MIN + SOFT_PER_PENUMBRA * def.penumbra;
    this.color = new Color(def.color);
    this.beamMat.uniforms.uTint.value
      .copy(this.color)
      .lerp(new Color(1, 1, 1), 0.2);
    // The beam shows in the air only where something scatters it (rain, fog): in clear air a real beam is invisible, only
    // what it lands on lights up. Brighter lamps show a stronger beam, old dim ones a faint one; thick fog a little more
    // (more and the cone's top shows as a white dome over the roof from the chase camera).
    this.beamMat.uniforms.uSpread.value = def.angle * CLIP_SPREAD;
    this.beamMat.uniforms.uGain.value =
      Math.min(1.4, 0.4 + 0.6 * def.power) *
      level *
      Math.min(1, haze / FULL_HAZE) *
      (1 + 0.4 * haze * haze);
    const spot = (
      side: number,
      aim: number,
      aimY: number,
      angle: number,
      penumbra: number,
      power: number,
      distance: number,
      shadow: boolean,
    ): void => {
      const l = new SpotLight(this.color, power, distance, angle, penumbra, 2);
      l.position.set(side * lamp.x, lamp.y, lamp.z);
      l.target.position.set(side * lamp.x, aimY, lamp.z + aim);
      if (shadow) {
        l.castShadow = true;
        l.shadow.mapSize.set(2048, 2048);
        // (a wall at the bumper is well inside a metre: it still shades what is behind it)
        l.shadow.camera.near = 0.1;
        l.shadow.camera.far = distance;
        shadowCasterLayers(l.shadow.camera);
        l.shadow.bias = -0.0008;
        l.shadow.normalBias = 0.05;
      }
      this.spots.push(l);
      this.aims.push({ side, ahead: aim, y: aimY });
      this.group.add(l, l.target);
    };
    // Low beam: one per lamp, at the lamp (`perLamp`), one of them casting the shadow (high, night): what it hides the
    // other lamp still lights, the half shadow a real pair of lamps throws, for one shadow pass. Else both lamps as one,
    // centred (one spot light less in every lit shader).
    // Across, a real low beam fades out smoothly to each side of its full core (the sharp edge is the cut-off on top,
    // `wsLowBeam`): the core is the car's (`angle` x (1 - `penumbra`)), its edge fades out EDGE_FADE rad further, so the
    // road shows a wide fan, not a round spotlight.
    const core = def.angle * (1 - def.penumbra);
    const across = def.angle + EDGE_FADE;
    for (const side of perLamp ? [-1, 1] : [0])
      spot(
        side,
        60,
        -0.9,
        day ? def.angle * DAY_ANGLE : across,
        day ? 1 : 1 - core / across,
        (perLamp ? BEAM / 2 : BEAM) * def.power * level * (day ? DAY_BEAM : 1),
        170,
        side !== -1 && quality === 'high' && !day,
      );
    // Wide spill for the verges (night only), centred.
    if (!day)
      spot(
        0,
        35,
        -0.6,
        0.85,
        1,
        BEAM * def.power * def.spill * level,
        90,
        false,
      );
    for (const side of day || haze < MIN_HAZE ? [] : [-1, 1]) {
      const geo = new ConeGeometry(
        CONE_RADIUS * (def.angle / CONE_ANGLE),
        CONE_LENGTH,
        24,
        1,
        true,
      );
      // Apex at the lamp, opening forwards (+Z).
      geo.translate(0, -CONE_LENGTH / 2, 0).rotateX(-Math.PI / 2);
      const cone = new Mesh(geo, this.beamMat);
      cone.position.set(side * lamp.x, lamp.y, lamp.z);
      cone.rotation.x = 0.03;
      cone.renderOrder = 10;
      cone.frustumCulled = false;
      this.cones.push(cone);
      this.group.add(cone);
    }
    this.car = car;
    car.add(this.group);
    this.bodyBox();
  }

  /** The car's body as a box in its root's space (every visible mesh but the lamps' own beams). */
  private bodyBox(): void {
    const car = this.car;
    car.updateWorldMatrix(true, true);
    const toCar = new Matrix4().copy(car.matrixWorld).invert();
    const m = new Matrix4();
    const b = new Box3();
    this.body.makeEmpty();
    car.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.visible || this.group === o.parent) return;
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (!g.boundingBox) return;
      this.body.union(
        b
          .copy(g.boundingBox)
          .applyMatrix4(m.multiplyMatrices(toCar, mesh.matrixWorld)),
      );
    });
  }

  /** Move the beams to the car's own lamps (`CarModel.onHeadlamps`): each low beam and cone at its lamp, the spill between them. */
  moveTo(lamp: {
    x: number;
    y: number;
    z: number;
    lens?: number;
    units?: LampUnit[];
  }): void {
    Object.assign(this.lamp, {
      x: lamp.x,
      y: lamp.y,
      z: lamp.z,
      lens: Math.min(0.2, Math.max(0.04, lamp.lens ?? LENS)),
    });
    // (the model's own lamps are in: its body is loaded)
    this.bodyBox();
    this.units = lamp.units?.length
      ? lamp.units.slice(0, HEAD_UNITS / 2)
      : [
          {
            x: lamp.x,
            y: lamp.y,
            z: lamp.z,
            w: this.lamp.lens,
            h: this.lamp.lens,
            round: true,
          },
        ];
    // The light itself sits a little ahead of the lamps: at their face it would floodlight the car's own bumper lip.
    const z = lamp.z + LIGHT_AHEAD;
    this.spots.forEach((l, i) => {
      const { side, ahead, y } = this.aims[i];
      l.position.set(side * lamp.x, lamp.y, z);
      l.target.position.set(side * lamp.x, y, z + ahead);
    });
    this.cones.forEach((c, i) =>
      c.position.set((i ? 1 : -1) * lamp.x, lamp.y, lamp.z),
    );
  }

  /**
   * Every frame (the lamps move with the car): where the beam's lamps really are, for the near field of the lit shaders
   * (world-shading.ts `wsLowBeam`). The centred low beam and spill stand for both lamps; up close that one point would
   * light a wall as a pinpoint, where the car's own lit units (bowls, projectors, whole lamps) light a patch each, each
   * through its lens.
   */
  sync(): void {
    const g = this.group;
    g.updateWorldMatrix(true, false);
    const { x, y, z, lens } = this.lamp;
    const u = worldUniforms;
    u.wsHeadCentre.value.set(0, y, z + LIGHT_AHEAD).applyMatrix4(g.matrixWorld);
    this.at.set(0, y, z).applyMatrix4(g.matrixWorld);
    u.wsHeadBack.value.copy(this.at).sub(u.wsHeadCentre.value);
    this.at.set(x, y, z + LIGHT_AHEAD).applyMatrix4(g.matrixWorld);
    u.wsHeadSide.value.copy(this.at).sub(u.wsHeadCentre.value);
    u.wsHeadLens.value = lens;
    u.wsHeadSoft.value = this.soft;
    u.wsHeadToCar.value.copy(this.car.matrixWorld).invert();
    if (this.body.isEmpty()) {
      u.wsHeadBodyMin.value.set(1, 1, 1);
      u.wsHeadBodyMax.value.set(-1, -1, -1);
    } else {
      u.wsHeadBodyMin.value.copy(this.body.min);
      u.wsHeadBodyMax.value.copy(this.body.max);
    }
    // Each lit unit, both sides: from the centred light to its face, and its lens.
    const at = u.wsHeadUnit.value as Vector3[];
    const lenses = u.wsHeadUnitLens.value as Vector3[];
    let n = 0;
    for (const side of [1, -1])
      for (const unit of this.units) {
        at[n]
          .set(side * unit.x, unit.y, unit.z)
          .applyMatrix4(g.matrixWorld)
          .sub(u.wsHeadCentre.value);
        lenses[n].set(unit.w, unit.h, unit.round ? 1 : 0);
        n++;
      }
    u.wsHeadUnits.value = n;
  }

  /**
   * Every frame in the game: walls in the beam (barriers, buildings: box colliders at the lamps' height), along WALL_RAYS
   * level rays fanned over the beam and the spill from the lamps' centre. The beam in the air stops at them, and the lit
   * shaders keep the lamps' light off what stands behind them (world-shading.ts `wsLowBeam`): a spot light lights through
   * walls, and only one beam casts a shadow, on High. Under a guard rail's steel (`StaticCollider.band`) the light goes on.
   * `query` = the world's `queryColliders`.
   */
  clip(
    query: (x: number, z: number, r: number, out: StaticCollider[]) => number,
  ): void {
    const g = this.group;
    g.updateWorldMatrix(true, false);
    const { y, z } = this.lamp;
    const o = this.at.set(0, y, z).applyMatrix4(g.matrixWorld);
    const ox = o.x;
    const oy = o.y;
    const oz = o.z;
    const u = worldUniforms;
    u.wsHeadO.value.copy(o);
    // Level forward and the car's +x side.
    const f = this.mid.set(0, 0, 1).transformDirection(g.matrixWorld);
    const fl = Math.hypot(f.x, f.z) || 1;
    const fx = f.x / fl;
    const fz = f.z / fl;
    const r = this.mid.set(1, 0, 0).transformDirection(g.matrixWorld);
    const rl = Math.hypot(r.x, r.z) || 1;
    const rx = r.x / rl;
    const rz = r.z / rl;
    u.wsHeadF.value.set(fx, 0, fz);
    u.wsHeadR.value.set(rx, 0, rz);
    const at = this.mid
      .set(0, y, z + WALL_REACH / 2)
      .applyMatrix4(g.matrixWorld);
    const n = query(at.x, at.z, WALL_REACH / 2 + 8, this.near);
    const inv = u.wsHeadInv.value as number[];
    const top = u.wsHeadTop.value;
    const join = u.wsHeadJoin.value as number[];
    const hits = this.hits;
    for (let k = 0; k < WALL_RAYS; k++) {
      const a = (k - (WALL_RAYS - 1) / 2) * WALL_STEP;
      const dx = fx * Math.cos(a) + rx * Math.sin(a);
      const dz = fz * Math.cos(a) + rz * Math.sin(a);
      let best = WALL_REACH;
      let wall: StaticCollider | undefined;
      for (let i = 0; i < n; i++) {
        const c = this.near[i];
        if (c.kind !== 'box' || c.y > oy + 0.3 || c.y + c.h < oy - 0.5)
          continue;
        const t = rayBox(ox, oz, dx, dz, c);
        if (t < best) {
          best = t;
          wall = c;
        }
      }
      inv[k] = best < WALL_REACH ? 1 / Math.max(best, 0.05) : 0;
      const h = hits[k];
      h.x = ox + dx * best;
      h.z = oz + dz * best;
      if (wall?.band) {
        const [lo, hi, rise] = wall.band;
        const rot = wall.rot ?? 0;
        const up =
          rise *
            ((h.x - wall.x) * Math.cos(rot) - (h.z - wall.z) * Math.sin(rot)) -
          oy;
        top[k].set(hi + up, lo + up);
      } else top[k].set(wall ? wall.y + wall.h - oy : 0, -NO_CLIP);
      // The wall's run (its box's long side), as an angle.
      h.axis = wall
        ? (wall.hx ?? 0) >= (wall.hz ?? 0)
          ? -(wall.rot ?? 0)
          : Math.PI / 2 - (wall.rot ?? 0)
        : NaN;
    }
    // Two neighbouring rays hit one wall when the line between their hits runs along both boxes (a chain of barrier
    // boxes, a building's side), not across from one wall to another.
    for (let k = 0; k < WALL_RAYS - 1; k++) {
      const a = hits[k];
      const b = hits[k + 1];
      const run = Math.atan2(b.z - a.z, b.x - a.x);
      join[k] =
        Math.abs(Math.sin(run - a.axis)) < JOIN_SIN &&
        Math.abs(Math.sin(run - b.axis)) < JOIN_SIN
          ? 1
          : 0;
    }
    // The beam in the air: straight ahead and to each side of it.
    const spread = this.beamMat.uniforms.uSpread.value as number;
    const clip = this.beamMat.uniforms.uClip.value as Vector3;
    for (let k = 0; k < 3; k++) {
      const t = Math.min(
        WALL_RAYS - 1,
        Math.max(0, ((k - 1) * spread) / WALL_STEP + (WALL_RAYS - 1) / 2),
      );
      const i = Math.min(WALL_RAYS - 2, Math.floor(t));
      const w = inv[i] + (inv[i + 1] - inv[i]) * (t - i);
      clip.setComponent(k, w > 0 ? 1 / w : NO_CLIP);
    }
  }

  dispose(): void {
    for (const c of this.cones) c.geometry.dispose();
    this.beamMat.dispose();
    for (const s of this.spots) s.shadow.map?.dispose();
    this.group.removeFromParent();
  }
}

/** Distance along a level ray (origin x, z, unit direction) to a box collider's sides (XZ), or NO_CLIP. */
function rayBox(
  x: number,
  z: number,
  dx: number,
  dz: number,
  c: StaticCollider,
): number {
  // Into the box frame (the inverse of its yaw), as the car's contacts do.
  const cs = Math.cos(c.rot ?? 0);
  const sn = Math.sin(c.rot ?? 0);
  const px = (x - c.x) * cs - (z - c.z) * sn;
  const pz = (x - c.x) * sn + (z - c.z) * cs;
  const vx = dx * cs - dz * sn;
  const vz = dx * sn + dz * cs;
  const hx = c.hx ?? 0;
  const hz = c.hz ?? 0;
  let t0 = 0;
  let t1 = NO_CLIP;
  for (const [p, v, h] of [
    [px, vx, hx],
    [pz, vz, hz],
  ]) {
    if (Math.abs(v) < 1e-9) {
      if (Math.abs(p) > h) return NO_CLIP;
      continue;
    }
    let a = (-h - p) / v;
    let b = (h - p) / v;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return NO_CLIP;
  }
  return t0;
}

/** Luminous intensity of the tail lamps' red spill (scene units): the running lights, and the brake pedal fully down. */
const TAIL_IDLE = 0.5;
const TAIL_BRAKE = 6;

/** Where the red spill starts (`TailLight`): centred, 0.55 m above the road (the car's origin is its centre of mass), just behind the bumper (the rear overhang is ~0.38 of the wheelbase). */
export function tailLightMount(
  p: Pick<CarPhysicsDef, 'front' | 'rear' | 'comHeight'>,
): { x: number; y: number; z: number } {
  return {
    x: 0,
    y: 0.55 - p.comHeight,
    z: p.rear.z - 0.38 * (p.front.z - p.rear.z) - 0.15,
  };
}

/** How far back (m) and down the tail spill aims from its lamp: the red pool lies on the road just behind the bumper. */
const TAIL_AIM_BACK = 1.2;
const TAIL_AIM_DOWN = 0.9;

/**
 * The tail lamps' red spill at night: one dim red spot light behind each tail lamp, aimed back and down, so it tints the
 * road behind the car under each lamp (not the car's own rear), brighter with the brake. Starts at `at` +- `spacing` (from
 * the physics) and moves to the model's own tail lamps (`moveTo`, `CarModel.onTaillamps`). A child of the car; like the
 * headlights it exists from the first compile (lights are compiled into every lit shader), so it is created only when the
 * lights are on, and not on a rain / fog day (nothing to light there).
 */
export class TailLight {
  private readonly lights: SpotLight[] = [];
  private brake = 0;
  /** Just behind the bumper (car space z, `at`). */
  private readonly rearZ: number;

  /** `level` = 0..1 lights level (`Environment.lightNeed`). */
  constructor(
    car: Object3D,
    at: { x: number; y: number; z: number },
    private level: number,
    spacing: number,
  ) {
    this.rearZ = at.z;
    for (let i = 0; i < 2; i++) {
      const light = new SpotLight(0xff1408, 0, 5, 0.85, 1, 2);
      car.add(light, light.target);
      this.lights.push(light);
    }
    this.moveTo({ x: spacing, y: at.y, z: at.z });
    this.apply();
  }

  /**
   * To the car's tail lamps: x = half their spacing, y their height, z their rearmost face (car space). Never in front of
   * the bumper: over a bumper that sticks out past the lamps the spot burned a bright patch on its ledge.
   */
  moveTo(at: { x: number; y: number; z: number }): void {
    const z = Math.min(at.z, this.rearZ);
    this.lights.forEach((l, i) => {
      const x = (i ? 1 : -1) * at.x;
      l.position.set(x, at.y, z);
      l.target.position.set(x, at.y - TAIL_AIM_DOWN, z - TAIL_AIM_BACK);
    });
  }

  /** 0..1 lights level; 0 = off (the light stays in the scene, so no shader recompiles). */
  setLevel(level: number): void {
    this.level = level;
    this.apply();
  }

  /** 0 = running lights, 1 = brake pedal fully down. */
  setBrake(brake: number): void {
    this.brake = brake;
    this.apply();
  }

  private apply(): void {
    const intensity =
      (this.level * (TAIL_IDLE + (TAIL_BRAKE - TAIL_IDLE) * this.brake)) /
      this.lights.length;
    for (const l of this.lights) l.intensity = intensity;
  }

  dispose(): void {
    for (const l of this.lights) {
      l.removeFromParent();
      l.target.removeFromParent();
    }
  }
}
