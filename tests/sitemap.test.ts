import { expect, test } from '@rstest/core';
import type { GameManifest } from '../src/portal/manifest';
import {
  llmsTxt,
  robotsTxt,
  sitemapUrls,
  sitemapXml,
} from '../src/portal/sitemap';

const BASE = 'https://games.deni.io/';
const page = (id: string) => ({ id, entry: `${id}.ts`, title: id, label: id });
const game = (id: string, extra: Partial<GameManifest> = {}): GameManifest => ({
  id,
  title: id,
  description: '',
  pages: [page('play'), page('map-viewer')],
  ...extra,
});

test('sitemap lists the portal and each released game play page, nothing else', () => {
  const urls = sitemapUrls(
    [
      game('rally'),
      game('hole'),
      game('wip'),
      game('away', { url: 'https://example.com/', pages: [] }),
    ],
    [
      { id: 'rally' },
      { id: 'hole' },
      { id: 'wip', hideInProd: true },
      { id: 'away' },
    ],
    BASE,
  );
  expect(urls).toEqual([BASE, `${BASE}games/rally/`, `${BASE}games/hole/`]);
});

test('sitemap.xml and robots.txt point at the production site', () => {
  const xml = sitemapXml([BASE, `${BASE}games/rally/`]);
  expect(xml).toContain('<loc>https://games.deni.io/games/rally/</loc>');
  expect(robotsTxt(BASE)).toContain(
    'Sitemap: https://games.deni.io/sitemap.xml',
  );
  expect(robotsTxt(BASE)).toContain('Content-Signal: search=yes, ai-train=no');
});

test('llms.txt names the author and lists released games only', () => {
  const txt = llmsTxt(
    [game('rally'), game('wip')],
    [{ id: 'rally' }, { id: 'wip', hideInProd: true }],
    BASE,
    'Browser games',
  );
  expect(txt).toContain('Made by [Deni S.](https://deni.io/).');
  expect(txt).toContain('- [rally](https://games.deni.io/games/rally/)');
  expect(txt).not.toContain('wip');
});
