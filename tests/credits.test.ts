import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from '@rstest/core';

/**
 * AGENTS.md "Every external source gets a row": a model or texture that ships in `public/models/cars/` needs a row in
 * `public/models/CREDITS.md` (author, licence, source). A `<car>_park.glb` is credited by its car's row.
 */
const credits = readFileSync('public/models/CREDITS.md', 'utf8');

/** `cars/x_{a,b}.png` -> `cars/x_a.png`, `cars/x_b.png` (the table writes related files on one row). */
function expand(token: string): string[] {
  const m = /^(.*)\{([^}]*)\}(.*)$/.exec(token);
  if (!m) return [token];
  return m[2].split(',').flatMap((alt) => expand(`${m[1]}${alt}${m[3]}`));
}

const listed = new Set(
  [...credits.matchAll(/`(cars\/[^`\s<]+)`/g)].flatMap((m) => expand(m[1])),
);

const shipped = readdirSync('public/models/cars').map((f) => `cars/${f}`);

test('every shipped car model / texture has a credit row', () => {
  const missing = shipped.filter(
    (f) => !listed.has(f) && !listed.has(f.replace(/_park(\.glb)$/, '$1')),
  );
  expect(missing, 'add a row to public/models/CREDITS.md').toEqual([]);
});

test('every credit row names a file that ships', () => {
  const stale = [...listed].filter((f) => !shipped.includes(f));
  expect(stale, 'remove the row or restore the file').toEqual([]);
});
