import type { CarSoundDef, MotorSoundDef } from '../cars/shared/types';
import { regenTorque, sampleTorque } from '../physics/drivetrain';
import type { EngineDef } from '../physics/types';

/**
 * Electric drive tone (DOM-free, game/audio.ts plays it): everything whines at a fixed number of cycles per motor turn, so
 * the pitch is the road speed. The magnets pull the stator round 6 x pole pairs times a turn (the lead whine, with a softer
 * one at half its pitch), each gear stage hums at its tooth rate, and the hum of the motor current (and half of it) sits
 * under them. As loud as the motors work (`motorLoad()`).
 */

export interface Tone {
  hz: number;
  /** Oscillator gain (the combustion engines run at ~0.12 - 0.25). */
  gain: number;
}

/**
 * What the body lets through, [Hz, gain]: it rings around 1 kHz and again at 3.5 - 5 kHz, every tone dips between the two.
 * Outside the car the whine carries to ~10 kHz; the cabin's own filter dulls it on board.
 */
const BODY: [number, number][] = [
  [0, 0],
  [90, 1],
  [1300, 1],
  [2300, 0.35],
  [3500, 0.9],
  [4800, 0.8],
  [7000, 0.6],
  [9500, 0.35],
  [12000, 0],
];

function body(hz: number): number {
  const i = BODY.findIndex(([f]) => f > hz);
  if (i < 0) return 0;
  const [f0, g0] = BODY[i - 1];
  const [f1, g1] = BODY[i];
  return g0 + ((g1 - g0) * (hz - f0)) / (f1 - f0);
}

/**
 * How hard the motors work (0..1), driving or recovering: the share of their peak torque or of their peak power, whichever is
 * larger. Full throttle is loud from launch to top speed, recovery is weak in both.
 */
export function motorLoad(
  eng: EngineDef,
  rpm: number,
  throttle: number,
): number {
  let peakTorque = 0;
  let peakPower = 0;
  for (const [r, t] of eng.torqueCurve) {
    peakTorque = Math.max(peakTorque, t);
    peakPower = Math.max(peakPower, t * r);
  }
  const speed = Math.abs(rpm);
  const recover = eng.electric ? regenTorque(eng.electric, speed) : 0;
  const torque = Math.abs(
    sampleTorque(eng, speed) * throttle - recover * (1 - throttle),
  );
  return Math.min(
    1,
    Math.max(torque / peakTorque, (torque * speed) / peakPower),
  );
}

/** The tones at a motor speed; `load` = `motorLoad()`. */
export function motorTones(
  m: MotorSoundDef,
  rpm: number,
  load: number,
): Tone[] {
  const turns = Math.abs(rpm) / 60;
  const tone = (order: number, coast: number, full: number): Tone => {
    const hz = turns * order;
    return { hz, gain: m.level * body(hz) * (coast + full * load) };
  };
  const [output, input] = m.gears;
  return [
    tone(m.polePairs / 2, 0.001, 0.014),
    tone(m.polePairs, 0.001, 0.008),
    tone(6 * m.polePairs, 0.001, 0.035),
    tone(3 * m.polePairs, 0.001, 0.022),
    tone(12 * m.polePairs, 0, 0.01),
    tone(output, 0.002, 0.028),
    tone(input, 0.001, 0.011),
    tone(2 * input, 0, 0.014),
  ];
}

/** A car sound with only an electric drive: no exhaust, intake, pops or gear changes. */
export function electricSound(
  motor: MotorSoundDef,
  cabin: CarSoundDef['cabin'],
): CarSoundDef {
  return {
    motor,
    cabin,
    layout: 'i4',
    displacement: 2,
    exhaust: 0,
    intake: 0,
    pops: 0,
    gearWhine: 0,
    gearbox: 'manual',
    cam: 0,
    pipes: { header: 0.5, tail: 2, layout: 'single', muffler: 1, exit: 'rear' },
    rearEngine: true,
  };
}
