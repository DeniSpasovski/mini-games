/**
 * sitemap.xml, robots.txt + llms.txt of the public site, written by rsbuild.config.ts into the portal's dist root.
 * Lists the portal and the play page of every released game hosted here (not tool pages, not games on their own `url`).
 * Keep this file free of DOM / browser imports.
 */
import type { GameManifest } from './manifest';
import type { ReleaseEntry } from '../shared/release';
import { AUTHOR, gameUrl } from './seo';

/** Released games with a play page hosted here, in portal card order. */
function releasedGames(
  manifests: readonly GameManifest[],
  list: readonly ReleaseEntry[],
): GameManifest[] {
  return list
    .filter((e) => !e.hideInProd)
    .map((e) => manifests.find((m) => m.id === e.id))
    .filter((m): m is GameManifest => !!m && !m.url)
    .filter((m) => m.pages.some((p) => p.id === 'play'));
}

/** Absolute URLs (base ends with "/"): the portal, then each released game's play page. */
export function sitemapUrls(
  manifests: readonly GameManifest[],
  list: readonly ReleaseEntry[],
  base: string,
): string[] {
  return [base, ...releasedGames(manifests, list).map((m) => gameUrl(base, m))];
}

export function sitemapXml(urls: readonly string[]): string {
  const rows = urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`;
}

/** Content-Signal: search engines may index the site, AI training is not allowed (a request only). */
export function robotsTxt(base: string): string {
  return `User-agent: *\nContent-Signal: search=yes, ai-train=no\nAllow: /\n\nSitemap: ${base}sitemap.xml\n`;
}

/** Short site summary for AI tools (https://llmstxt.org): the same games as the sitemap. */
export function llmsTxt(
  manifests: readonly GameManifest[],
  list: readonly ReleaseEntry[],
  base: string,
  description: string,
): string {
  const games = releasedGames(manifests, list)
    .map((m) => `- [${m.title}](${gameUrl(base, m)}): ${m.description}`)
    .join('\n');
  return `# Mini Games\n\n> ${description}\n\nMade by [${AUTHOR.name}](${AUTHOR.url}).\n\n## Games\n\n${games}\n`;
}
