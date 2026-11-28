import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { gitIn } from '../../clean/support.mjs';
import { caseFolder, servedProject, withRoot } from './support.mjs';

const KEPT = 7301;
const FRESH = 7302;
const MERGED = 7300;
const PR = 7205;
const OLD_BRANCH = 'ops/old-place';
const NEW_BRANCH = 'ops/new-place';

let service;

afterEach(async () => {
  replaceRunner(null);
  await service?.close();
  service = null;
});

async function oldPlace() {
  const base = caseFolder();
  const root = join(base, 'main');
  const project = await servedProject(root, {
    rows: [{ issue: KEPT, title: 'Kept task' }, { issue: FRESH, title: 'Fresh task' }, { issue: MERGED, title: 'Old task', status: 'owner' }],
    issues: { [MERGED]: { state: 'OPEN', labels: [] } },
    board: { [KEPT]: 'Todo', [FRESH]: 'Todo', [MERGED]: 'Waiting for owner' },
    pulls: { [PR]: { branch: OLD_BRANCH, closes: [MERGED] } },
  });
  ({ service } = project);
  const old = join(base, 'example-wt', 'ops-old-place');
  gitIn(root, 'worktree', 'add', '-q', '-b', OLD_BRANCH, old, 'origin/main');
  return { ...project, machine: join(base, 'machine'), root, old };
}

const listed = (root) => gitIn(root, 'worktree', 'list', '--porcelain');
const branchThere = (root, branch) => gitIn(root, 'branch', '--list', branch) !== '';
const merge = () => service.addEvent('merge', { issue: MERGED, pr: PR, data: { ok: true, sha: 'abc1234', refusal: null, reason: null } });

test('TC-machine-worktrees-root-05 a worktree at the old place is found by begin, new ones land under the root, and a merge removes the old one through git', async () => {
  const { context, machine, root, old } = await oldPlace();

  const result = await withRoot(machine, async () => {
    const kept = await steps.begin(context, [String(KEPT), OLD_BRANCH]);
    const fresh = await steps.begin(context, [String(FRESH), NEW_BRANCH]);
    merge();
    const next = await steps.next(context);
    return { kept, fresh, next };
  });

  assert.equal(result.kept.ok, true);
  assert.equal(result.kept.path, old);
  assert.equal(result.kept.created, false);
  assert.equal(existsSync(join(machine, 'example-wt', 'ops-old-place')), false);
  assert.equal(result.fresh.path, join(machine, 'example-wt', 'ops-new-place'));
  assert.equal(result.fresh.created, true);
  assert.equal(result.next.merged[0].worktreeNotRemoved, undefined);
  assert.equal(listed(root).toLowerCase().includes('ops-old-place'), false);
  assert.equal(existsSync(old), false);
  assert.equal(branchThere(root, OLD_BRANCH), false);
});

test('TC-machine-worktrees-root-05 a leftover at the old place is never removed by the kit itself and comes back as stuck with its reason', async () => {
  const { context, github, machine, old } = await oldPlace();
  writeFileSync(join(old, 'left.txt'), 'kept');
  github.failing.add('git worktree remove');

  const next = await withRoot(machine, () => {
    merge();
    return steps.next(context);
  });

  const stuck = next.merged[0].worktreeNotRemoved;
  assert.equal(stuck.path, old);
  assert.match(stuck.reason, /refused by the test: git worktree remove/);
  assert.equal(existsSync(join(old, 'left.txt')), true);
  assert.equal(existsSync(join(old, 'README.md')), true);
});
