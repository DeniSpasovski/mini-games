import { installThumbnailCapture } from '../../../shared/thumbnail';
import { HoleGame, prepareGame } from '../game/hole-game';
import { installMobileGuards } from '../game/ios';
import '../game/ui-tokens.css';
import '../game/hole.css';

installMobileGuards();
const root = document.getElementById('root')!;
await prepareGame();
const game = new HoleGame(root);
installThumbnailCapture('hole', () => game.captureCanvas());
(window as unknown as { __hole: unknown }).__hole = {
  game,
  get sim() {
    return game.sim;
  },
  benchmark: (n = 240) => game.benchmark(n),
  advance: (s: number, fps = 30) => game.advance(s, fps),
  setLevel: (n: number) => game.sim.setLevel(n),
};
