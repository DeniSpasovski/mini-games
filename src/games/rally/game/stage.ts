import { newRoadQuery, type RoadQuery } from '../world/road';
import type { World } from '../world/world';
import { DEFAULT_SEASON, SEASON_LABELS, type Season } from '../season';
import { slotFor } from './time-of-day';
import { WEATHER_LABELS, weatherParam, type Weather } from '../weather';

/**
 * Stage timing: countdown -> running -> finished, splits and progress along
 * the road. Progress only advances smoothly along the road, so cutting
 * across terrain to a far part of the road doesn't count.
 *
 * Cut detection (while running): distance is measured beyond the road edge, to
 * the stretch of road around the current progress only (so a hairpin's other
 * leg doesn't count as "on the road"). Past CUT_WARN the HUD warns; if the car
 * isn't heading back (closing on the road) for CUT_GRACE s in total, or ever
 * gets past CUT_MAX, or drives onto the road further ahead than the progress
 * window (a shortcut), it's put back where it last left the road ('cut' event).
 * A reset must land inside the progress window, or progress can never follow
 * the car again and every reset leads to the next.
 */
export type StagePhase = 'countdown' | 'running' | 'finished';

export interface StageEvent {
  type: 'go' | 'split' | 'finish' | 'wrongway' | 'cut';
  index?: number;
  time?: number;
  /** Delta to best (s), if a best exists. */
  delta?: number;
  /** 'split': delta of just this sector to the best's same sector (s); colours the split like the sector bar. */
  sectorDelta?: number;
  /** 'finish': penalty seconds included in `time`. */
  penalty?: number;
  /** 'split' / 'finish': the car crossed this line outside the road (a missed gate; the penalty comes at the finish). */
  missed?: boolean;
  /** 'finish': how many lines (splits + finish) were missed. */
  missedGates?: number;
  /** 'cut': where to put the car back (m along the road). */
  along?: number;
}

const COUNTDOWN = 3;
/** Time penalties (s) added to the stage time. */
export const PENALTY_RESET = 2;
/** Reset while flipped (on the roof or side: `vehicle.up.y` below FLIPPED_UP_Y). */
export const PENALTY_RESET_FLIPPED = 10;
export const FLIPPED_UP_Y = 0.3;
export const PENALTY_CUT = 5;
/** A split / finish line crossed outside the road: this many seconds each, added at the finish (the car is not reset). */
export const PENALTY_MISSED_GATE = 10;
/** Metres beyond the road edge where a split / finish line still counts as passed (the marker boards stand at the edge). */
export const GATE_MARGIN = 1;
/** Progress only follows the road within this many metres of the current progress. */
const WINDOW = 40;
/** Metres beyond the road edge that start the off-stage warning (10 = strict). */
export const CUT_WARN = 20;
/** Seconds past CUT_WARN without heading back before the car is reset. */
export const CUT_GRACE = 3;
/** Metres beyond the road edge that reset the car at once. */
export const CUT_MAX = 40;
/** Within this many metres of the road edge counts as on the road (verge) - the reset point. */
const ON_ROAD = 2;
/** Closing on the road faster than this (m/s) counts as heading back. */
const RETURN_SPEED = 1;

/** Sector times (s) from cumulative split times and the finish time (null while running). */
export function sectorsOf(
  splits: readonly number[],
  finish: number | null,
): number[] {
  const cum = finish !== null ? [...splits, finish] : splits;
  return cum.map((t, i) => t - (i ? cum[i - 1] : 0));
}

/**
 * Each completed sector's gap to the reference's same sector (s; + slower), undefined where the reference has
 * no such sector (a best stored before the splits changed) or there is no reference. Shared by the live clock and
 * the replay clock.
 */
export function sectorGaps(
  mine: readonly number[],
  ref: readonly number[] | null | undefined,
): (number | undefined)[] {
  return mine.map((t, i) => (ref && i < ref.length ? t - ref[i] : undefined));
}

export class StageTimer {
  phase: StagePhase = 'countdown';
  countdown = COUNTDOWN;
  time = 0;
  progress = 0;
  splitTimes: number[] = [];
  /** Metres beyond the road edge, to the road around the progress (running only). */
  offStage = 0;
  /** Where the car was last on the road, never past `progress` (m along) - a cut puts it back here. */
  exitAlong = 0;
  /** Off-stage warning showing (past CUT_WARN, or on a later part of the road). */
  cutWarning = false;
  /** The warning is for driving onto a later part of the road. */
  shortcut = false;
  /** Car is closing on the road (the grace timer is paused). */
  returning = false;
  /** Seconds of grace used up. */
  cutTimer = 0;
  wrongWay = false;
  best: { total: number; splits: number[] } | null;
  /** Best run as it was when this run started (sector colours compare against it). */
  reference: { total: number; splits: number[] } | null;
  /** Total time when finished (for the last sector). */
  finishTime: number | null = null;
  /** Penalty seconds so far (already included in `time`). */
  penalty = 0;
  /** Split / finish lines crossed outside the road so far (PENALTY_MISSED_GATE each, added at the finish). */
  missedGates = 0;
  private q = newRoadQuery();
  private qLocal = newRoadQuery();
  private wrongTimer = 0;
  private prevOff = NaN;
  /** Smoothed rate of change of offStage (m/s, - = closing on the road). */
  private offRate = 0;
  private listeners: ((e: StageEvent) => void)[] = [];

  constructor(
    private world: World,
    private storeKey: string,
  ) {
    this.best = loadBest(storeKey);
    this.reference = this.best;
    this.progress = world.stage.start - 10;
  }

  on(fn: (e: StageEvent) => void): void {
    this.listeners.push(fn);
  }

  private emit(e: StageEvent): void {
    for (const fn of this.listeners) fn(e);
  }

  reset(progress = this.world.stage.start - 10): void {
    this.phase = 'countdown';
    this.countdown = COUNTDOWN;
    this.time = 0;
    this.penalty = 0;
    this.missedGates = 0;
    this.splitTimes = [];
    this.finishTime = null;
    this.progress = progress;
    this.wrongWay = false;
    this.reference = this.best;
    this.rejoin(progress);
  }

  /** Car put back on the road at `along` (reset / cut): clear the off-stage state. */
  rejoin(along: number): void {
    this.exitAlong = along;
    this.offStage = 0;
    this.cutWarning = false;
    this.shortcut = false;
    this.returning = false;
    this.cutTimer = 0;
    this.prevOff = NaN;
    this.offRate = 0;
    this.wrongTimer = 0;
  }

  /** Where a manual reset puts the car: nearest point on the road around the progress. */
  resetAlong(x: number, z: number): number {
    const { along } = this.world.stageRoad.queryRange(
      x,
      z,
      this.progress - WINDOW,
      this.progress + WINDOW,
      this.qLocal,
    );
    // The range query can reach a sample past the window: stay inside it.
    return Math.min(along, this.progress + WINDOW - 1);
  }

  /** Sector boundaries along the road: start, splits..., finish. */
  get sectorBounds(): number[] {
    const st = this.world.stage;
    return [st.start, ...st.splits, st.finish];
  }

  /** Completed sector times so far (s). */
  sectorTimes(): number[] {
    return sectorsOf(this.splitTimes, this.finishTime);
  }

  /** Sector times of the reference best run, or null. */
  referenceSectorTimes(): number[] | null {
    const r = this.reference;
    return r ? sectorsOf(r.splits, r.total) : null;
  }

  /**
   * How much slower (+) or faster (−) sector `i` was than the reference best's same sector (s),
   * or undefined while the sector is open or there is no reference. The HUD bar, the split chips and
   * the split message all colour from this, so they always agree.
   */
  sectorDelta(i: number): number | undefined {
    return sectorGaps(this.sectorTimes(), this.referenceSectorTimes())[i];
  }

  /** `sectorDelta` of every sector at once (the HUD reads it once per frame). */
  sectorDeltas(): (number | undefined)[] {
    return sectorGaps(this.sectorTimes(), this.referenceSectorTimes());
  }

  /** Adds a time penalty to the running stage time (splits, HUD and result all include it). */
  addPenalty(seconds: number): void {
    this.time += seconds;
    this.penalty += seconds;
  }

  /** Skip timing entirely (free drive / test pad). */
  freeDrive(): void {
    this.phase = 'finished';
    this.countdown = 0;
  }

  update(
    dt: number,
    x: number,
    z: number,
    fwdX: number,
    fwdZ: number,
    speed: number,
  ): void {
    const st = this.world.stage;
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.phase = 'running';
        this.emit({ type: 'go' });
      }
      return;
    }
    if (this.phase !== 'running') return;
    const q = this.world.stageRoad.query(x, z, this.q);
    this.time += dt;
    if (
      q.found &&
      q.distance < 25 &&
      q.along > this.progress - WINDOW &&
      q.along < this.progress + WINDOW
    ) {
      this.progress = Math.max(this.progress, q.along);
      // Wrong way: facing against the road while moving.
      const s = this.world.stageRoad.at(q.along);
      const against = fwdX * s.tx + fwdZ * s.tz < -0.4 && speed > 3;
      this.wrongTimer = against ? this.wrongTimer + dt : 0;
      const ww = this.wrongTimer > 1.5;
      if (ww && !this.wrongWay) this.emit({ type: 'wrongway' });
      this.wrongWay = ww;
    }
    if (this.updateCut(dt, x, z, q)) return;
    const i = this.splitTimes.length;
    if (i < st.splits.length && this.progress >= st.splits[i]) {
      this.splitTimes.push(this.time);
      const missed = this.outsideGate(q);
      if (missed) this.missedGates++;
      const b = this.reference?.splits[i];
      this.emit({
        type: 'split',
        missed,
        index: i,
        time: this.time,
        delta: b !== undefined ? this.time - b : undefined,
        sectorDelta: this.sectorDelta(i),
      });
    }
    if (this.progress >= st.finish) {
      const missed = this.outsideGate(q);
      if (missed) this.missedGates++;
      this.addPenalty(this.missedGates * PENALTY_MISSED_GATE);
      this.phase = 'finished';
      this.finishTime = this.time;
      const delta = this.reference
        ? this.time - this.reference.total
        : undefined;
      if (!this.best || this.time < this.best.total) {
        this.best = { total: this.time, splits: [...this.splitTimes] };
        saveBest(this.storeKey, this.best);
      }
      this.emit({
        type: 'finish',
        time: this.time,
        delta,
        penalty: this.penalty,
        missed,
        missedGates: this.missedGates,
      });
    }
  }

  /** The car crossed a split / finish line (query `q`, taken this frame) beyond the road edge, outside its markers. */
  private outsideGate(q: RoadQuery): boolean {
    return q.found && q.distance > q.halfWidth + GATE_MARGIN;
  }

  /** Off-stage warning / reset (see the file comment). True = the car was reset ('cut' emitted). */
  private updateCut(dt: number, x: number, z: number, q: RoadQuery): boolean {
    const l = this.world.stageRoad.queryRange(
      x,
      z,
      this.progress - WINDOW,
      this.progress + WINDOW,
      this.qLocal,
    );
    const off = Math.max(0, l.distance - l.halfWidth);
    this.offStage = off;
    // Past the progress, `l` is only the end of the window, not where the car left the road.
    if (off <= ON_ROAD) this.exitAlong = Math.min(l.along, this.progress);
    if (!Number.isNaN(this.prevOff)) {
      const rate = (off - this.prevOff) / dt;
      this.offRate += (rate - this.offRate) * Math.min(1, dt / 0.3);
    }
    this.prevOff = off;
    // On the tarmac of a later part of the road (e.g. down to the next hairpin leg).
    this.shortcut =
      q.found &&
      q.distance < q.halfWidth &&
      q.along > this.progress + WINDOW &&
      off > ON_ROAD;
    if (this.shortcut || off > CUT_WARN) this.cutWarning = true;
    else if (off < CUT_WARN - 2) this.cutWarning = false;
    this.returning = !this.shortcut && this.offRate < -RETURN_SPEED;
    if (!this.cutWarning) {
      this.cutTimer = 0;
      return false;
    }
    // Paused (not reset) while heading back, so weaving in and out can't stall it.
    if (!this.returning) this.cutTimer += dt;
    if (this.cutTimer < CUT_GRACE && off < CUT_MAX) return false;
    const along = this.exitAlong;
    this.progress = Math.min(this.progress, along);
    this.rejoin(along);
    this.addPenalty(PENALTY_CUT);
    this.emit({ type: 'cut', along });
    return true;
  }

  get fraction(): number {
    const st = this.world.stage;
    return Math.min(
      1,
      Math.max(0, (this.progress - st.start) / (st.finish - st.start)),
    );
  }
}

/**
 * Times versions: a saved time is only comparable while the STAGE and the CAR it was driven with still behave
 * the same, so each run carries both (`RunRecord.ver` = stage version, `RunRecord.carVer` = car version). Times are
 * stored per stage id; every stage that existed before the map / stage split has its old map id, so the keys
 * (`rally.times.<id>`, `rally.best.<id>.<car>`, `rally.timesVersion.<id>`) and numbers did not change.
 *
 * - Stage (`STAGE_TIMES_VERSIONS`): bump a stage when its road / length, track-limit penalties or a surface change; a
 *   map change that moves its road bumps every stage on that map. Never rename a stage id (its times are keyed by it).
 * - Car (`CAR_TIMES_VERSIONS`): bump a car when ITS handling changes (stats, grip, setups, gearing). A new
 *   shared physics change bumps EVERY released car. Livery / model / visual fixes never bump anything. Test cars / maps
 *   (`release.ts` TEST_*) stay at 1 until they are released: nobody has official times on them yet.
 * - Who bumps: never bump on your own. Ask only when a change hits one of the cases above on a released stage / car
 *   (graphics / visual PRs never ask or mention versions; test cars / maps neither): name those stages / cars in the
 *   PR and ask Deni; he decides whether and when (at most once per prod release, so unshipped changes keep prod's
 *   numbers). A new stage / car still adds its entry at 1 (a test checks).
 *
 * On every game start `migrateTimes` compares each number with the one stored next to the lists
 * (`rally.timesVersion.<map>`, `rally.carVersion.<car>`): runs from an older version are KEPT, tagged with the
 * version they were set on and listed below every current run, dimmed. Bumping the Bimmer dims only Bimmer
 * runs, other cars' times stay valid. Per-car bests (`rally.best.<map>.<car>`, the split reference) of the
 * bumped map / car move into the leaderboard as old runs.
 *
 * History: 1 = first per-map / per-car versions. Every time saved before them (map and car version unknown) is kept
 * as an old `v0` run.
 */
export const STAGE_TIMES_VERSIONS: Record<string, number> = {
  test: 1,
  // 3: the finish moved 38 m earlier, and the bumpy farmland verge and ditch since the stage was last bumped
  ajvatovci: 3,
  // 2: the real roadside (village, side roads, fields) changes grip off the road, and the finish moved 1.1 km earlier
  petralica: 2,
  // 3: the stage rebuilt on the v2 road engine took over the id (the old one ended at 2): every earlier time is kept as an old run
  jackie: 3,
  jackie_westbound: 1,
  rattler: 1,
  glasbach: 1,
  galichica_west: 1,
  galichica_east: 1,
  prespa_ohrid: 1,
  vodno: 4,
};
export const CAR_TIMES_VERSIONS: Record<string, number> = {
  skoda_rally: 4,
  zastava_101: 4,
  bimmer_m3: 5,
  bimmer_gt2: 3,
  fiesta: 3,
  subie_22b: 2,
  citroen_c4: 3,
  lancer_evo_6: 3,
  ford_gt3: 2,
  porsche_911_930: 2,
  merc_190: 2,
  peugeot_206: 2,
  audi_rs6: 2,
  audi_quatro_gto: 1,
  subie_wrx_sti: 2,
  pezetka: 2,
  norma_m20_fc: 1,
  zastava_rally: 1,
  yugo_rally: 1,
  rimac_nevera: 1,
  renault_clio: 1,
  citroen_saxo: 1,
  abarth_500: 1,
};
/** Current version of a map / car (unknown ids count as 1). */
export const timesVersion = (stageId: string): number =>
  STAGE_TIMES_VERSIONS[stageId] ?? 1;
export const carTimesVersion = (carId: string): number =>
  CAR_TIMES_VERSIONS[carId] ?? 1;
const versionKey = (stageId: string) => `rally.timesVersion.${stageId}`;
const carVersionKey = (carId: string) => `rally.carVersion.${carId}`;

/** The stored version of a map / car (null = nothing saved yet). */
function storedVersion(store: Storage, key: string): number | null {
  const raw = store.getItem(key);
  return raw === null ? null : Number(raw) || 0;
}

function storedKeys(store: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k) keys.push(k);
  }
  return keys;
}

/**
 * Per map and per car: when the saved version differs from the code, keep everything and tag it with the
 * stored version (0 = before versions existed): every untagged run of that map / car gets `ver` / `carVer`,
 * and the matching per-car bests (`rally.best.*`, the live split reference) move into the leaderboard as
 * old runs, so they follow the same rules. Returns true when anything changed. Call once when the game
 * opens, before any menu reads times.
 */
export function migrateTimes(store: Storage = localStorage): boolean {
  let changed = false;
  try {
    // Stored version of every map / car that differs from the code (a fresh player has nothing to migrate).
    const stageOld = new Map<string, number>();
    const carOld = new Map<string, number>();
    for (const stageId of Object.keys(STAGE_TIMES_VERSIONS)) {
      const prev = storedVersion(store, versionKey(stageId));
      if (prev !== timesVersion(stageId)) stageOld.set(stageId, prev ?? 0);
    }
    for (const carId of Object.keys(CAR_TIMES_VERSIONS)) {
      const prev = storedVersion(store, carVersionKey(carId));
      if (prev !== carTimesVersion(carId)) carOld.set(carId, prev ?? 0);
    }
    if (stageOld.size || carOld.size) {
      const keys = storedKeys(store);
      // Per-car bests of a bumped map / car -> old runs in the leaderboard.
      for (const k of keys) {
        if (!k.startsWith(BEST_PREFIX)) continue;
        const [stageId, carId, weather] = k
          .slice(BEST_PREFIX.length)
          .split('.');
        if (!stageOld.has(stageId) && !carOld.has(carId)) continue;
        const best = loadBest(k, store);
        store.removeItem(k);
        changed = true;
        if (!best) continue;
        const list = readRuns(store, timesKey(stageId));
        if (
          list.some(
            (r) => r.car === carId && Math.abs(r.time - best.total) < 1e-6,
          )
        )
          continue;
        list.push({
          time: best.total,
          car: carId,
          livery: 0,
          splits: best.splits,
          // Every known weather, not just the released ones: a dev run in the rain must not turn into a dry time.
          ...(weather ? { weather: weatherParam(weather, false) } : {}),
          date: 0,
        });
        store.setItem(timesKey(stageId), JSON.stringify(list));
      }
      // Tag every untagged run with the version it was set on.
      for (const k of storedKeys(store)) {
        if (!k.startsWith(TIMES_PREFIX)) continue;
        const stageId = k.slice(TIMES_PREFIX.length);
        try {
          const runs = JSON.parse(store.getItem(k) ?? 'null');
          if (!Array.isArray(runs)) continue;
          for (const r of runs) {
            if (!r || typeof r !== 'object') continue;
            if (stageOld.has(stageId)) r.ver ??= stageOld.get(stageId);
            if (carOld.has(r.car)) r.carVer ??= carOld.get(r.car);
          }
          store.setItem(k, JSON.stringify(runs));
          if (runs.length) changed = true;
        } catch {
          /* unreadable list: leave it */
        }
      }
    }
    for (const stageId of Object.keys(STAGE_TIMES_VERSIONS))
      store.setItem(versionKey(stageId), String(timesVersion(stageId)));
    for (const carId of Object.keys(CAR_TIMES_VERSIONS))
      store.setItem(carVersionKey(carId), String(carTimesVersion(carId)));
  } catch {
    /* storage blocked: nothing saved, nothing to migrate */
  }
  return changed;
}

function readRuns(store: Storage, key: string): RunRecord[] {
  try {
    const parsed = JSON.parse(store.getItem(key) ?? 'null');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** True for a run set under an older version of its map (`mapVer` = the current one) or of its car. */
export function isOldRun(
  r: Pick<RunRecord, 'ver' | 'carVer' | 'car'>,
  mapVer: number,
): boolean {
  return (
    (r.ver !== undefined && r.ver !== mapVer) ||
    (r.carVer !== undefined && r.carVer !== carTimesVersion(r.car))
  );
}

/** "v1" (older map version) or "car v1" (older car version): what a dimmed row was set on. */
export function oldRunLabel(
  r: Pick<RunRecord, 'ver' | 'carVer'>,
  mapVer: number,
): string {
  return r.ver !== undefined && r.ver !== mapVer
    ? `v${r.ver}`
    : `car v${r.carVer}`;
}

/** Current runs fastest first, then older ones (newest map, then car version first), each fastest first. */
export function compareRuns(mapVer: number) {
  const rank = (r: RunRecord) =>
    isOldRun(r, mapVer) ? (r.ver ?? mapVer) * 1000 + (r.carVer ?? 0) : Infinity;
  return (a: RunRecord, b: RunRecord): number =>
    rank(b) - rank(a) || a.time - b.time;
}

const BEST_PREFIX = 'rally.best.';
const TIMES_PREFIX = 'rally.times.';

/**
 * localStorage key of the best run per map + car (the split reference), one per weather: a wet run is never compared
 * with a dry best. Dry keeps the key it always had.
 */
export function bestKey(
  stageId: string,
  carId: string,
  weather: Weather = 'dry',
): string {
  return `rally.best.${stageId}.${carId}${weather === 'dry' ? '' : `.${weather}`}`;
}

export function loadBest(
  key: string,
  store: Pick<Storage, 'getItem'> = localStorage,
): { total: number; splits: number[] } | null {
  try {
    const raw = store.getItem(key);
    const b = raw ? JSON.parse(raw) : null;
    if (!b || !Number.isFinite(b.total) || !Array.isArray(b.splits))
      return null;
    return b;
  } catch {
    return null;
  }
}

function saveBest(key: string, v: { total: number; splits: number[] }): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // ignore - best times just won't persist
  }
}

/** One finished run, kept in the per-map leaderboard. */
export interface RunRecord {
  time: number;
  car: string;
  livery: number;
  /** Tyre fitted for the run; missing on runs saved before tyres existed (those were all the one raw grip). */
  tyre?: string;
  /** Suspension set-up id (soft / medium / stiff); missing on older runs. */
  susp?: string;
  /** Gearing preset (short / medium / long) of cars that can change it; missing on older runs and fixed-gearing cars. */
  gear?: string;
  /** Cumulative split times (s), one per split; missing on runs saved before sectors were kept. */
  splits?: number[];
  /** Penalty seconds included in `time` (reset / track limits); missing = none. */
  penalty?: number;
  /** times version of its map the run was set under; missing = the current one (see `migrateTimes`). */
  ver?: number;
  /** `CAR_TIMES_VERSIONS` of the car at the time; missing = the current one. */
  carVer?: number;
  /** Season the run was driven in; missing on runs saved before it was kept (all summer). */
  season?: Season;
  /** Hour of day (0-24) the run was driven at; missing = the stage's own hour (the only one before the picker), none on stages without a time of day. */
  hour?: number;
  /** Weather of the run (`weather.ts`); missing = dry (all runs before the picker). */
  weather?: Weather;
  /** ms since epoch (also the run's id); 0 = imported best from before the leaderboard existed. */
  date: number;
}

/** "Summer · Afternoon" (· "Heavy rain" when not dry) of a run (`ownHour` = the stage's own hour, what runs without `hour` were driven at). */
export function runConditions(
  run: Pick<RunRecord, 'season' | 'hour' | 'weather'>,
  ownHour: number | undefined,
): string {
  const hour = run.hour ?? ownHour;
  return [
    SEASON_LABELS[run.season ?? DEFAULT_SEASON],
    ...(hour === undefined ? [] : [slotFor(hour).label]),
    ...(run.weather && run.weather !== 'dry'
      ? [WEATHER_LABELS[run.weather]]
      : []),
  ].join(' · ');
}

/** Runs kept per car and map (so "this car" can always show a full top 10). */
const RUNS_PER_CAR = 10;

const timesKey = (stageId: string) => `rally.times.${stageId}`;

/** Leaderboard of a map, current runs fastest first, then older versions. Older per-car bests are folded in once. */
export function loadTimes(stageId: string, carIds: string[]): RunRecord[] {
  let runs: RunRecord[] | null;
  try {
    const raw = localStorage.getItem(timesKey(stageId));
    const parsed = raw ? JSON.parse(raw) : null;
    runs = Array.isArray(parsed)
      ? parsed.filter(
          (r) =>
            r &&
            Number.isFinite(r.time) &&
            typeof r.car === 'string' &&
            Number.isFinite(r.date),
        )
      : null;
  } catch {
    runs = null;
  }
  if (!runs) {
    runs = [];
    for (const car of carIds) {
      const b = loadBest(bestKey(stageId, car));
      if (b)
        runs.push({
          time: b.total,
          car,
          livery: 0,
          splits: b.splits,
          date: 0,
        });
    }
  }
  return runs.sort(compareRuns(timesVersion(stageId)));
}

/** Add a run to the map leaderboard (keeps the fastest RUNS_PER_CAR per car and version). */
export function recordTime(
  stageId: string,
  carIds: string[],
  run: RunRecord,
): RunRecord[] {
  // The finish saves the per-car best before this runs, so on a map with no leaderboard
  // yet the imported best is this very run: drop it instead of listing the run twice.
  const old = loadTimes(stageId, carIds).filter(
    (r) => !(r.date === 0 && r.car === run.car && r.time === run.time),
  );
  const cur = timesVersion(stageId);
  const all = [...old, run].sort(compareRuns(cur));
  const perCar = new Map<string, number>();
  const kept = all.filter((r) => {
    const key = `${isOldRun(r, cur) ? `${r.ver}|${r.carVer}` : ''}|${r.car}`;
    const n = (perCar.get(key) ?? 0) + 1;
    perCar.set(key, n);
    return n <= RUNS_PER_CAR;
  });
  try {
    localStorage.setItem(timesKey(stageId), JSON.stringify(kept));
  } catch {
    // ignore - times just won't persist
  }
  return kept;
}

export function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

/** Sector times (s) from cumulative splits + the total; empty when the run kept no splits. */
export function sectorTimes(run: Pick<RunRecord, 'time' | 'splits'>): number[] {
  if (!run.splits) return [];
  const cum = [...run.splits, run.time];
  return cum.map((t, i) => t - (i ? cum[i - 1] : 0));
}

/**
 * The fastest time of each sector among the other current-version runs on the results board (`carOnly`: this car's
 * runs only), the reference the results chips compare with. Runs without splits count for nothing; a sector nobody
 * else drove has no entry.
 */
export function bestSectorTimes(
  board: readonly RunRecord[],
  run: RunRecord,
  carOnly: boolean,
): (number | undefined)[] {
  const best: (number | undefined)[] = [];
  for (const r of board) {
    if (
      r === run ||
      isOldRun(r, run.ver ?? 1) ||
      (carOnly && r.car !== run.car) ||
      !r.splits?.length
    )
      continue;
    sectorTimes(r).forEach((t, i) => {
      const b = best[i];
      if (b === undefined || t < b) best[i] = t;
    });
  }
  return best;
}

export function formatDelta(d: number): string {
  return `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}`;
}
