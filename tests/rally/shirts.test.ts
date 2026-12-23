import { describe, expect, test } from '@rstest/core';
import { EVENT_LOGO_STAGES } from '../../src/games/rally/assets/shirts/event-logos';
import {
  LIVERY_SHIRT_IDS,
  LIVERY_SHIRTS,
} from '../../src/games/rally/assets/shirts/livery-shirts';
import {
  SHIRT_PEOPLE,
  shirtLook,
  stageLivery,
} from '../../src/games/rally/assets/shirts/spectator-shirts';
import { ALL_STAGES } from '../../src/games/rally/maps';
import { isTestStage } from '../../src/games/rally/release';

describe('printed shirts', () => {
  test('every stage but the test loop has an event logo', () => {
    for (const s of ALL_STAGES)
      if (s.id !== 'test') expect(EVENT_LOGO_STAGES).toContain(s.id);
  });

  test('every livery shirt is worn on some released stage', () => {
    const worn = new Set(
      ALL_STAGES.filter((s) => !isTestStage(s.id)).flatMap((s) =>
        SHIRT_PEOPLE.map((who) => stageLivery(s.id, who)),
      ),
    );
    expect([...LIVERY_SHIRT_IDS].filter((id) => !worn.has(id))).toEqual([]);
  });

  test('the Macedonian flag is worn on the Macedonian stages only', () => {
    const wears = (stage: string) =>
      SHIRT_PEOPLE.some((who) => stageLivery(stage, who) === 'macedonia');
    for (const id of ['ajvatovci', 'vodno', 'petralica', 'galichica_west'])
      expect(wears(id)).toBe(true);
    for (const id of ['jackie', 'jackie_westbound', 'rattler', 'glasbach'])
      expect(wears(id)).toBe(false);
  });

  test('a design paints every point a colour', () => {
    for (const id of LIVERY_SHIRT_IDS)
      for (let x = -0.3; x <= 0.3; x += 0.05)
        for (let y = -0.05; y <= 0.55; y += 0.05)
          expect(LIVERY_SHIRTS[id](x, y, 0.1)).toMatch(/^#[0-9a-f]{6}$/);
  });

  test('only the plain tops take a print, by turns logo and livery', () => {
    expect(shirtLook(SHIRT_PEOPLE[0], 0)).toBe('shirt:logo');
    expect(shirtLook(SHIRT_PEOPLE[0], 1)).toBe('shirt:livery');
    expect(shirtLook(0, 0)).toBe('');
  });
});
