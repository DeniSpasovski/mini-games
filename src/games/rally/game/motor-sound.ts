import type { CarSoundDef, MotorSoundDef } from '../cars/shared/types';

/**
 * Electric drive tone (DOM-free, game/audio.ts plays it): everything whines at a fixed number of cycles per motor turn, so
 * the pitch is the road speed. The magnets pull the stator round 6 x pole pairs times a turn (and twice that), the
 * reduction gear hums at its tooth rate, and a low rumble of the shaft sits under both. Loud with torque, driving or
 * recovering; coasting leaves mostly the gear.
 */

export interface Tone {
  hz: number;
  /** Oscillator gain (the combustion engines run at ~0.12 - 0.25). */
  gain: number;
}

/** Below this the tones fade in (Hz), above `FADE_OUT` they are gone: the ear and the body panels do that. */
const FADE_IN = 90;
const FADE_OUT = 11000;

/** The tones at a motor speed; `drive` = throttle 0..1, `recover` = how far the pedal is up 0..1. */
export function motorTones(
  m: MotorSoundDef,
  rpm: number,
  drive: number,
  recover: number,
): Tone[] {
  const turns = Math.abs(rpm) / 60;
  // Recovery is a fraction of full torque: audible, never as loud as flat out.
  const torque = Math.max(drive, 0.35 * recover);
  const tone = (order: number, coast: number, load: number): Tone => {
    const hz = turns * order;
    const band =
      Math.min(1, hz / FADE_IN) * Math.max(0, 1 - (hz / FADE_OUT) ** 2);
    return { hz, gain: m.level * band * (coast + load * torque) };
  };
  return [
    tone(m.polePairs, 0.004, 0.02),
    tone(6 * m.polePairs, 0.002, 0.03),
    tone(12 * m.polePairs, 0, 0.012),
    tone(m.pinionTeeth, 0.008, 0.018),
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
