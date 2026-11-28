import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { snapshot } from '../../clean/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { caseFolder, gitIn, initRepo, withRoot } from './support.mjs';

const ISSUE = 7303;
const BRANCH = 'ops/taken';

let service;

afterEach(async () => {
  replaceRunner(null);
  await service?.close();
  service = null;
});

const sameFolder = (a, b) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

test('TC-machine-worktrees-root-07 a worktree of another repository at the computed path is refused by begin and qa-folder and left as it is', async () => {
  const t = caseFolder();
  const machine = join(t, 'machine');
  const folder = join(machine, 'example-wt');
  const { root, head } = initRepo(join(t, 'autopilot-repo-x', 'main'));
  const other = initRepo(join(t, 'other-repo', 'main'));
  const taken = join(folder, 'ops-taken');
  const qa = join(folder, 'qa-desktop');
  gitIn(other.root, 'worktree', 'add', '-q', '-b', BRANCH, taken, 'main');
  gitIn(other.root, 'worktree', 'add', '-q', '--detach', qa, 'main');
  for (const path of [taken, qa]) writeFileSync(join(path, 'untracked.txt'), 'kept');
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'A taken task' }] });
  const github = fakeGitHub({ realGit: true, board: { [ISSUE]: 'Todo' } });
  const context = { root, stateDir: join(t, 'state'), service: connect({ url: service.url, token: service.token }) };
  const before = [snapshot(taken), snapshot(qa)];
  const heads = [gitIn(taken, 'rev-parse', 'HEAD'), gitIn(qa, 'rev-parse', 'HEAD')];

  const [begun, placed] = await withRoot(machine, async () => [
    await steps.begin(context, [String(ISSUE), BRANCH]),
    await steps['qa-folder'](context, ['desktop', head]),
  ]);

  assert.equal(begun.ok, false);
  assert.ok(begun.reason.includes(taken), begun.reason);
  assert.equal(placed.ok, false);
  assert.ok(placed.reason.includes(qa), placed.reason);
  assert.deepEqual([snapshot(taken), snapshot(qa)], before);
  assert.deepEqual([gitIn(taken, 'rev-parse', 'HEAD'), gitIn(qa, 'rev-parse', 'HEAD')], heads);
  const inside = github.folders.filter(({ cwd }) => cwd && (sameFolder(cwd, taken) || sameFolder(cwd, qa)));
  assert.deepEqual(inside.filter(({ line }) => /^git (checkout|clean)/.test(line)), []);
  assert.equal(gitIn(root, 'worktree', 'list', '--porcelain').toLowerCase().includes('ops-taken'), false);
});
