// Claude Code PostToolUse hook (.claude/settings.json): runs Prettier on the file that was just edited, so CI's format
// check does not fail later. Reads the hook's JSON on stdin; does nothing without node_modules and never blocks an edit.
// Cloud threads in a claude.ai project do not run repo hooks (AGENTS.md "Checking a change").
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const prettier = join(root, 'node_modules/prettier/bin/prettier.cjs');
const file = JSON.parse(readFileSync(0, 'utf8')).tool_input?.file_path;
if (file && existsSync(file) && existsSync(prettier)) {
  // the checkout the file is in (a worktree has its own .prettierignore); files outside one are left alone
  let dir = dirname(resolve(file));
  while (!existsSync(join(dir, '.prettierignore')) && dirname(dir) !== dir)
    dir = dirname(dir);
  if (existsSync(join(dir, '.prettierignore')))
    spawnSync(
      process.execPath,
      [prettier, '--write', '--cache', '--ignore-unknown', resolve(file)],
      { cwd: dir, stdio: 'ignore' },
    );
}
