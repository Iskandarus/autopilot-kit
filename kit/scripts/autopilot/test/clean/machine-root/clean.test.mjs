import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { TEMP } from '../../support/temp.mjs';
import { initRepo, withFolder, withRoot } from '../../parallel/machine-root/support.mjs';
import { HOUR_MS, gitIn, makeRepo, put, snapshot, touch } from '../support.mjs';

const MINUTE_MS = 60 * 1000;
const ISSUE = 7301;

let service;

afterEach(async () => {
  replaceRunner(null);
  await service?.close();
  service = null;
});

function leftovers() {
  const repos = makeRepo();
  const old = join(repos.wt, 'ops-old');
  put(join(old, 'build', 'a.bin'), 300);
  touch(old, 2 * HOUR_MS);
  const machine = join(repos.base, 'machine');
  const folder = join(machine, 'example-wt');
  mkdirSync(folder, { recursive: true });
  const at = (name) => join(folder, name);
  put(join(at('ops-gone'), 'build', 'b.bin'), 2048);
  put(join(at('docs-new'), 'draft.md'), 5);
  put(join(at('notes'), 'n.md'), 7);
  put(at('stray.log'), 10);
  put(at('.hidden'), 3);
  gitIn(repos.root, 'worktree', 'add', '-q', '--detach', at('flutter-live'), 'HEAD');
  for (const name of ['ops-gone', 'notes', 'stray.log', '.hidden']) touch(at(name), 2 * HOUR_MS);
  touch(at('docs-new'), MINUTE_MS);
  return { ...repos, old, machine, at };
}

test('TC-machine-worktrees-root-03 with the variable set clean --yes lists and removes only inside the machine folder', async () => {
  const repos = leftovers();

  const answer = await withRoot(repos.machine, () => steps.clean(repos.context, ['--yes']));

  assert.equal(answer.ok, true);
  assert.deepEqual(answer.removed, [repos.at('ops-gone'), repos.at('stray.log')]);
  assert.equal(answer.freedBytes, 2048 + 10);
  assert.deepEqual(answer.kept, [{ path: repos.at('docs-new'), reason: 'recent' }, { path: repos.at('notes'), reason: 'unknown' }]);
  assert.equal(existsSync(join(repos.at('flutter-live'), 'app', 'tracked.txt')), true);
  assert.equal(existsSync(repos.at('.hidden')), true);
  assert.equal(existsSync(join(repos.old, 'build', 'a.bin')), true);
  assert.equal(answer.listed.some(({ path }) => path === repos.old), false);
});

test('TC-machine-worktrees-root-03 with the variable unset the same run lists only the folder beside the project', async () => {
  const repos = leftovers();

  const answer = await withRoot(undefined, () => steps.clean(repos.context, ['--yes']));

  assert.equal(answer.ok, true);
  assert.deepEqual(answer.listed.map(({ path }) => path), [repos.old]);
  assert.deepEqual(answer.removed, [repos.old]);
  for (const name of ['ops-gone', 'docs-new', 'notes', 'stray.log', '.hidden', 'flutter-live']) assert.equal(existsSync(repos.at(name)), true, name);
});

const mainInside = [
  ['the folder holds the main folder', (base) => base, '../projects', 'holds the main folder'],
  ['the folder is the main folder', (base) => join(base, 'projects'), '../main', 'is the main folder'],
];

for (const [name, value, folder, says] of mainInside) {
  test(`TC-machine-worktrees-root-04 when ${name} clean --yes and begin refuse and nothing is removed or added`, async () => {
    const base = mkdtempSync(join(TEMP, 'main-inside-'));
    const { root } = initRepo(join(base, 'projects', 'main'));
    const neighbour = join(base, 'projects', 'docs-archive');
    put(join(neighbour, 'old.md'), 40);
    touch(neighbour, 2 * HOUR_MS);
    writeFileSync(join(root, 'notes.log'), 'main file\n');
    touch(join(root, 'notes.log'), 2 * HOUR_MS);
    service = await fakeService({ rows: [{ issue: ISSUE, title: 'A task' }] });
    fakeGitHub({ realGit: true, board: { [ISSUE]: 'Todo' } });
    const context = { root, stateDir: join(base, 'state'), service: connect({ url: service.url, token: service.token }) };
    const before = { files: snapshot(base), worktrees: gitIn(root, 'worktree', 'list', '--porcelain') };

    const [cleaned, begun] = await withFolder(folder, () => withRoot(value(base), async () => [
      await steps.clean(context, ['--yes']),
      await steps.begin(context, [String(ISSUE), 'ops/new-task']),
    ]));

    for (const answer of [cleaned, begun]) {
      assert.equal(answer.ok, false);
      assert.ok(answer.reason.includes('AUTOPILOT_WORKTREES_ROOT'), answer.reason);
      assert.ok(answer.reason.includes(says), answer.reason);
    }
    assert.equal(existsSync(join(neighbour, 'old.md')), true);
    assert.equal(existsSync(join(root, 'notes.log')), true);
    assert.deepEqual({ files: snapshot(base), worktrees: gitIn(root, 'worktree', 'list', '--porcelain') }, before);
  });
}
