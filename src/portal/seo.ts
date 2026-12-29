/**
 * Search / link-preview tags of the public site (rsbuild.config.ts): canonical links, Open Graph, JSON-LD and the
 * portal's no-script game list. Absolute URLs, `base` ends with "/". Keep this file free of DOM / browser imports.
 */
import type { GameManifest } from './manifest';

export const gameUrl = (base: string, m: GameManifest) =>
  `${base}games/${m.id}/`;

/** Who made the games, for the structured data and llms.txt. */
export const AUTHOR = {
  '@type': 'Person',
  name: 'Deni S.',
  url: 'https://deni.io/',
};

/** JSON-LD of the portal page. */
export function portalJsonLd(base: string, name: string, description: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name,
    url: base,
    description,
    author: AUTHOR,
  };
}

/** JSON-LD of one game's play page (`thumbnail.jpg` sits next to it, see rsbuild.config.ts). */
export function gameJsonLd(base: string, m: GameManifest) {
  const url = gameUrl(base, m);
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoGame',
    name: m.title,
    description: m.description,
    url,
    author: AUTHOR,
    image: `${url}thumbnail.jpg`,
    genre: m.genre,
    applicationCategory: 'Game',
    operatingSystem: 'Any (web browser)',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };
}

/** `<` as < so a description can never close the script tag. */
export const jsonLdText = (data: object) =>
  JSON.stringify(data).replace(/</g, '\\u003c');

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The portal's <noscript> text: what it is plus a link to every released game (own-site games included). */
export function portalNoscript(
  description: string,
  games: readonly { title: string; description: string; href: string }[],
): string {
  const items = games
    .map(
      (g) =>
        `<li><a href="${g.href}">${esc(g.title)}</a>: ${esc(g.description)}</li>`,
    )
    .join('');
  return `<h1>Mini Games</h1><p>${esc(description)}</p><p>Turn on JavaScript to play.</p><ul>${items}</ul>`;
}
