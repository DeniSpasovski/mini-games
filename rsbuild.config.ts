import {
  defineConfig,
  type EnvironmentConfig,
  type RsbuildPlugin,
} from '@rsbuild/core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meshoptGlb } from './scripts/car-model/glb-meshopt.mjs';
import { resolveGamePage, type GameManifest } from './src/portal/manifest';
import { GAME_LIST } from './src/portal/release';
import {
  llmsTxt,
  robotsTxt,
  sitemapUrls,
  sitemapXml,
} from './src/portal/sitemap';
import {
  gameJsonLd,
  gameUrl,
  jsonLdText,
  portalJsonLd,
  portalNoscript,
} from './src/portal/seo';

/**
 * One Rsbuild environment per game + one for the portal, so every game builds
 * into its own self-contained folder (html, js, css, images, models, icons):
 *
 * - `src/portal/index.ts`            -> dist/index.html (environment "portal")
 * - `src/games/<id>/game.json`       -> every `pages[].entry` becomes
 *                                       dist/games/<id>/<page>.html (environment "<id>")
 *
 * Nothing is shared between the folders (each game has its own copy of three.js),
 * so one game can be rebuilt + uploaded without touching the others:
 * `npm run build -- --environment rally` only rewrites dist/games/rally/.
 *
 * Adding a game = drop a folder with a game.json into src/games. No edits here.
 * A game with a `url` is hosted elsewhere: only its portal card, no environment.
 */
const root = path.dirname(fileURLToPath(import.meta.url));
const gamesDir = path.resolve(root, 'src/games');

function readManifests(): GameManifest[] {
  if (!fs.existsSync(gamesDir)) return [];
  return fs
    .readdirSync(gamesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(gamesDir, d.name, 'game.json'))
    .filter((f) => fs.existsSync(f))
    .map((f) => JSON.parse(fs.readFileSync(f, 'utf8')) as GameManifest);
}

const manifests = readManifests();

/**
 * Optional imported car models (public/models/cars/*.glb|gltf). Listed at build
 * time so the game only requests files that exist. The dev server restarts by
 * itself when a model is added / removed (dev.watchFiles below).
 */
const carModelDir = path.resolve(root, 'public/models/cars');
const carModelFiles = fs.existsSync(carModelDir)
  ? fs.readdirSync(carModelDir).filter((f) => /.(glb|gltf)$/i.test(f))
  : [];

const musicDir = path.resolve(root, 'sources/music');
const musicFiles = fs.existsSync(musicDir) ? fs.readdirSync(musicDir) : [];

/**
 * Game-only files that live in the root public/ folder: copied into that game's
 * folder only (dist/games/<id>/<to>), never into the portal or other games.
 * Car GLBs are meshopt-compressed on the way (dev server too; scripts/car-model/glb-meshopt.mjs):
 * about half the download, git keeps the plain files the model scripts and tests read.
 */
type CopyTransform = (input: Buffer, file: string) => Buffer | Promise<Buffer>;
const gamePublicFiles: Record<
  string,
  { from: string; to: string; transform?: CopyTransform }[]
> = {
  rally: [
    {
      from: 'public/models',
      to: 'models',
      transform: (input, file) =>
        file.endsWith('.glb') ? meshoptGlb(input) : input,
    },
    // Menu music (src/games/rally/game/menu-music.ts): git-ignored (Pixabay licence: no standalone redistribution),
    // so the folder is optional (missing or empty) and a CI checkout builds without it.
    ...(musicFiles.length ? [{ from: musicDir, to: 'music' }] : []),
  ],
};

/**
 * UI fonts a game's play page fetches along with the HTML. Left to the stylesheet they are only asked for once the menu is
 * on screen, which then shows the system font for a moment. File names are unhashed (output.filename.font).
 */
const gameFonts: Record<string, string[]> = {
  rally: [
    'barlow-condensed-latin-600-normal',
    'barlow-condensed-latin-700-normal',
    'barlow-condensed-latin-700-italic',
    'barlow-condensed-latin-800-italic',
    'barlow-latin-500-normal',
    'barlow-latin-600-normal',
  ],
};

function fontPreloads(game: string) {
  return (gameFonts[game] ?? []).map((name) => {
    const file = path.join(gamesDir, game, 'assets/fonts', `${name}.woff2`);
    if (!fs.existsSync(file)) throw new Error(`missing font ${file}`);
    return {
      tag: 'link',
      attrs: {
        rel: 'preload',
        href: `static/font/${name}.woff2`,
        as: 'font',
        type: 'font/woff2',
        // Fonts are always fetched in CORS mode: without it the file downloads twice.
        crossorigin: true,
      },
    };
  });
}

const NO_ZOOM_VIEWPORT =
  'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';

/**
 * Per-game meta overrides, by page (entry name inside the game folder: "index" = play page).
 * Rally on a phone / iPad: on-screen pedals, so no double-tap / pinch zoom.
 * Hole: fixed viewport on the play page only, own theme colour on every page.
 */
const gameMeta: Record<string, (page: string) => Record<string, string>> = {
  rally: (page) => (page === 'index' ? { viewport: NO_ZOOM_VIEWPORT } : {}),
  kaboom: (page) => ({
    ...(page === 'index' ? { viewport: NO_ZOOM_VIEWPORT } : {}),
    'theme-color': '#bfdcea',
  }),
  'click-click-connect': (page) => ({
    ...(page === 'index' ? { viewport: NO_ZOOM_VIEWPORT } : {}),
    'theme-color': '#4f9a4a',
  }),
  // Only the play page locks zoom; the item / map viewer and balance pages are tools that need pinch zoom.
  hole: (page) => ({
    ...(page === 'index' ? { viewport: NO_ZOOM_VIEWPORT } : {}),
    'theme-color': '#7cc66a',
  }),
};

// Every page can be added to the iPad / phone home screen as a full-screen app.
// A `meta` function / object replaces Rsbuild's defaults, so charset + viewport are repeated here:
// without <meta charset> hosts guess Windows-1252 and "‹" / "▶" show up as "â€¹" / "â-¶".
const baseMeta = {
  charset: { charset: 'UTF-8' },
  viewport: 'width=device-width, initial-scale=1.0',
  'apple-mobile-web-app-capable': 'yes',
  'mobile-web-app-capable': 'yes',
  'apple-mobile-web-app-title': 'Mini Games',
  'apple-mobile-web-app-status-bar-style': 'black-translucent',
  'theme-color': '#111418',
};

const appleTouchIcon = {
  tag: 'link',
  attrs: { rel: 'apple-touch-icon', href: 'icons/apple-touch-icon.png' },
};

/**
 * Link previews (Open Graph) for the portal. Crawlers want absolute URLs, so they point at the public site
 * (README); `public/og-image.jpg` is a 1200x630 shot of the home page (retake it when the look changes).
 */
const PORTAL_URL = 'https://games.deni.io/';
const PORTAL_DESCRIPTION =
  'Browser games built with three.js: a gravel rally on real roads, a hole that swallows a toy city and an animal demolition arena. Free to play, no accounts, no ads.';
const og = (property: string, content: string) => ({ property, content });
const portalMeta = {
  ...baseMeta,
  description: PORTAL_DESCRIPTION,
  'og:type': og('og:type', 'website'),
  'og:site_name': og('og:site_name', 'Mini Games'),
  'og:title': og('og:title', 'Mini Games'),
  'og:description': og('og:description', PORTAL_DESCRIPTION),
  'og:url': og('og:url', PORTAL_URL),
  'og:image': og('og:image', `${PORTAL_URL}og-image.jpg`),
  'og:image:width': og('og:image:width', '1200'),
  'og:image:height': og('og:image:height', '630'),
  'twitter:card': 'summary_large_image',
};

/** sitemap.xml, robots.txt + llms.txt next to the portal's index.html (src/portal/sitemap.ts). */
const sitemapPlugin: RsbuildPlugin = {
  name: 'mini-games:sitemap',
  setup(api) {
    api.processAssets({ stage: 'additional' }, ({ compilation, sources }) => {
      const urls = sitemapUrls(manifests, GAME_LIST, PORTAL_URL);
      compilation.emitAsset(
        'sitemap.xml',
        new sources.RawSource(sitemapXml(urls)),
      );
      compilation.emitAsset(
        'robots.txt',
        new sources.RawSource(robotsTxt(PORTAL_URL)),
      );
      compilation.emitAsset(
        'llms.txt',
        new sources.RawSource(
          llmsTxt(manifests, GAME_LIST, PORTAL_URL, PORTAL_DESCRIPTION),
        ),
      );
    });
  },
};

const portalEnvironment: EnvironmentConfig = {
  plugins: [sitemapPlugin],
  source: { entry: { index: './src/portal/index.ts' } },
  output: {
    distPath: { root: 'dist' },
    // Rebuilding the portal must not wipe the game folders.
    cleanDistPath: { keep: [/[\\/]dist[\\/]games[\\/]/] },
    copy: [
      { from: 'public/icons', to: 'icons' },
      { from: 'public/manifest.webmanifest' },
      { from: 'public/og-image.jpg' },
      // Service worker at the root so its scope covers the games too (src/shared/offline.ts).
      { from: 'public/sw.js' },
    ],
  },
  html: {
    title: 'Mini Games',
    // Only adds <html lang="en"> to Rsbuild's default template.
    template: './src/portal/index.html',
    meta: portalMeta,
    // PWA manifest + iOS home-screen icon. Rsbuild turns these into page-relative
    // URLs (assetPrefix 'auto'), so they work from any sub-folder.
    tags: [
      { tag: 'link', attrs: { rel: 'manifest', href: 'manifest.webmanifest' } },
      appleTouchIcon,
      // One indexed address (not the GitHub Pages copy), site data for search, text for crawlers without JavaScript.
      {
        tag: 'link',
        attrs: { rel: 'canonical', href: PORTAL_URL },
        publicPath: false,
      },
      {
        tag: 'script',
        attrs: { type: 'application/ld+json' },
        children: jsonLdText(
          portalJsonLd(PORTAL_URL, 'Mini Games', PORTAL_DESCRIPTION),
        ),
      },
      {
        tag: 'noscript',
        append: true,
        head: false,
        children: portalNoscript(
          PORTAL_DESCRIPTION,
          GAME_LIST.filter((e) => !e.hideInProd).flatMap((e) => {
            const m = manifests.find((x) => x.id === e.id);
            return m
              ? [
                  {
                    title: m.title,
                    description: m.description,
                    href: m.url ?? gameUrl(PORTAL_URL, m),
                  },
                ]
              : [];
          }),
        ),
      },
    ],
  },
};

function gameEnvironment(m: GameManifest): EnvironmentConfig {
  const entry: Record<string, string> = {};
  const titles: Record<string, string> = {};
  for (const p of m.pages) {
    // Entry names are relative to the game folder: "index" (play) or the page id.
    const name = resolveGamePage(m.id, p).entryName.slice(
      `games/${m.id}/`.length,
    );
    entry[name] = `./src/games/${m.id}/${p.entry}`;
    titles[name] = p.title;
  }
  return {
    source: { entry },
    output: {
      distPath: { root: `dist/games/${m.id}` },
      copy: [
        { from: 'public/icons/apple-touch-icon.png', to: 'icons' },
        // Link preview of the play page: the game's own 1280x720 thumbnail.
        { from: `src/games/${m.id}/thumbnail.jpg`, to: 'thumbnail.jpg' },
        ...(gamePublicFiles[m.id] ?? []),
      ],
    },
    html: {
      title: ({ entryName }) => titles[entryName] ?? m.title,
      meta: ({ entryName }) => ({
        ...baseMeta,
        ...gameMeta[m.id]?.(entryName),
        // Play page: description + link preview. Tool pages (viewers, benchmarks) stay out of search results.
        ...(entryName === 'index'
          ? {
              description: m.description,
              'og:type': og('og:type', 'website'),
              'og:site_name': og('og:site_name', 'Mini Games'),
              'og:title': og('og:title', m.title),
              'og:description': og('og:description', m.description),
              'og:url': og('og:url', gameUrl(PORTAL_URL, m)),
              'og:image': og(
                'og:image',
                `${gameUrl(PORTAL_URL, m)}thumbnail.jpg`,
              ),
              'og:image:width': og('og:image:width', '1280'),
              'og:image:height': og('og:image:height', '720'),
              'twitter:card': 'summary_large_image',
            }
          : { robots: 'noindex' }),
      }),
      tags: [
        // The installed home-screen app is the whole portal: game pages link the
        // portal's manifest (two folders up, like the "All games" button). A game
        // hosted on its own just gets a harmless 404 for it.
        {
          tag: 'link',
          attrs: { rel: 'manifest', href: '../../manifest.webmanifest' },
          publicPath: false,
        },
        appleTouchIcon,
        // Play page only: canonical address + site data for search.
        (tags, { entryName }) =>
          entryName === 'index'
            ? [
                ...tags,
                // After <meta charset>, which must stay in the first 1 KB of the page.
                ...fontPreloads(m.id),
                {
                  tag: 'link',
                  attrs: { rel: 'canonical', href: gameUrl(PORTAL_URL, m) },
                  publicPath: false,
                },
                {
                  tag: 'script',
                  attrs: { type: 'application/ld+json' },
                  children: jsonLdText(gameJsonLd(PORTAL_URL, m)),
                },
              ]
            : tags,
      ],
    },
  };
}

/**
 * `npm run dev:noreload` (`--env-mode noreload`): the dev server without HMR / live reload, so a page being debugged,
 * benchmarked or baking stage cards is never reloaded by file edits (other sessions, tools writing into src/).
 * Reload by hand to pick up changes.
 */
export default defineConfig(({ envMode, command }) => ({
  environments: {
    portal: portalEnvironment,
    ...Object.fromEntries(
      manifests.filter((m) => !m.url).map((m) => [m.id, gameEnvironment(m)]),
    ),
  },
  source: {
    // Domain lock (allowed hosts in src/site.config.ts) runs before every page,
    // then the cookie banner / Google Analytics loader (src/shared/consent.ts).
    preEntry: ['./src/shared/host-guard.ts', './src/shared/consent-boot.ts'],
    define: {
      __CAR_MODEL_FILES__: JSON.stringify(carModelFiles),
      __MUSIC_FILES__: JSON.stringify(musicFiles),
      // `npm run build:test` (`--env-mode test`): the published build also offers the TEST cars / maps (release.ts).
      __TEST_BUILD__: JSON.stringify(envMode === 'test'),
      // New on every production build: the key of the rally's disk cache of generated data (world/gen-cache.ts), so a
      // changed generator or map never reads an old entry. A dev server's (`dev-` + its start) is off unless asked for.
      __BUILD_ID__: JSON.stringify(
        `${command === 'build' ? '' : 'dev-'}${Date.now().toString(36)}`,
      ),
    },
  },
  output: {
    // Relative asset URLs so the build works from any sub-folder
    // (e.g. https://example.com/games/), not only the domain root.
    // In-app links are relative too - never hard-code a leading "/".
    assetPrefix: 'auto',
    // Fonts never change: keep their file names unhashed (static/font/<name>.woff2).
    filename: { font: '[name][ext]' },
  },
  dev: {
    hmr: envMode !== 'noreload',
    liveReload: envMode !== 'noreload',
    // Page-relative URLs in dev too: every environment emits unhashed names like
    // static/js/index.js / three.js, so root "/static/..." URLs would clash between games.
    assetPrefix: 'auto',
    // The car model + music lists above are baked in at startup - restart when they change.
    watchFiles: {
      paths: [carModelDir, musicDir],
      events: ['add', 'unlink'],
      type: 'restart',
    },
  },
  html: {
    // Emitted next to each environment's pages (dist/favicon.png, dist/games/<id>/favicon.png).
    favicon: './public/favicon.png',
  },
  performance: {
    // three.js in its own long-cached chunk (one copy per game folder), its WebGPU renderer in another: only a page that
    // draws with it (src/shared/gpu/) loads that one.
    chunkSplit: {
      strategy: 'split-by-experience',
      forceSplitting: {
        'three-gpu':
          /node_modules[\\/]three[\\/]build[\\/]three\.(webgpu|tsl|nodes)/,
        three:
          /node_modules[\\/]three[\\/](?!build[\\/]three\.(webgpu|tsl|nodes))/,
      },
    },
  },
  server: {
    // public/ is still served by the dev server, but not copied as a whole on build:
    // each environment copies only the files it uses (output.copy above).
    publicDir: { name: 'public', copyOnBuild: false },
    // Dev-only helper: POST a JPEG data URL to save a game's portal thumbnail.
    // Used by the in-game "F9" capture (see src/shared/thumbnail.ts).
    setup: ({ action, server }) => {
      if (action !== 'dev') return;
      // Dev: serve the git-ignored menu music like the build copies it (dist/games/rally/music).
      server.middlewares.use('/games/rally/music', (req, res, next) => {
        const file = path.join(
          musicDir,
          path.basename(decodeURIComponent((req.url ?? '').split('?')[0])),
        );
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        res.setHeader('Content-Type', 'audio/mpeg');
        fs.createReadStream(file).pipe(res);
      });
      server.middlewares.use('/__dev/thumbnail', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const url = new URL(req.url ?? '', 'http://x');
        const game = (url.searchParams.get('game') ?? '').replace(
          /[^a-z0-9_-]/gi,
          '',
        );
        if (!game || !fs.existsSync(path.join(gamesDir, game))) {
          res.statusCode = 400;
          res.end('unknown game');
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          const b64 = body.replace(/^data:image\/\w+;base64,/, '');
          // `size=640`: the small srcset copy (src/shared/thumbnail.ts saves both).
          const name =
            url.searchParams.get('size') === '640'
              ? 'thumbnail-640.jpg'
              : 'thumbnail.jpg';
          const out = path.join(gamesDir, game, name);
          fs.writeFileSync(out, Buffer.from(b64, 'base64'));
          res.end(`saved ${path.relative(root, out)}`);
        });
      });
      // Dev-only helper: POST a JPEG data URL to save an in-game screenshot as
      // src/games/<game>/screenshots/<name>.jpg (see saveScreenshot in src/shared/thumbnail.ts).
      server.middlewares.use('/__dev/screenshot', (req, res) => {
        const url = new URL(req.url ?? '', 'http://x');
        const clean = (v: string | null) =>
          (v ?? '').replace(/[^a-z0-9_-]/gi, '');
        const game = clean(url.searchParams.get('game'));
        const name = clean(url.searchParams.get('name'));
        if (
          req.method !== 'POST' ||
          !game ||
          !name ||
          !fs.existsSync(path.join(gamesDir, game))
        ) {
          res.statusCode = 400;
          res.end('unknown game / name');
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const b64 = Buffer.concat(chunks)
            .toString('utf8')
            .replace(/^data:image\/\w+;base64,/, '');
          const dir = path.join(gamesDir, game, 'screenshots');
          fs.mkdirSync(dir, { recursive: true });
          const out = path.join(dir, `${name}.jpg`);
          fs.writeFileSync(out, Buffer.from(b64, 'base64'));
          res.end(`saved ${path.relative(root, out)}`);
        });
      });
      // Dev-only helper: save a rally stage's baked stage card (stage-select view) into
      // src/games/rally/maps/<map>/preview/<stage>.json + <stage>-<season>.jpg (see src/games/rally/tools/stage-card-bake.ts).
      server.middlewares.use('/__dev/stage-card', (req, res) => {
        const url = new URL(req.url ?? '', 'http://x');
        const map = (url.searchParams.get('map') ?? '').replace(
          /[^a-z0-9_-]/gi,
          '',
        );
        const stage = (url.searchParams.get('stage') ?? map).replace(
          /[^a-z0-9_-]/gi,
          '',
        );
        const season = (url.searchParams.get('season') ?? 'summer').replace(
          /[^a-z]/g,
          '',
        );
        const own = (url.searchParams.get('own') ?? season).replace(
          /[^a-z]/g,
          '',
        );
        const mapDir = path.join(gamesDir, 'rally', 'maps', map);
        if (req.method !== 'POST' || !map || !stage || !fs.existsSync(mapDir)) {
          res.statusCode = 400;
          res.end('unknown map');
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            json: string;
            jpeg: string;
          };
          const dir = path.join(mapDir, 'preview');
          fs.mkdirSync(dir, { recursive: true });
          // The map's own season writes the card (<stage>.json); every season writes <stage>-<season>.jpg, and the others
          // add an entry to the card's `seasons` (hash + floor colour).
          const jsonFile = path.join(dir, `${stage}.json`);
          const other = season !== own;
          type Card = {
            hash: string;
            floor: string;
            thumb?: string;
            seasons?: Record<
              string,
              { hash: string; floor: string; thumb?: string }
            >;
          };
          const baked = JSON.parse(body.json) as Card;
          let card = baked;
          if (other) {
            if (!fs.existsSync(jsonFile)) {
              res.statusCode = 400;
              res.end(`bake the ${own} card of ${stage} first`);
              return;
            }
            card = JSON.parse(fs.readFileSync(jsonFile, 'utf8')) as Card;
            card.seasons = {
              ...card.seasons,
              [season]: {
                hash: baked.hash,
                floor: baked.floor,
                thumb: baked.thumb,
              },
            };
          } else if (fs.existsSync(jsonFile)) {
            const prev = JSON.parse(fs.readFileSync(jsonFile, 'utf8')) as Card;
            if (prev.seasons) card.seasons = prev.seasons;
          }
          fs.writeFileSync(jsonFile, JSON.stringify(card));
          fs.writeFileSync(
            path.join(dir, `${stage}-${season}.jpg`),
            Buffer.from(
              body.jpeg.replace(/^data:image\/\w+;base64,/, ''),
              'base64',
            ),
          );
          res.end(`saved ${path.relative(root, dir)}`);
        });
      });
    },
  },
}));
