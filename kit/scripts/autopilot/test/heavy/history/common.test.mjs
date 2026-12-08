import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { historyOf } from '../../../heavy/history/store.mjs';
import { MINUTE, check, entry, tempFolder } from './support.mjs';

const folder = realpathSync(tempFolder());
after(() => rmSync(folder, { recursive: true, force: true }));

const git = (cwd, ...args) => {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
};

test('TC-run-history-06 a second worktree sees the run recorded from the first', () => {
  const first = join(folder, 'first');
  const second = join(folder, 'second');
  git(folder, 'init', '-q', first);
  git(first, 'commit', '-q', '--allow-empty', '-m', 'start');
  git(first, 'worktree', 'add', '-q', second, '-b', 'other');
  const node = check('node --test');
  assert.equal(historyOf(first).record(node, entry('passed', 28)), true);
  assert.equal(historyOf(second).limit(node, 30 * MINUTE), 35 * MINUTE);
});
