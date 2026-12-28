import { defineConfig, js, ts } from '@rslint/core';

// Sim / world code must stay deterministic and DOM-free so replays, tests and
// headless bakes give the same result; effects in game/ may use Math.random.
const noRandom = {
  'no-restricted-properties': [
    'error',
    {
      object: 'Math',
      property: 'random',
      message: 'Use a seeded RNG: this code must be deterministic.',
    },
  ],
};

export default defineConfig([
  js.configs.recommended,
  ts.configs.recommended,
  {
    files: [
      'src/games/rally/world/**',
      'src/games/rally/maps/**',
      'src/games/rally/physics/**',
      'src/games/hole/sim/**',
      'src/games/kaboom/sim/**',
      'src/games/click-click-connect/sim/**',
    ],
    rules: noRandom,
  },
  {
    files: ['src/games/rally/physics/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'document', message: 'Physics runs headless: no DOM.' },
        { name: 'window', message: 'Physics runs headless: no DOM.' },
      ],
    },
  },
]);
