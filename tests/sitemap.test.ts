import { expect, test } from '@rstest/core';
import type { GameManifest } from '../src/portal/manifest';
import { robotsTxt, sitemapUrls, sitemapXml } from '../src/portal/sitemap';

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
});
