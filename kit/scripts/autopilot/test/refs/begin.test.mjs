import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { caseFolder, servedProject, withRoot } from '../parallel/machine-root/support.mjs';
import { branchOf, commitIn, fileOf, gitIn } from '../testing/support.mjs';
import { ISSUE } from './support.mjs';

const BRANCH = branchOf(ISSUE);

const WAYS = [
  { name: 'begin', flags: [], folder: (begun) => begun.path },
  { name: 'begin --here', flags: ['--here'], folder: (begun, project) => project.root },
];

let service = null;

afterEach(async () => {
  await service?.close();
  service = null;
});

/** A project whose main moved from A to B on origin, with its state folder out of git's sight. */
async function projectOnMovedMain() {
  const root = join(caseFolder(), 'main');
  const project = await servedProject(root, { rows: [{ issue: ISSUE, title: 'A task' }], board: { [ISSUE]: 'Todo' } });
  ({ service } = project);
  appendFileSync(join(root, '.git', 'info', 'exclude'), '.autopilot/\n');
  const current = commitIn(root, 'docs/guide.md', 'guide\n', 'Move main');
  gitIn(root, 'push', '-q', 'origin', 'main');
  return { ...project, root, older: project.head, current };
}

/** Puts the branch on origin alone, one commit over B, and answers that commit. */
function branchOnOriginOnly(root) {
  gitIn(root, 'switch', '-q', '-c', BRANCH);
  const head = commitIn(root, fileOf(ISSUE), 'task line\n', `Add the file of ${ISSUE}`);
  gitIn(root, 'push', '-q', 'origin', BRANCH);
  gitIn(root, 'switch', '-q', 'main');
  gitIn(root, 'branch', '-q', '-D', BRANCH);
  return head;
}

const begin = (project, flags) => withRoot(undefined, () => steps.begin(project.context, [String(ISSUE), BRANCH, ...flags]));

function upstreamOf(folder) {
  const found = spawnSync('git', ['rev-parse', '--symbolic-full-name', `${BRANCH}@{upstream}`], { cwd: folder, encoding: 'utf8' });
  return found.status === 0 ? found.stdout.trim() : null;
}

for (const { name, flags, folder } of WAYS) {
  test(`TC-branch-start-in-full-01 ${name} starts a new branch at the real origin/main with no upstream while a tag origin/main sits on the older commit`, async () => {
    const project = await projectOnMovedMain();
    gitIn(project.root, 'tag', 'origin/main', project.older);

    const begun = await begin(project, flags);

    assert.equal(begun.ok, true, begun.reason);
    const started = folder(begun, project);
    assert.equal(gitIn(started, 'branch', '--show-current'), BRANCH);
    assert.equal(gitIn(started, 'rev-parse', 'HEAD'), project.current);
    assert.equal(upstreamOf(started), null);
  });

  test(`TC-branch-start-in-full-02 ${name} starts a branch that is only on origin at its remote head with that upstream while a tag of its remote name sits on the older commit`, async () => {
    const project = await projectOnMovedMain();
    const remote = branchOnOriginOnly(project.root);
    gitIn(project.root, 'tag', `origin/${BRANCH}`, project.older);

    const begun = await begin(project, flags);

    assert.equal(begun.ok, true, begun.reason);
    const started = folder(begun, project);
    assert.equal(gitIn(started, 'branch', '--show-current'), BRANCH);
    assert.equal(gitIn(started, 'rev-parse', 'HEAD'), remote);
    assert.equal(upstreamOf(started), `refs/remotes/origin/${BRANCH}`);
  });
}
