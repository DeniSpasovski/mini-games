import { expect, test } from '@rstest/core';
import { runConditions } from '../../src/games/rally/game/stage';

test('runs saved before season / time of day show summer and the stage hour', () => {
  expect(runConditions({}, 15.8)).toBe('Summer · Afternoon');
  expect(runConditions({}, undefined)).toBe('Summer');
});

test('the weather is not repeated in the line (it has an icon of its own)', () => {
  const run = { season: 'autumn', hour: 7, weather: 'rain_heavy' } as const;
  expect(runConditions(run, 15.8)).toBe('Autumn · Early morning');
});

test('a run shows its own season and hour', () => {
  expect(runConditions({ season: 'autumn', hour: 7 }, 15.8)).toBe(
    'Autumn · Early morning',
  );
});
