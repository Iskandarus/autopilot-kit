import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { afterEach, beforeEach, test } from 'node:test';
import { STATUS } from '../../parallel/project.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub, pullUrl } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { BRANCH, ISSUE, advanceMain, gitIn, originHead, taskRepos } from './support.mjs';

const TAGS = [
  { name: 'a tag origin/main on A, the commit the branch was made from', on: ({ older }) => older },
  { name: "a tag origin/main on the branch's own head", on: ({ repos }) => gitIn(repos.worktree, 'rev-parse', 'HEAD') },
  { name: 'no tag', on: () => null },
];

let service;
let repos;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Push demo', status: 'progress' }] });
  fakeGitHub({ realGit: true, board: { [ISSUE]: STATUS.progress } });
  repos = taskRepos();
  context = { ...mainFolder(), root: repos.root, service: service.client() };
});

afterEach(() => service.close());

const holds = (cwd, ...args) => spawnSync('git', args, { cwd }).status === 0;

for (const { name, on } of TAGS) {
  test(`TC-branch-start-in-full-03 push rebases a branch made from A onto the real origin/main at B with ${name}`, async () => {
    const older = gitIn(repos.root, 'rev-parse', 'refs/remotes/origin/main');
    advanceMain(repos, 'other.txt', 'from main\n');
    const current = gitIn(repos.root, 'rev-parse', 'refs/remotes/origin/main');
    const tagged = on({ repos, older });
    if (tagged) gitIn(repos.root, 'tag', 'origin/main', tagged);

    const result = await steps.push(context, [String(ISSUE), '--title', 'Push demo', '--body-file', repos.bodyFile]);

    const pr = result.pr;
    assert.deepEqual(result, { ok: true, pr, url: pullUrl(pr), rebased: true, pushed: true, created: true });
    const pushed = `refs/remotes/origin/${BRANCH}`;
    assert.equal(gitIn(repos.worktree, 'rev-parse', pushed), originHead(repos, BRANCH));
    assert.equal(holds(repos.worktree, 'merge-base', '--is-ancestor', current, pushed), true);
    assert.equal(gitIn(repos.worktree, 'rev-parse', `${pushed}^`), current);
  });
}
