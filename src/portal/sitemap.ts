/**
 * sitemap.xml + robots.txt of the public site, written by rsbuild.config.ts into the portal's dist root.
 * Lists the portal and the play page of every released game hosted here (not tool pages, not games on their own `url`).
 * Keep this file free of DOM / browser imports.
 */
import type { GameManifest } from './manifest';
import type { ReleaseEntry } from '../shared/release';

/** Absolute URLs (base ends with "/"): the portal, then each released game's play page, in portal card order. */
export function sitemapUrls(
  manifests: readonly GameManifest[],
  list: readonly ReleaseEntry[],
  base: string,
): string[] {
  const games = list
    .filter((e) => !e.hideInProd)
    .map((e) => manifests.find((m) => m.id === e.id))
    .filter((m): m is GameManifest => !!m && !m.url)
    .filter((m) => m.pages.some((p) => p.id === 'play'))
    .map((m) => `${base}games/${m.id}/`);
  return [base, ...games];
}

export function sitemapXml(urls: readonly string[]): string {
  const rows = urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`;
}

export function robotsTxt(base: string): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${base}sitemap.xml\n`;
}
