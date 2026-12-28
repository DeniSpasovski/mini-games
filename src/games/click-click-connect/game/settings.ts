import type { KV } from '../../hole/game/storage';
import { SETS, type SetId } from './sets';

/** The table colours a player can pick (`[data-table]` in ui-tokens.css). */
export const TABLES = [
  { id: 'meadow', name: 'Meadow' },
  { id: 'lagoon', name: 'Lagoon' },
  { id: 'berry', name: 'Berry' },
] as const;
export type TableId = (typeof TABLES)[number]['id'];

export interface ConnectSettings {
  sound: boolean;
  table: TableId;
  /** What is on the cards. */
  cards: SetId;
}

const KEY = 'connect.settings';

export function loadSettings(store: KV): ConnectSettings {
  let o: Partial<ConnectSettings> = {};
  try {
    o = (JSON.parse(store.getItem(KEY) ?? '{}') ??
      {}) as Partial<ConnectSettings>;
  } catch {
    /* blocked or damaged: the defaults */
  }
  return {
    sound: o.sound !== false,
    table: TABLES.find((t) => t.id === o.table)?.id ?? TABLES[0].id,
    cards: Object.values(SETS).find((s) => s.id === o.cards)?.id ?? 'animals',
  };
}

export function saveSettings(store: KV, s: ConnectSettings): void {
  try {
    store.setItem(KEY, JSON.stringify(s));
  } catch {
    /* blocked: the choice lasts for this visit */
  }
}
