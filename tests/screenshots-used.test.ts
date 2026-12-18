import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@rstest/core';

/** Every committed screenshot is shown or regenerated somewhere (README, docs, screenshots.json, code); unused ones go. */
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
const shots = tracked.filter((f) =>
  /\/screenshots\/.+\.(jpg|png|webp)$/.test(f),
);
const text = tracked
  .filter((f) => /\.(md|ts|mjs|json|html)$/.test(f) && existsSync(f))
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');

test('every screenshot is referenced', () => {
  expect(shots.length).toBeGreaterThan(0);
  const unused = shots.filter(
    (s) => !text.includes('screenshots/' + s.split('/screenshots/')[1]),
  );
  expect(unused).toEqual([]);
});
