import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@rstest/core';
import {
  gamePagesFromManifests,
  resolveGamePage,
  type GameManifest,
} from '../src/portal/manifest';
import { GAME_LIST } from '../src/portal/release';
import { isReleased } from '../src/shared/release';

const root = path.resolve(__dirname, '..');
const gamesDir = path.join(root, 'src/games');

const gameIds = fs
  .readdirSync(gamesDir, { withFileTypes: true })
  .filter(
    (d) =>
      d.isDirectory() &&
      fs.existsSync(path.join(gamesDir, d.name, 'game.json')),
  )
  .map((d) => d.name);

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const SHELF = '#101216'; // --pt-shelf, src/portal/ui-tokens.css

/** Width and height of a JPEG from its first SOF (start of frame) segment. */
function jpegSize(file: string): [number, number] {
  const b = fs.readFileSync(file);
  for (let i = 2; i + 9 < b.length;) {
    const marker = b[i + 1];
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error(`no JPEG frame in ${file}`);
}

const readManifest = (id: string) =>
  JSON.parse(
    fs.readFileSync(path.join(gamesDir, id, 'game.json'), 'utf8'),
  ) as GameManifest;

/** Cover colours (src/portal/STYLEGUIDE.md): both or none, the accent readable on the shelf, the text on the accent. */
function checkAccent(m: GameManifest) {
  expect(!!m.accent).toBe(!!m.onAccent);
  if (m.accent && m.onAccent) {
    expect(m.accent).toMatch(/^#[0-9a-f]{6}$/i);
    expect(m.onAccent).toMatch(/^#[0-9a-f]{6}$/i);
    expect(contrast(m.accent, SHELF)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(m.onAccent, m.accent)).toBeGreaterThanOrEqual(4.5);
  }
}

test('resolveGamePage: the play page is the game root', () => {
  const page = {
    id: 'play',
    entry: 'pages/play.ts',
    title: 'T',
    label: 'Play',
  };
  expect(resolveGamePage('hole', page)).toEqual({
    ...page,
    gameId: 'hole',
    entryName: 'games/hole/index',
    href: 'games/hole/',
  });
});

test('resolveGamePage: tool pages get their own html file', () => {
  const page = {
    id: 'map-viewer',
    entry: 'pages/map-viewer.ts',
    title: 'T',
    label: 'Map viewer',
    dev: true,
    hideInProd: true,
  };
  const r = resolveGamePage('rally', page);
  expect(r.entryName).toBe('games/rally/map-viewer');
  expect(r.href).toBe('games/rally/map-viewer.html');
  expect(r.dev).toBe(true);
  expect(r.hideInProd).toBe(true);
});

test('gamePagesFromManifests: flattens all games in order', () => {
  const mk = (id: string, pages: string[]): GameManifest => ({
    id,
    title: id,
    description: '',
    pages: pages.map((p) => ({ id: p, entry: `${p}.ts`, title: p, label: p })),
  });
  const out = gamePagesFromManifests([
    mk('a', ['play', 'x']),
    mk('b', ['play']),
  ]);
  expect(out.map((p) => p.entryName)).toEqual([
    'games/a/index',
    'games/a/x',
    'games/b/index',
  ]);
  expect(gamePagesFromManifests([])).toEqual([]);
});

test('every game folder is listed once in GAME_LIST', () => {
  expect(GAME_LIST.map((g) => g.id).sort()).toEqual([...gameIds].sort());
});

test('every game folder is discovered', () => {
  expect(gameIds.length).toBeGreaterThan(0);
});

for (const id of gameIds) {
  test(`game.json (${id}) is valid and its files exist`, () => {
    const m = readManifest(id);
    expect(m.id).toBe(id);
    expect(m.title).toBeTruthy();
    expect(m.description).toBeTruthy();
    if (m.version) expect(m.version).toMatch(/^\d+\.\d+\.\d+$/);
    checkAccent(m);

    // Hosted on its own site: only the link, no pages to build.
    if (m.url) {
      expect(m.url).toMatch(/^https:\/\/[^\s"'<>]+$/);
      expect(m.pages).toEqual([]);
      return;
    }

    const ids = m.pages.map((p) => p.id);
    expect(ids).toContain('play');
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of m.pages) {
      expect(p.id).toMatch(/^[a-z0-9-]+$/);
      expect(p.title).toBeTruthy();
      expect(p.label).toBeTruthy();
      expect(fs.existsSync(path.join(gamesDir, id, p.entry))).toBe(true);
    }
    // Play is the main page; it must not be a hidden dev tool.
    const play = m.pages.find((p) => p.id === 'play')!;
    expect(play.dev).toBeFalsy();
    expect(play.hideInProd).toBeFalsy();
  });

  // A game with `hideInProd` in GAME_LIST gets its thumbnails (F9 on the dev server) when it is released:
  // thumbnail.jpg 1280x720 + thumbnail-640.jpg 640x360, the cover's srcset.
  test(`game (${id}) has portal thumbnails`, () => {
    if (!isReleased(GAME_LIST, id)) return;
    const big = path.join(gamesDir, id, 'thumbnail.jpg');
    const small = path.join(gamesDir, id, 'thumbnail-640.jpg');
    expect(jpegSize(big)).toEqual([1280, 720]);
    expect(jpegSize(small)).toEqual([640, 360]);
  });
}

test('page entry names and hrefs are unique across games', () => {
  const pages = gamePagesFromManifests(gameIds.map(readManifest));
  expect(new Set(pages.map((p) => p.entryName)).size).toBe(pages.length);
  expect(new Set(pages.map((p) => p.href)).size).toBe(pages.length);
});

test('PWA manifest: required fields and icon files exist', () => {
  const pub = path.join(root, 'public');
  const wm = JSON.parse(
    fs.readFileSync(path.join(pub, 'manifest.webmanifest'), 'utf8'),
  );
  expect(wm.name).toBeTruthy();
  expect(wm.short_name).toBeTruthy();
  expect(wm.start_url).toBe('./');
  expect(wm.display).toBe('standalone');
  for (const icon of wm.icons) {
    expect(fs.existsSync(path.join(pub, icon.src))).toBe(true);
  }
  expect(
    wm.icons.some((i: { purpose: string }) => i.purpose === 'maskable'),
  ).toBe(true);
});

test('link preview image is 1200x630', () => {
  expect(jpegSize(path.join(root, 'public/og-image.jpg'))).toEqual([1200, 630]);
});

test('every game built here has a 1200x630 link preview', () => {
  for (const id of gameIds) {
    const m = JSON.parse(
      fs.readFileSync(path.join(gamesDir, id, 'game.json'), 'utf8'),
    ) as GameManifest;
    if (m.url) continue;
    expect(jpegSize(path.join(gamesDir, id, 'og-image.jpg'))).toEqual([
      1200, 630,
    ]);
  }
});
