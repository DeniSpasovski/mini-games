import { isMutedByUrl } from '../../../shared/mute-param';
import { readUrlState, writeUrlState } from '../../../shared/url-state';
import { paramOneOf } from '../../../shared/url-params';
import type { PanelSection } from '../../../shared/debug-panel';
import type { CarDef } from '../cars/shared/types';
import { CarAudio, type CarSoundFrame } from '../game/audio';
import { CAMERA_MODES } from '../game/camera-rig';
import type { SoundEvents } from '../game/event-audio';
import { AMBIENCES, type AmbienceKind } from '../game/scene-audio';
import { SURFACES, type SurfaceId } from '../physics/surfaces';

/**
 * Car viewer "Sound" section: drives a CarAudio for the shown car without driving it (rpm, throttle / pedal, gear,
 * speed, slide + surface, lock-up, brake, rough road, a bank beside the car, trees, impact, listener, tunnel, rain / wet road). Silent until "Sound on" (the click is the gesture);
 * `?mute=1` starts it muted. State is mirrored in the URL (`s*` params).
 */
const DEFAULTS = {
  srpm: 0,
  sthr: 0.6,
  sgear: 3,
  sspd: 0,
  sslide: 0,
  sspin: 0,
  ssrf: 'gravel',
  slock: false,
  sbrk: 0,
  srough: 0,
  sbank: 0,
  sforest: 0,
  slis: 'chase',
  stun: false,
  srain: 0,
  swet: 0,
  svol: 0.5,
  samb: 'none',
  scrowd: 0,
  sgrav: true,
  sscrape: 0,
};
const BACKGROUNDS = ['none', ...AMBIENCES];
const SURFACE_IDS = Object.keys(SURFACES);

export class SoundDebug {
  private readonly st = readUrlState(DEFAULTS);
  private audio?: CarAudio;
  private on = false;
  private pedal = true;
  private hold = false;
  private sweep = 0;
  private impact = 0;
  private events: SoundEvents = {};
  private sweepT = 0;
  /** Simulated suspension travel per wheel (rough road). */
  private readonly comp = [0.08, 0.08, 0.08, 0.08];
  /** The CarAudio was built with its rain / wet-hiss nodes. */
  private wetBuilt = false;
  private rpmCtl;
  private info;

  constructor(
    section: PanelSection,
    private car: CarDef,
  ) {
    const st = this.st;
    st.ssrf = paramOneOf(st.ssrf, SURFACE_IDS, DEFAULTS.ssrf);
    st.slis = paramOneOf(st.slis, CAMERA_MODES, DEFAULTS.slis);
    st.samb = paramOneOf(st.samb, BACKGROUNDS, DEFAULTS.samb);
    const sync = () => writeUrlState(st, DEFAULTS);
    const e = car.physics.engine;
    if (st.srpm <= 0) st.srpm = e.idleRpm;
    section.checkbox('Sound on (starts on this click)', false, (v) => {
      this.on = v;
      this.ensure();
      this.audio?.setPaused(!v);
    });
    section.slider('Volume', st.svol, { min: 0, max: 1, step: 0.01 }, (v) => {
      st.svol = v;
      this.audio?.setVolume(v);
      sync();
    });
    section.checkbox('Muted', isMutedByUrl(), (v) => {
      this.ensure();
      if (this.audio && this.audio.muted !== v) this.audio.toggleMute();
    });
    this.rpmCtl = section.slider(
      'RPM',
      st.srpm,
      { min: 500, max: 11000, step: 50 },
      (v) => {
        st.srpm = v;
        sync();
      },
    );
    section.checkbox('Pedal down (off = lift-off pops)', true, (v) => {
      this.pedal = v;
    });
    section.slider('Throttle', st.sthr, { min: 0, max: 1, step: 0.01 }, (v) => {
      st.sthr = v;
      sync();
    });
    const gears = car.physics.gearbox.ratios.length;
    section.select(
      'Gear',
      String(st.sgear),
      [
        { value: '0', label: 'N' },
        ...Array.from({ length: gears }, (_, i) => ({
          value: String(i + 1),
          label: String(i + 1),
        })),
      ],
      (v) => {
        st.sgear = Number(v);
        sync();
      },
    );
    section.note('A gear change plays the shift sound.');
    section.slider(
      'Speed m/s',
      st.sspd,
      { min: 0, max: 60, step: 0.5 },
      (v) => {
        st.sspd = v;
        sync();
      },
    );
    section.slider(
      'Slide m/s',
      st.sslide,
      { min: 0, max: 14, step: 0.1 },
      (v) => {
        st.sslide = v;
        sync();
      },
    );
    section.slider(
      'Wheelspin m/s',
      st.sspin,
      { min: 0, max: 20, step: 0.5 },
      (v) => {
        st.sspin = v;
        sync();
      },
    );
    section.select('Surface', st.ssrf, SURFACE_IDS, (v) => {
      st.ssrf = v;
      sync();
    });
    section.checkbox('Wheels locked (braking)', st.slock, (v) => {
      st.slock = v;
      sync();
    });
    section.slider('Brake', st.sbrk, { min: 0, max: 1, step: 0.01 }, (v) => {
      st.sbrk = v;
      sync();
    });
    section.slider(
      'Rough road',
      st.srough,
      { min: 0, max: 1, step: 0.01 },
      (v) => {
        st.srough = v;
        sync();
      },
    );
    section.slider(
      'Bank on the left m (0 = open)',
      st.sbank,
      { min: 0, max: 20, step: 0.5 },
      (v) => {
        st.sbank = v;
        sync();
      },
    );
    section.slider(
      'Trees around',
      st.sforest,
      { min: 0, max: 1, step: 0.01 },
      (v) => {
        st.sforest = v;
        sync();
      },
    );
    section.select('Listener', st.slis, CAMERA_MODES, (v) => {
      st.slis = v;
      sync();
    });
    section.checkbox('In a tunnel', st.stun, (v) => {
      st.stun = v;
      sync();
    });
    section.note('Recorded sounds (the surroundings):');
    section.select('Background', st.samb, BACKGROUNDS, (v) => {
      st.samb = v;
      sync();
    });
    section.slider(
      'Spectators',
      st.scrowd,
      { min: 0, max: 1, step: 0.01 },
      (v) => {
        st.scrowd = v;
        sync();
      },
    );
    section.checkbox('Recorded tyres', st.sgrav, (v) => {
      st.sgrav = v;
      sync();
    });
    section.slider(
      'Scrape m/s',
      st.sscrape,
      { min: 0, max: 40, step: 1 },
      (v) => {
        st.sscrape = v;
        sync();
      },
    );
    const event = (e: SoundEvents) => () => (this.events = e);
    section.buttons([
      ['Beep', event({ beep: 'count' })],
      ['GO', event({ beep: 'go' })],
      ['Split', event({ beep: 'split' })],
      ['Finish', event({ beep: 'finish' })],
      ['Splash', event({ splash: 1 })],
      ['Wiper', event({ wipe: 1.1 })],
    ]);
    section.buttons([
      ['Hit post', event({ knocked: ['post'] })],
      ['Hit sign', event({ knocked: ['board'] })],
      ['Hit drum', event({ knocked: ['drum'] })],
      ['Light crash', () => (this.impact = 6000)],
    ]);
    // CarAudio builds the rain nodes only when it starts wet: going from dry to wet rebuilds it.
    const weather = () => {
      if (this.audio && !this.wetBuilt && (st.srain > 0 || st.swet > 0))
        this.rebuild();
      sync();
    };
    section.slider(
      'Rain mm/h',
      st.srain,
      { min: 0, max: 30, step: 0.5 },
      (v) => {
        st.srain = v;
        weather();
      },
    );
    section.slider('Wet road', st.swet, { min: 0, max: 1, step: 0.01 }, (v) => {
      st.swet = v;
      weather();
    });
    const [rev] = section.buttons([
      ['Hold to rev', () => {}],
      [
        'Sweep',
        () => {
          this.sweep = 1;
          this.sweepT = 0;
        },
      ],
      ['Impact', () => (this.impact = 15000)],
    ]);
    rev.addEventListener('pointerdown', () => (this.hold = true));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel'])
      rev.addEventListener(ev, () => (this.hold = false));
    section.note(
      'Speed drives wind, rolling and gear whine; Sweep revs idle - redline - idle.',
    );
    this.info = section.info();
  }

  /** The viewer switched cars: the new car's CarSoundDef. */
  setCar(car: CarDef): void {
    this.car = car;
    if (!this.audio) return;
    this.rebuild();
    const e = car.physics.engine;
    this.st.srpm = Math.min(Math.max(this.st.srpm, e.idleRpm), e.redlineRpm);
    this.rpmCtl.set(this.st.srpm);
  }

  private rebuild(): void {
    this.audio?.dispose();
    this.audio = undefined;
    this.ensure();
  }

  private ensure(): void {
    if (this.audio) return;
    const { srain, swet } = this.st;
    this.wetBuilt = srain > 0 || swet > 0;
    this.audio = new CarAudio(this.car, { rain: srain, wet: swet });
    this.audio.setVolume(this.st.svol);
    this.audio.setPaused(!this.on);
  }

  onFrame(dt: number): void {
    const a = this.audio;
    if (!a || !this.on) return;
    const e = this.car.physics.engine;
    const st = this.st;
    let rpm = st.srpm;
    let pedal = this.pedal;
    if (this.sweep) {
      this.sweepT += dt / 3;
      const k = this.sweepT < 1 ? this.sweepT : 2 - this.sweepT;
      rpm = e.idleRpm + (e.redlineRpm - e.idleRpm) * Math.max(0, k);
      pedal = this.sweepT < 1;
      if (this.sweepT >= 2) this.sweep = 0;
    } else if (this.hold) {
      rpm = e.redlineRpm * 0.97;
      pedal = true;
    }
    const surface = st.ssrf as SurfaceId;
    const thr = pedal ? st.sthr : 0;
    // Rough road: each wheel's travel jolts at random (suspension knocks, rattle, uneven roll), now and then onto the bump stop.
    const wheels = this.comp.map((c, i) => {
      const jolt =
        st.srough > 0 && Math.random() < dt * 6 * st.srough
          ? (Math.random() - 0.3) * 0.06 * st.srough
          : 0;
      const next = Math.min(
        0.2,
        Math.max(0, c + (0.08 - c) * Math.min(1, dt * 8) + jolt),
      );
      this.comp[i] = next;
      return {
        left: i % 2 === 0,
        contact: true,
        surface,
        slide: i < 2 ? st.sslide * 0.6 : st.sslide,
        spin: st.sspin,
        compression: next,
        bumpStop: Math.max(0, next - 0.17),
      };
    });
    const frame: CarSoundFrame = {
      rpm,
      throttle: thr,
      pedal: pedal ? Math.max(thr, 0.2) : 0,
      gear: st.sgear,
      speed: st.sspd,
      wheelHz: st.sspd / (2 * Math.PI * this.car.physics.wheelRadius),
      slide: st.sslide,
      loose: SURFACES[surface].loose,
      impact: this.impact,
      surfaces: { [surface]: 1 },
      lock: st.slock ? 0.5 : 0,
      wheels,
      brake: st.sbrk,
      walls: { left: st.sbank > 0 ? st.sbank : Infinity, right: Infinity },
      forest: st.sforest,
      scene: {
        ambience: st.samb === 'none' ? undefined : (st.samb as AmbienceKind),
        crowd: { left: st.scrowd, right: st.scrowd },
        tyres: st.sgrav,
      },
      events: {
        ...this.events,
        scrape: st.sscrape > 0 || this.impact > 0 ? st.sscrape : undefined,
      },
    };
    this.impact = 0;
    this.events = {};
    a.setListener(st.slis as (typeof CAMERA_MODES)[number]);
    a.setWeather(st.srain, st.swet);
    a.update(frame);
    a.setEnclosure(
      st.stun ? { enclosure: 1, wallL: 3, wallR: 3, length: 80 } : undefined,
      st.sspd,
    );
    this.info({
      rpm: Math.round(rpm),
      context: a.state,
      engine: a.engineMode,
    });
  }
}
