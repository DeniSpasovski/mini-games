import {
  AdditiveBlending,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  type Object3D,
  ShaderMaterial,
  SpotLight,
  Vector3,
} from 'three';
import { worldUniforms } from '../engine/world-shading';
import type { QualityName } from '../engine/quality';
import type { CarHeadlightsDef } from '../cars/shared/types';
import type { CarPhysicsDef } from '../physics/types';
import type { WeatherLook } from '../weather';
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
/** Visible beam length (m) and the cone's radius at its far end. */
const CONE_LENGTH = 28;
const CONE_RADIUS = 5.5;
/** How far ahead of the lamp faces the spot lights sit (m), see `Headlights.moveTo`. */
const LIGHT_AHEAD = 0.35;
/** The default beam angle the cone radius is made for. */
const CONE_ANGLE = 0.42;
/** A lamp's lit face as a disc (m radius) until the model's own lamps are known (`moveTo`). */
const LENS = 0.08;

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
  look: Pick<WeatherLook, 'rain' | 'fog' | 'visibility'>,
): { lamps: number; day: boolean; perLamp: boolean; haze: number } {
  const weather = look.rain > 0 || !!look.fog;
  return {
    lamps: weather ? Math.max(need, WEATHER_LAMPS) : need,
    day: weather && need < BEAM_MIN_NEED,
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
 * in the air. Children of the car, so they follow its pitch and roll. One low beam casts shadows on high quality only
 * (one extra shadow pass over what the beam covers; medium / low keep the light and drop the shadow). Created before the
 * first compile: lights are compiled into every lit shader.
 * `day` (lights on in daytime rain / fog): the two low beams only, never shadowed - they show as a glare on the wet road
 * ahead; the spill, the shadow pass and the air cones show nothing in daylight (a cone seen from the side reads as a
 * glowing rod).
 * `haze` (0..1, rain / fog in the air) brightens the cones at night: droplets scatter the beam.
 */
export class Headlights {
  readonly group = new Group();
  private readonly cones: Mesh[] = [];
  private readonly spots: SpotLight[] = [];
  /** Each spot light's lamp (-1 / 1 = x side x the lamp spacing, 0 = centred), aim (m ahead of the lamps) and target height. */
  private readonly aims: { side: number; ahead: number; y: number }[] = [];
  readonly color: Color;
  /** The lamps (car space: x = half their spacing, y, z their face) and one lamp's lens radius, for `sync`. */
  private readonly lamp = { x: 0, y: 0, z: 0, lens: LENS };
  private readonly at = new Vector3();
  private readonly beamMat = new ShaderMaterial({
    uniforms: { uTint: { value: new Color() }, uGain: { value: 1 } },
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
      varying float vDist;
      void main() {
        vU = uv;
        vH = position.y;
        vN = normalize( normalMatrix * normal );
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        vV = normalize( - mv.xyz );
        vDist = length( mv.xyz );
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
      varying float vDist;
      uniform vec3 uTint;
      uniform float uGain;
      void main() {
        float t = 1.0 - vU.y;
        float rim = 1.0 - abs( dot( normalize( vN ), vV ) );
        // Fades in over the first ~12 m: brighter near the lamps, the cones' tops show as a glowing blob over the
        // bonnet from the chase and bonnet cameras.
        float f = exp( - t * 2.0 ) * ( 0.55 + 0.45 * ( 1.0 - rim ) ) * smoothstep( 0.03, 0.45, t ) * 0.55;
        // Only the part above the lamps shows: the lower half would draw bright arcs where the cone meets the road.
        f *= smoothstep( - 0.1, 0.5, vH );
        // Seen from in front (looking into the lamps) the beam is the lamps' glare, not a lit wall of air; close to the
        // camera the cone's surface would show as a hard plane.
        f *= smoothstep( - 0.75, - 0.1, vAlong ) * smoothstep( 1.5, 5.0, vDist );
        f *= uGain;
        gl_FragColor = vec4( uTint * f, f );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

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
    this.color = new Color(def.color);
    this.beamMat.uniforms.uTint.value
      .copy(this.color)
      .lerp(new Color(1, 1, 1), 0.2);
    // Brighter lamps show a stronger beam in the air, old dim ones a faint one; rain and fog light it up a little (more
    // and the cone's top shows as a white dome over the roof from the chase camera).
    this.beamMat.uniforms.uGain.value =
      Math.min(1.4, 0.4 + 0.6 * def.power) * level * (1 + 0.4 * haze * haze);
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
        l.shadow.camera.near = 1;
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
    for (const side of perLamp ? [-1, 1] : [0])
      spot(
        side,
        60,
        -0.9,
        def.angle * (day ? DAY_ANGLE : 1),
        day ? 1 : def.penumbra,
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
    for (const side of day ? [] : [-1, 1]) {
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
    car.add(this.group);
  }

  /** Move the beams to the car's own lamps (`CarModel.onHeadlamps`): each low beam and cone at its lamp, the spill between them. */
  moveTo(lamp: { x: number; y: number; z: number; lens?: number }): void {
    Object.assign(this.lamp, {
      x: lamp.x,
      y: lamp.y,
      z: lamp.z,
      lens: Math.min(0.2, Math.max(0.04, lamp.lens ?? LENS)),
    });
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
   * light a wall as a pinpoint, where the real pair lights two soft patches at the lamps' spacing, each from a lens.
   */
  sync(): void {
    const g = this.group;
    g.updateWorldMatrix(true, false);
    const { x, y, z, lens } = this.lamp;
    const u = worldUniforms;
    u.wsHeadCentre.value.set(0, y, z + LIGHT_AHEAD).applyMatrix4(g.matrixWorld);
    this.at.set(x, y, z + LIGHT_AHEAD).applyMatrix4(g.matrixWorld);
    u.wsHeadSide.value.copy(this.at).sub(u.wsHeadCentre.value);
    u.wsHeadLens.value = lens;
  }

  dispose(): void {
    for (const c of this.cones) c.geometry.dispose();
    this.beamMat.dispose();
    for (const s of this.spots) s.shadow.map?.dispose();
    this.group.removeFromParent();
  }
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

  /** `level` = 0..1 lights level (`Environment.lightNeed`). */
  constructor(
    car: Object3D,
    at: { x: number; y: number; z: number },
    private level: number,
    spacing: number,
  ) {
    for (let i = 0; i < 2; i++) {
      const light = new SpotLight(0xff1408, 0, 5, 0.85, 1, 2);
      car.add(light, light.target);
      this.lights.push(light);
    }
    this.moveTo({ x: spacing, y: at.y, z: at.z });
    this.apply();
  }

  /** To the car's tail lamps: x = half their spacing, y their height, z their rearmost face (car space). */
  moveTo(at: { x: number; y: number; z: number }): void {
    this.lights.forEach((l, i) => {
      const x = (i ? 1 : -1) * at.x;
      l.position.set(x, at.y, at.z);
      l.target.position.set(x, at.y - TAIL_AIM_DOWN, at.z - TAIL_AIM_BACK);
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
