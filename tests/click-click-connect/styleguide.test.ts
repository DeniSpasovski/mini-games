import { readFileSync } from 'node:fs';
import { expect, test } from '@rstest/core';

const game = 'src/games/click-click-connect';
const read = (file: string) => readFileSync(`${game}/${file}`, 'utf8');
const LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\([^)]*\)/gi;

test('connect.css takes every colour from the tokens', () => {
  const css = read('game/connect.css').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css.match(LITERAL) ?? []).toEqual([]);
});

test('every token connect.css uses exists', () => {
  const tokens =
    read('game/ui-tokens.css') +
    readFileSync('src/games/hole/game/ui-tokens.css', 'utf8');
  const used = new Set(
    (read('game/connect.css') + read('game/card.ts')).match(
      /var\(--(?:ccc|hg)-[\w-]+/g,
    ),
  );
  expect(used.size).toBeGreaterThan(20);
  for (const u of used) expect(tokens).toContain(`${u.slice(4)}:`);
});

test('the style guide lists every colour of the game, and a swatch shows it', () => {
  const guide = read('STYLEGUIDE.md');
  const swatches = [...guide.matchAll(/\]\((styleguide\/[\w-]+\.svg)\)/g)]
    .map((m) => read(m[1]))
    .join('');
  const colours = read('game/ui-tokens.css').match(/#[0-9a-f]{6}\b/g)!;
  expect(colours.length).toBeGreaterThan(10);
  for (const c of colours) {
    expect(guide).toContain(`\`${c}\``);
    expect(swatches).toContain(`"${c}"`);
  }
});
