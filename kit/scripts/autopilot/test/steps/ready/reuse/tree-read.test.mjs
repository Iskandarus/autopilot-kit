import { TEMP } from '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { cleanHeadTree } from '../../../../checks/reuse.mjs';
import { logEvent } from '../../../../run/events.mjs';
import { startJournal } from '../../../../run/journal.mjs';
import { BRANCH, ISSUE, PR, SIX, arrange, readJson } from '../support.mjs';

let world;

afterEach(() => world?.service.close());

const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

function writeFile(folder, path, text) {
  mkdirSync(join(folder, path, '..'), { recursive: true });
  writeFileSync(join(folder, path), text);
}

function commit(folder, message) {
  gitIn(folder, 'add', '-A');
  gitIn(folder, 'commit', '-q', '-m', message);
  return gitIn(folder, 'rev-parse', 'HEAD');
}

function initRepository(root) {
  mkdirSync(root, { recursive: true });
  gitIn(root, 'init', '-q');
  gitIn(root, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) gitIn(root, 'config', key, value);
  writeFile(root, 'app/lib/a.dart', 'void main() {}\n');
  return commit(root, 'Start');
}

test('TC-spawn-without-shell-06 cleanHeadTree reads the tree of a clean HEAD through git and null for a dirty worktree', () => {
  const folder = join(mkdtempSync(join(TEMP, 'tree-read-')), 'repo');
  const head = initRepository(folder);
  const tree = gitIn(folder, 'rev-parse', 'HEAD^{tree}');

  assert.match(tree, /^[0-9a-f]{40}$/);
  assert.equal(cleanHeadTree(folder, { head }), tree);

  writeFile(folder, 'app/lib/a.dart', 'void main() { print(1); }\n');
  assert.equal(cleanHeadTree(folder, { head }), null);
});

test('TC-spawn-without-shell-06 the checks step records the real tree of the worktree and a following ready reuses the green checks', async () => {
  world = await arrange({ begun: false });
  const { root } = world.context;
  initRepository(root);
  const origin = join(root, '..', 'origin.git');
  gitIn(root, 'clone', '-q', '--bare', root, origin);
  gitIn(root, 'remote', 'add', 'origin', origin);
  gitIn(root, 'fetch', '-q', 'origin');
  gitIn(root, 'worktree', 'add', '-q', '-b', BRANCH, world.worktree);
  world.github.realGit = true;
  logEvent(root, 'begin', { issue: ISSUE, branch: BRANCH, worktree: world.worktree }, startJournal(root));
  writeFile(world.worktree, 'app/lib/a.dart', 'void main() { print(1); }\n');
  const head = commit(world.worktree, 'Change a');
  const tree = gitIn(world.worktree, 'rev-parse', 'HEAD^{tree}');
  world.github.pulls[PR].head = head;

  const checked = await world.checks();

  assert.equal(checked.ok, true, checked.reason);
  assert.equal(checked.tree, tree);
  assert.equal(checked.commit, head);
  assert.equal(cleanHeadTree(world.worktree, { head }), tree);
  const record = readJson(join(gitIn(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'autopilot', 'checks', `${ISSUE}.json`));
  assert.equal(record.tree, tree);

  world.forget();
  const result = await world.ready();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.reused.map(({ name }) => name), SIX);
  assert.deepEqual(world.ran(), []);
});
