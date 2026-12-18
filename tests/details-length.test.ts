import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from '@rstest/core';

/**
 * AGENTS.md "Write short": a DETAILS.md is condensed, not appended to. Rally's is the core reference, so it has its
 * own caps; every other tracked DETAILS.md shares one. Bytes are capped too, so longer lines do not dodge the line cap.
 * Near a cap, condense (drop history, say each fact once) before adding.
 */
const CAPS: Record<string, { lines: number; kb: number }> = {
  'src/games/rally/DETAILS.md': { lines: 1400, kb: 180 },
};
const DEFAULT_CAP = { lines: 800, kb: 90 };

test('every DETAILS.md is within its caps', () => {
  const files = execFileSync('git', ['ls-files', '-z', '*DETAILS.md'], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean);
  expect(files).toContain('src/games/rally/DETAILS.md');
  const long = files.flatMap((f) => {
    const text = readFileSync(f, 'utf8');
    const cap = CAPS[f] ?? DEFAULT_CAP;
    const lines = text.split('\n').length;
    const kb = Math.round(Buffer.byteLength(text) / 1024);
    return lines > cap.lines || kb > cap.kb
      ? [
          `${f}: ${lines} lines, ${kb} KB (cap ${cap.lines} lines, ${cap.kb} KB)`,
        ]
      : [];
  });
  expect(long, 'condense the file before adding to it').toEqual([]);
});
