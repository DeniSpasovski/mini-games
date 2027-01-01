/**
 * A phone that runs out of memory closes the page with no word to it. So a stage leaves a mark while it is on the screen
 * and takes it away when it is left: a mark still there at the next start means the page died. That stage then starts
 * lighter on this phone (`lighterQuality`), until the player picks a quality or a new build is out.
 */

const KEY = 'rally.visit';
const TAB = 'rally.tab';
/** The mark is renewed this often; one older than `STALE` belongs to no page that runs (ms). */
const BEAT = 4000;
const STALE = 15000;
/** A mark from long ago says nothing of the page (a flat battery, a phone switched off) (ms). */
const FORGOTTEN = 15 * 60000;
/** Graphics lost in the background are often only told of on the way back (ms after it). */
const BACK = 5000;
let shownAt = -Infinity;

interface Mark {
  stage: string;
  tab: string;
  at: number;
}
export interface Visits {
  build: string;
  mark?: Mark;
  /** How often each stage's page died. */
  deaths: Record<string, number>;
}

/** What is known at the start of a page in tab `tab`: a mark left by a page that died counts as a death. */
export function settle(v: Visits, tab: string, now: number): Visits {
  const { mark, ...rest } = v;
  if (!mark) return v;
  const age = now - mark.at;
  // (another tab drives: its mark is its own)
  if (mark.tab !== tab && age < STALE) return v;
  const deaths = { ...v.deaths };
  if (age < FORGOTTEN) deaths[mark.stage] = (deaths[mark.stage] ?? 0) + 1;
  return { ...rest, deaths };
}

const build = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : '';

function read(): Visits {
  const none: Visits = { build, deaths: {} };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Visits | null;
    return v?.build === build && v.deaths ? v : none;
  } catch {
    return none;
  }
}

function write(v: Visits): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    // No storage: every visit is the first.
  }
}

/** This tab's name; it outlives a page that died and was loaded again. */
function thisTab(): string {
  try {
    let tab = sessionStorage.getItem(TAB);
    if (!tab)
      sessionStorage.setItem(
        TAB,
        (tab = Math.random().toString(36).slice(2, 10)),
      );
    return tab;
  } catch {
    return '';
  }
}

/** How often `stage` died here, this start included. */
export function deathsOf(stage: string): number {
  const v = settle(read(), thisTab(), Date.now());
  write(v);
  return v.deaths[stage] ?? 0;
}

/**
 * The page lost its graphics: as good as dead, though it can say so itself. Not if it was in the background: a phone takes
 * them from there for another app.
 */
export function noteDeath(stage: string): void {
  if (document.hidden || performance.now() - shownAt < BACK) return;
  const v = read();
  write({ ...v, deaths: { ...v.deaths, [stage]: (v.deaths[stage] ?? 0) + 1 } });
}

export function forgetDeaths(): void {
  write({ build, deaths: {} });
}

/** Marks `stage` as on the screen from now on. */
export function markVisit(stage: string): void {
  const tab = thisTab();
  const beat = () => {
    if (document.hidden) return;
    write({ ...read(), mark: { stage, tab, at: Date.now() } });
  };
  // (a page in the background may be closed to make room for another: no fault of the stage)
  const clear = () => {
    const { mark, ...rest } = read();
    if (mark?.tab === tab) write(rest);
  };
  beat();
  window.setInterval(beat, BEAT);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return clear();
    shownAt = performance.now();
    beat();
  });
  window.addEventListener('pagehide', clear);
}
