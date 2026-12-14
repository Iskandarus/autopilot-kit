import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { branchOf, commitIn, gitIn, headOf, testerRepos } from '../../testing/support.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = branchOf(ISSUE);
const HEAD_REF = `refs/pull/${PR}/head`;

let service = null;

afterEach(async () => {
  await service?.close();
  service = null;
});

/** Squashes the commit `head` of the folder `from` into main of the origin, as GitHub does, and leaves it as the head of the pull request. */
function squashOnOrigin(from, head) {
  gitIn(from, 'push', '-q', 'origin', `${head}:${HEAD_REF}`);
  const squashed = gitIn(from, 'commit-tree', `${head}^{tree}`, '-p', 'origin/main', '-m', 'Squash');
  gitIn(from, 'push', '-q', 'origin', `${squashed}:refs/heads/main`);
  return { sha: squashed, head };
}

/** Puts a commit on the branch that this machine does not have, as "Update branch" on GitHub does. */
function updatedOnGitHub(repos) {
  const clone = join(repos.base, 'elsewhere');
  gitIn(repos.worktrees[ISSUE], 'push', '-q', 'origin', BRANCH);
  gitIn(repos.base, 'clone', '-q', repos.origin, clone);
  gitIn(clone, 'config', 'user.name', 'Test');
  gitIn(clone, 'config', 'user.email', 'test@example.com');
  gitIn(clone, 'switch', '-q', BRANCH);
  return squashOnOrigin(clone, commitIn(clone, 'docs/updated.md', 'updated\n'));
}

const EXAMPLES = [
  { name: 'whose commits the merge holds goes', merge: (repos) => squashOnOrigin(repos.worktrees[ISSUE], headOf(repos, ISSUE)), stays: false },
  { name: 'updated on GitHub before the merge goes', merge: updatedOnGitHub, stays: false },
  {
    name: 'with a commit made after the merge stays',
    merge: (repos) => {
      const merged = squashOnOrigin(repos.worktrees[ISSUE], headOf(repos, ISSUE));
      commitIn(repos.worktrees[ISSUE], 'app/lib/later.dart', 'later\n');
      return merged;
    },
    stays: true,
  },
];

for (const { name, merge, stays } of EXAMPLES) {
  test(`in real repositories main is pulled and a branch ${name}`, async () => {
    const repos = testerRepos([ISSUE]);
    const worktree = repos.worktrees[ISSUE];
    gitIn(repos.root, 'branch', '-q', '--set-upstream-to=origin/main', 'main');
    appendFileSync(join(repos.root, '.git', 'info', 'exclude'), '.autopilot/\n');
    const { sha, head } = merge(repos);
    service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'owner' }] });
    fakeGitHub({ realGit: true, issues: { [ISSUE]: { state: 'CLOSED', labels: [] } }, board: { [ISSUE]: 'Waiting for owner' }, pulls: { [PR]: { branch: BRANCH, state: 'MERGED', sha, head } } });

    const result = await steps.next({ root: repos.root, stateDir: join(repos.root, '.autopilot'), service: service.client() });

    const [{ pr, pulled, worktreeNotRemoved }] = result.merged;
    assert.deepEqual([pr, pulled, result.failed], [PR, true, []]);
    assert.equal(gitIn(repos.root, 'rev-parse', 'main'), sha);
    assert.equal(existsSync(worktree), stays);
    assert.equal(gitIn(repos.root, 'branch', '--list', BRANCH).endsWith(BRANCH), stays);
    assert.deepEqual(worktreeNotRemoved, stays ? { path: worktree, reason: `${BRANCH} holds commits that pull request #${PR} does not, so its worktree and branch stay.` } : undefined);
  });
}
