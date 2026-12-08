import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { lessonsFile } from '../../../heavy/lessons/store.mjs';
import { tempFolder } from './support.mjs';

const folder = realpathSync(tempFolder());
after(() => rmSync(folder, { recursive: true, force: true }));

const git = (cwd, ...args) => {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
};

test('TC-method-lessons-05 two worktrees of one repository resolve to the same lessons file', () => {
  const first = join(folder, 'first');
  const second = join(folder, 'second');
  git(folder, 'init', '-q', first);
  git(first, 'commit', '-q', '--allow-empty', '-m', 'start');
  git(first, 'worktree', 'add', '-q', second, '-b', 'other');
  assert.equal(lessonsFile(first), lessonsFile(second));
});
