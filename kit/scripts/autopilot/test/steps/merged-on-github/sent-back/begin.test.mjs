import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../../../skill.mjs';
import { withRoot } from '../../../parallel/machine-root/support.mjs';
import { fakeGitHub } from '../../../support/fake-github.mjs';
import { fakeService } from '../../../support/fake-service.mjs';
import { branchOf, commitIn, gitIn, headOf, testerRepos } from '../../../testing/support.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = branchOf(ISSUE);
const NEW_BRANCH = `${BRANCH}-2`;
const LIST = `gh api --method GET repos/{owner}/{repo}/pulls -F head=example-owner:${BRANCH} -F state=all -F per_page=100`;
const REFUSAL = `Branch ${BRANCH} was merged with pull request #${PR}: begin the task on a new branch, such as ${NEW_BRANCH}.`;

let service = null;

afterEach(async () => {
  await service?.close();
  service = null;
});

/** Squashes the task's commit into main of the origin as GitHub does, after the branch went there; answers the squashed commit and the head. */
function mergedOnOrigin(repos) {
  const worktree = repos.worktrees[ISSUE];
  const head = headOf(repos, ISSUE);
  gitIn(worktree, 'push', '-q', 'origin', BRANCH);
  gitIn(worktree, 'push', '-q', 'origin', `${head}:refs/pull/${PR}/head`);
  const sha = gitIn(worktree, 'commit-tree', `${head}^{tree}`, '-p', 'origin/main', '-m', 'Squash');
  gitIn(worktree, 'push', '-q', 'origin', `${sha}:refs/heads/main`);
  return { sha, head };
}

/** Removes the worktree and the local branch as the tidy-up of the merge does, leaving the branch on origin. */
function tidiedHere(repos) {
  gitIn(repos.root, 'worktree', 'remove', '--force', repos.worktrees[ISSUE]);
  gitIn(repos.root, 'branch', '-q', '-D', BRANCH);
}

async function project(arrange = () => ({})) {
  const repos = testerRepos([ISSUE]);
  appendFileSync(join(repos.root, '.git', 'info', 'exclude'), '.autopilot/\n');
  const merged = mergedOnOrigin(repos);
  const { pulls = {}, restFailures = {} } = arrange(repos, merged);
  tidiedHere(repos);
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'todo' }] });
  const github = fakeGitHub({ realGit: true, issues: { [ISSUE]: { state: 'OPEN', labels: ['reopened'] } }, board: { [ISSUE]: 'Todo' }, pulls: { [PR]: { branch: BRANCH, state: 'MERGED', sha: merged.sha, head: merged.head, closes: [ISSUE] }, ...pulls }, restFailures });
  const context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: service.client() };
  return { repos, merged, github, begin: (branch) => withRoot(undefined, () => steps.begin(context, [String(ISSUE), branch])) };
}

const branchHere = (repos, branch) => gitIn(repos.root, 'branch', '--list', branch);

test('TC-send-back-after-merge-05 begin on a branch merged at its commit on origin is refused with a new branch named, and that branch starts at origin/main', async () => {
  const { repos, merged, github, begin } = await project();

  const refused = await begin(BRANCH);

  assert.deepEqual(refused, { ok: false, reason: REFUSAL });
  assert.deepEqual([existsSync(repos.worktrees[ISSUE]), branchHere(repos, BRANCH), github.board.get(ISSUE)], [false, '', 'Todo']);

  const begun = await begin(NEW_BRANCH);

  assert.equal(begun.ok, true, begun.reason);
  assert.equal(gitIn(begun.path, 'branch', '--show-current'), NEW_BRANCH);
  assert.equal(gitIn(begun.path, 'rev-parse', 'HEAD'), merged.sha);
});

const OPENED_AS_BEFORE = [
  { name: 'its newest pull request is open', arrange: (repos, merged) => ({ pulls: { [PR + 1]: { branch: BRANCH, state: 'OPEN', head: merged.head } } }) },
  {
    name: 'origin holds a commit made after the merge',
    arrange: (repos) => {
      commitIn(repos.worktrees[ISSUE], 'app/lib/later.dart', 'later\n');
      gitIn(repos.worktrees[ISSUE], 'push', '-q', 'origin', BRANCH);
      return {};
    },
  },
  { name: 'GitHub refuses the list', arrange: () => ({ restFailures: { [LIST]: ['gh: Server Error (HTTP 502)'] } }) },
];

for (const { name, arrange } of OPENED_AS_BEFORE) {
  test(`TC-send-back-after-merge-05 begin opens the old branch at its commit on origin when ${name}`, async () => {
    const { repos, begin } = await project(arrange);

    const begun = await begin(BRANCH);

    assert.equal(begun.ok, true, begun.reason);
    assert.equal(gitIn(begun.path, 'branch', '--show-current'), BRANCH);
    assert.equal(gitIn(begun.path, 'rev-parse', 'HEAD'), gitIn(repos.root, 'rev-parse', `refs/remotes/origin/${BRANCH}`));
  });
}
