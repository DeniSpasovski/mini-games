import { expect, test } from '@rstest/core';
import type { GameManifest } from '../src/portal/manifest';
import { gameJsonLd, jsonLdText, portalNoscript } from '../src/portal/seo';

const BASE = 'https://games.deni.io/';
const game: GameManifest = {
  id: 'rally',
  title: 'Gravel Rally',
  description: 'Stages',
  genre: 'Rally',
  pages: [],
};

test('game JSON-LD points at the play page and its link preview', () => {
  const ld = gameJsonLd(BASE, game);
  expect(ld.url).toBe('https://games.deni.io/games/rally/');
  expect(ld.image).toBe('https://games.deni.io/games/rally/og-image.jpg');
  expect(ld['@type']).toBe('VideoGame');
});

test('JSON-LD text cannot close its script tag; no-script text escapes titles', () => {
  expect(jsonLdText({ a: '</script>' })).not.toContain('</script>');
  const html = portalNoscript('d', [
    { title: 'A & B', description: '<x>', href: BASE },
  ]);
  expect(html).toContain('A &amp; B');
  expect(html).toContain('&lt;x&gt;');
});
