import type { KV } from '../../hole/game/storage';
import type { LevelId } from '../sim/match';
import type { SetId } from './sets';

/** Saved results, per card set and board (cars are harder to tell apart than animals). DOM-free. */
export interface ScoreEntry {
  score: number;
  /** Seconds taken. */
  time: number;
  date: number;
}

export const TOP_N = 5;

export const scoreKey = (set: SetId, level: LevelId): string =>
  `connect.scores.${set}.${level}`;

/** Higher score first, then the faster time. */
export const compareScores = (a: ScoreEntry, b: ScoreEntry): number =>
  b.score - a.score || a.time - b.time || a.date - b.date;

export function loadScores(
  store: KV,
  set: SetId,
  level: LevelId,
): ScoreEntry[] {
  try {
    const list = JSON.parse(
      store.getItem(scoreKey(set, level)) ?? '[]',
    ) as ScoreEntry[];
    return list
      .filter((e) => Number.isFinite(e?.score) && Number.isFinite(e?.time))
      .sort(compareScores)
      .slice(0, TOP_N);
  } catch {
    return [];
  }
}

/** Adds a result and keeps the best `TOP_N`; `rank` is 1-based, 0 when it did not make the list. */
export function recordScore(
  store: KV,
  set: SetId,
  level: LevelId,
  entry: ScoreEntry,
): { list: ScoreEntry[]; rank: number } {
  const list = [...loadScores(store, set, level), entry]
    .sort(compareScores)
    .slice(0, TOP_N);
  try {
    store.setItem(scoreKey(set, level), JSON.stringify(list));
  } catch {
    /* storage full / blocked: the result still shows */
  }
  return { list, rank: list.indexOf(entry) + 1 };
}
