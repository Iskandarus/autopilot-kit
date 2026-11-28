import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { ROOT_VARIABLE } from '../../../parallel/worktrees/folder.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { gitIn, snapshot } from '../../clean/support.mjs';
import { caseFolder, servedProject, withRoot } from './support.mjs';

const MERGED = 7300;
const PR = 7205;
const KEPT = 'ops/kept';
const START = process.cwd();

let service;

afterEach(async () => {
  process.chdir(START);
  replaceRunner(null);
  await service?.close();
  service = null;
});

async function mergedProject(branch) {
  const t = caseFolder();
  const root = join(t, 'autopilot-repo-x', 'main');
  const project = await servedProject(root, {
    rows: [{ issue: MERGED, title: 'Merged task', status: 'owner' }],
    issues: { [MERGED]: { state: 'OPEN', labels: [] } },
    board: { [MERGED]: 'Waiting for owner' },
    pulls: { [PR]: { branch, closes: [MERGED] } },
  });
  ({ service } = project);
  const folder = join(t, 'machine', 'example-wt');
  return { ...project, t, root, machine: join(t, 'machine'), path: join(folder, branch.replace('/', '-')) };
}

function closeByMerge(context, value) {
  return withRoot(value, () => {
    service.addEvent('merge', { issue: MERGED, pr: PR, data: { ok: true, sha: 'abc1234', refusal: null, reason: null } });
    return steps.next(context);
  });
}

const branchThere = (root, branch) => gitIn(root, 'branch', '--list', branch) !== '';
const listed = (root) => gitIn(root, 'worktree', 'list', '--porcelain').replace(/\\/g, '/').toLowerCase();
const removalsOf = (github) => github.commands.filter((line) => line.startsWith('git worktree remove'));

async function keptWorktree() {
  const project = await mergedProject(KEPT);
  gitIn(project.root, 'worktree', 'add', '-q', '-b', KEPT, project.path, 'origin/main');
  writeFileSync(join(project.path, 'kept.txt'), 'kept work\n');
  gitIn(project.path, 'add', '.');
  gitIn(project.path, 'commit', '-q', '-m', 'Keep work');
  return { ...project, before: snapshot(project.path) };
}

const REFUSED = 'relative-wt';

for (const unreadable of [false, true]) {
  const when = unreadable ? 'and git worktree list cannot be read' : 'and git worktree list is readable';
  test(`TC-machine-worktrees-root-09 the merge close with the variable refused ${when} removes nothing and answers the variable's reason`, async () => {
    const { t, root, path, context, github, before } = await keptWorktree();
    if (unreadable) github.failing.add('git worktree list');
    process.chdir(t);

    const next = await closeByMerge(context, REFUSED);

    assert.equal(next.merged[0].worktreeNotRemoved.reason, `${ROOT_VARIABLE} must be an absolute path: ${REFUSED}.`);
    assert.equal(snapshot(path), before);
    assert.ok(listed(root).includes('ops-kept'));
    assert.equal(branchThere(root, KEPT), true);
    assert.deepEqual(removalsOf(github), []);
    assert.equal(existsSync(join(t, REFUSED)), false);
  });
}
