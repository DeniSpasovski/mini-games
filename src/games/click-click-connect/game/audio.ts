import { isMutedByUrl } from '../../../shared/mute-param';

/** Short synth sounds (no files). Silent under `?mute=1`; the context is made on the first tap (iOS needs a gesture). */
export class Sfx {
  private ctx: AudioContext | null = null;
  private readonly muted = isMutedByUrl();

  constructor(public enabled: boolean) {}

  /** Call from a tap / click / key handler. */
  unlock(): void {
    if (this.muted || !this.enabled) return;
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state !== 'running') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  private tone(
    freq: number,
    dur: number,
    delay = 0,
    type: OscillatorType = 'triangle',
    gain = 0.14,
    slideTo?: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.enabled) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.onended = () => {
      o.disconnect();
      g.disconnect();
    };
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  pick(): void {
    this.tone(520, 0.07);
  }

  /** Two rising notes, a step higher for every pair in the streak. */
  match(streak: number): void {
    const base = 520 * 2 ** (Math.min(streak - 1, 9) / 12);
    this.tone(base, 0.12);
    this.tone(base * 1.5, 0.16, 0.07);
  }

  miss(): void {
    this.tone(180, 0.16, 0, 'square', 0.06, 120);
  }

  hint(): void {
    this.tone(880, 0.12, 0, 'sine');
    this.tone(1175, 0.18, 0.1, 'sine');
  }

  mix(): void {
    for (let i = 0; i < 6; i++)
      this.tone(300 + ((i * 137) % 400), 0.06, i * 0.045);
  }

  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, i * 0.12));
  }
}
