import { Color } from 'three';
import { SURFACES, type SurfaceId } from '../physics/surfaces';
import type { Vehicle } from '../physics/vehicle';

/**
 * Dust building up on the tyres over a run: not per impact, a few steps worked out from how far the car has driven on
 * loose ground (gravel, more off the road: grass, dirt, mud, snow; more while sliding). A long stretch of tarmac wipes
 * some of it off again. The colour is the mix of the surfaces' dust colours, weighted by how much each one added.
 * `CarModel.setTyreDust` shows the step (only when it changes: no per-frame work on the GPU side).
 */

/** Dust shown at each step (0 = clean). */
export const TYRE_DUST_LEVELS = [0, 0.4, 0.65, 0.9];
/** Loose-ground metres (averaged over the wheels) to reach each step. */
const STEP_AT = [0, 250, 1500, 4000];
/** Off the road: dust counts this many times over. */
const OFF_ROAD: Partial<Record<SurfaceId, number>> = {
  grass: 3,
  dirt: 3,
  plough: 4,
  mud: 4,
  snow: 2,
};
/** Dust colour of clean tyres' first dust (until the run has mixed in its own surfaces): gravel. */
const FIRST_DUST = SURFACES.gravel.dustColor;
/** Tarmac wipes dust off at this share of the distance. */
const WIPE = 0.08;
/** Body dirt (`bodyDirt`): loose-ground metres to the e-fold; road grime alone reaches GRIME after many km. */
const BODY_AT = 1800;
const GRIME = 0.18;
const GRIME_AT = 3000;
/**
 * Paint wear (`wear`): a rally car starts a stage with some (WEAR_BASE: chips from earlier events), then the gravel adds
 * to it over loose-ground metres (WEAR_AT the e-fold); tarmac never takes it away.
 */
const WEAR_BASE = 0.3;
const WEAR_AT = 6000;
/** Road grime (tarmac): a grey-brown film. */
const GRIME_COLOR = new Color(0x4d463f);

/** How quickly `dusting` follows the ground (s). */
const DUSTING_S = 1.5;

export class TyreDust {
  /** Loose-ground metres so far (wiped down on tarmac). */
  amount = 0;
  step = 0;
  /** Linear colour of the dust on the tyres. */
  readonly color = new Color(FIRST_DUST);
  /** Loose-ground metres so far, never wiped (paint wear). */
  worn = 0;
  /** Metres driven on any ground (road grime on the body). */
  driven = 0;
  /** Linear colour of the dirt on the body (`bodyDirt`). */
  readonly bodyColor = new Color();
  /** Loose-ground metres a second, over the last second or two: the dust the car raises now (the wipers run on it). */
  dusting = 0;
  private weight = 0;
  private readonly c = new Color();

  reset(): void {
    this.amount = 0;
    this.worn = 0;
    this.driven = 0;
    this.weight = 0;
    this.dusting = 0;
    this.step = 0;
    this.color.setHex(FIRST_DUST);
  }

  /** Once per simulation frame; true when the step changed. */
  update(dt: number, v: Vehicle): boolean {
    const n = v.wheels.length;
    this.driven += Math.abs(v.speed) * dt;
    const was = this.worn;
    for (const w of v.wheels) {
      if (!w.contact) continue;
      const d = (Math.abs(v.speed) * dt) / n;
      if (d <= 0) continue;
      const s = w.surface;
      const slide = Math.min(1, Math.max(0, (w.slideSpeed - 1) / 6));
      const gain = d * s.loose * (OFF_ROAD[s.id] ?? 1) * (1 + slide);
      if (gain > 0) {
        this.amount += gain;
        this.worn += gain;
        // Colour: running mix, recent ground counting as much as the old (the newest dust sits on top).
        this.weight = Math.min(this.weight + gain, 400);
        this.color.lerp(this.c.setHex(s.dustColor), gain / this.weight);
      } else this.amount = Math.max(0, this.amount - d * WIPE);
    }
    if (dt > 0)
      this.dusting +=
        ((this.worn - was) / dt - this.dusting) * Math.min(1, dt / DUSTING_S);
    let step = 0;
    for (let i = 0; i < STEP_AT.length; i++)
      if (this.amount >= STEP_AT[i]) step = i;
    if (step === this.step) return false;
    this.step = step;
    return true;
  }

  get level(): number {
    return TYRE_DUST_LEVELS[this.step];
  }

  /** Paint wear, WEAR_BASE..1 (engine/world-shading.ts `setCarDirt`: dulled gloss, stone chips, scuffs). */
  get wear(): number {
    return WEAR_BASE + (1 - WEAR_BASE) * (1 - Math.exp(-this.worn / WEAR_AT));
  }

  /**
   * How dirty the body is, 0..1 (engine/world-shading.ts `setCarDirt`): grows smoothly with the loose ground (not in
   * the tyres' steps), plus a light road grime from the distance alone; `bodyColor` the mix of the two.
   */
  get bodyDirt(): number {
    const dust = 1 - Math.exp(-this.amount / BODY_AT);
    const grime = GRIME * (1 - Math.exp(-this.driven / GRIME_AT));
    this.bodyColor
      .copy(GRIME_COLOR)
      .lerp(this.color, Math.min(1, dust / Math.max(grime + dust, 1e-6)));
    return Math.max(dust, grime);
  }
}
