import { tempLevel, type TempWindow } from '../physics/tyre-temp';

/**
 * HUD tyre temperatures: four translucent tyres in a top-down car (left of the gear / speed in the dash), white
 * (cold) -> mint / green / lime (in the window) -> yellow -> red (overheated), plus the air / track temperature. A thin disc mark
 * beside each tyre shows the brake: white cold, green biting, yellow fading, red at the fade floor. Styles in hud.css
 * (`.hud-tyres`). Only touches the DOM when a colour bucket, the steering or a number changes; colours and numbers
 * at most `COLOUR_HZ` times a second (every DOM change repaints the gauge on the GPU, in the WebGL frame's way).
 */

/** Colour / number refreshes per second (temperatures move slowly; the steering follows every frame). */
const COLOUR_HZ = 10;
/** °C the tread surface must run over the core before the outline shows it. */
const SURFACE_OUTLINE_GAP = 10;

type Rgb = readonly [number, number, number];
const WHITE: Rgb = [238, 240, 242];
/** The window runs mint (just in) -> green (middle) -> lime (top), so a straight cooling the tyres shows. */
const MINT: Rgb = [70, 205, 165];
const GREEN: Rgb = [61, 220, 106];
const LIME: Rgb = [150, 226, 70];
const YELLOW: Rgb = [255, 208, 64];
const RED: Rgb = [255, 58, 42];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

/** Colour for a `tempLevel` (0 stone cold, 1-2 the window, 3 cooked). */
export function tyreColor(level: number): Rgb {
  // Eased: tyres stay white while clearly cold, then turn green as they reach the window.
  if (level <= 1) return mix(WHITE, MINT, Math.max(0, level) ** 2);
  if (level <= 1.5) return mix(MINT, GREEN, (level - 1) / 0.5);
  if (level <= 2) return mix(GREEN, LIME, (level - 1.5) / 0.5);
  if (level <= 2.4) return mix(LIME, YELLOW, (level - 2) / 0.4);
  return mix(YELLOW, RED, Math.min(1, (level - 2.4) / 0.6));
}

/** Colour for a `brakeLevel` (0 cold, 1-2 biting, 2 fade starts, 3 fade floor). */
export function brakeColor(level: number): Rgb {
  if (level <= 1) return mix(WHITE, GREEN, Math.max(0, level));
  if (level <= 2) return GREEN;
  if (level <= 2.5) return mix(GREEN, YELLOW, (level - 2) / 0.5);
  return mix(YELLOW, RED, Math.min(1, (level - 2.5) / 0.5));
}

export interface TyreGaugeState {
  /** FL, FR, RL, RR (°C): the core (the tyre's state, the fill) and the tread surface (the outline after a slide). */
  temps: readonly number[];
  surfaces: readonly number[];
  window: TempWindow;
  /** Brake levels (`brakeLevel`) and disc temperatures (°C), same order. */
  brakes: readonly number[];
  discs: readonly number[];
  /** Front wheel steer angle (rad, + = left). */
  steer: number;
  air: number;
  track: number;
}

export class TyreGauge {
  readonly el: HTMLDivElement;
  private tyres: HTMLElement[];
  private discs: HTMLElement[];
  private air: HTMLElement;
  private track: HTMLElement;
  private cache: string[] = [];
  private nextColours = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'hud-tyres';
    this.el.innerHTML = `
      <div class="car"><b></b><i></i><i></i><i></i><i></i><s></s><s></s><s></s><s></s></div>
      <div class="t">AIR <span></span></div>
      <div class="t">TRK <span></span></div>`;
    this.tyres = [...this.el.querySelectorAll<HTMLElement>('.car i')];
    this.discs = [...this.el.querySelectorAll<HTMLElement>('.car s')];
    [this.air, this.track] = [
      ...this.el.querySelectorAll<HTMLElement>('.t span'),
    ];
  }

  private put(i: number, key: string, apply: () => void): void {
    if (this.cache[i] === key) return;
    this.cache[i] = key;
    apply();
  }

  update(s: TyreGaugeState): void {
    const steer = Math.round((-s.steer * 180) / Math.PI);
    this.put(4, String(steer), () => {
      for (const el of this.tyres.slice(0, 2))
        el.style.transform = `rotate(${steer}deg)`;
    });
    const now = performance.now();
    if (now < this.nextColours) return;
    this.nextColours = now + 1000 / COLOUR_HZ;
    s.temps.forEach((t, i) => {
      const level = Math.round(tempLevel(t, s.window) * 20) / 20;
      const surf = s.surfaces[i];
      // The outline takes the surface's colour while a slide has it clearly hotter than the core.
      const hot = surf - t > SURFACE_OUTLINE_GAP;
      // Coarse steps (a quarter of the window): a slide's surface swings fast, and each change repaints the gauge.
      const outline = hot ? Math.round(tempLevel(surf, s.window) * 4) / 4 : -1;
      const el = this.tyres[i];
      this.put(i, `${level}|${outline}`, () => {
        const [r, g, b] = tyreColor(level);
        el.style.backgroundColor = `rgba(${r}, ${g}, ${b}, 0.6)`;
        if (outline < 0) el.style.borderColor = el.style.boxShadow = '';
        else {
          const [ro, go, bo] = tyreColor(outline);
          el.style.borderColor = `rgb(${ro}, ${go}, ${bo})`;
          el.style.boxShadow = `0 0 0 1px rgb(${ro}, ${go}, ${bo})`;
        }
        el.title = `${Math.round(t)}°C (surface ${Math.round(surf)}°C)`;
      });
    });
    s.brakes.forEach((b, i) => {
      const level = Math.round(b * 20) / 20;
      const el = this.discs[i];
      this.put(7 + i, String(level), () => {
        const [r, g, bl] = brakeColor(level);
        el.style.backgroundColor = `rgba(${r}, ${g}, ${bl}, 0.85)`;
        el.title = `${Math.round(s.discs[i])}°C`;
      });
    });
    const air = `${Math.round(s.air)}°`;
    this.put(5, air, () => (this.air.textContent = air));
    const track = `${Math.round(s.track)}°`;
    this.put(6, track, () => (this.track.textContent = track));
  }
}
