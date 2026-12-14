import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../../../skill.mjs';
import { fakeGitHub } from '../../../support/fake-github.mjs';
import { fakeService } from '../../../support/fake-service.mjs';
import { branchOf, commitIn, fileOf, gitIn, headOf, testerRepos } from '../../../testing/support.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = branchOf(ISSUE);
const OTHER_BRANCH = 'flutter-task/7012';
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

const mergedAsItIs = (repos) => squashOnOrigin(repos.worktrees[ISSUE], headOf(repos, ISSUE));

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
  { name: 'whose commits the merge holds goes', merge: mergedAsItIs, stays: null },
  { name: 'updated on GitHub before the merge goes', merge: updatedOnGitHub, stays: null },
  {
    name: 'with a commit made after the merge stays',
    merge: (repos) => {
      const merged = mergedAsItIs(repos);
      commitIn(repos.worktrees[ISSUE], 'app/lib/later.dart', 'later\n');
      return merged;
    },
    stays: `${BRANCH} holds commits that pull request #${PR} does not, so its worktree and branch stay.`,
  },
  {
    name: 'with files nobody committed stays',
    merge: (repos) => {
      writeFileSync(join(repos.worktrees[ISSUE], 'app', 'lib', 'draft.dart'), 'draft\n');
      writeFileSync(join(repos.worktrees[ISSUE], fileOf(ISSUE)), 'edited line\n');
      return mergedAsItIs(repos);
    },
    stays: `The worktree has uncommitted changes: ${fileOf(ISSUE)}, app/lib/draft.dart, so it and ${BRANCH} stay.`,
  },
  {
    name: 'whose worktree differs only in ignored files and line ends goes',
    merge: (repos) => {
      const worktree = repos.worktrees[ISSUE];
      gitIn(repos.root, 'config', 'core.autocrlf', 'true');
      writeFileSync(join(worktree, fileOf(ISSUE)), 'task line\r\n');
      mkdirSync(join(worktree, '.autopilot'));
      writeFileSync(join(worktree, '.autopilot', 'notes.md'), 'notes\n');
      return mergedAsItIs(repos);
    },
    stays: null,
  },
];

async function nextAfter(merge) {
  const repos = testerRepos([ISSUE]);
  gitIn(repos.root, 'branch', '-q', '--set-upstream-to=origin/main', 'main');
  appendFileSync(join(repos.root, '.git', 'info', 'exclude'), '.autopilot/\n');
  const { sha, head } = merge(repos);
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'owner' }] });
  const github = fakeGitHub({ realGit: true, issues: { [ISSUE]: { state: 'CLOSED', labels: [] } }, board: { [ISSUE]: 'Waiting for owner' }, pulls: { [PR]: { branch: BRANCH, state: 'MERGED', sha, head } } });
  const { merged: [entry], failed } = await steps.next({ root: repos.root, stateDir: join(repos.root, '.autopilot'), service: service.client() });
  assert.deepEqual([entry.pr, entry.pulled, failed], [PR, true, []]);
  assert.equal(gitIn(repos.root, 'rev-parse', 'main'), sha);
  return { repos, entry, github, branchStays: gitIn(repos.root, 'branch', '--list', BRANCH).endsWith(BRANCH) };
}

for (const { name, merge, stays } of EXAMPLES) {
  test(`in real repositories main is pulled and a branch ${name}`, async () => {
    const { repos, entry, branchStays } = await nextAfter(merge);

    assert.deepEqual([existsSync(repos.worktrees[ISSUE]), branchStays], [stays !== null, stays !== null]);
    assert.deepEqual(entry.worktreeNotRemoved, stays ? { path: repos.worktrees[ISSUE], reason: stays } : undefined);
  });
}

for (const later of [true, false]) {
  test(`TC-worktree-reads-fixed-03 a tag named as the branch on the merged head ${later ? 'does not hide a commit made after the merge' : 'alone keeps nothing'}`, async () => {
    const { repos, entry, github, branchStays } = await nextAfter((built) => {
      const merged = mergedAsItIs(built);
      gitIn(built.root, 'tag', BRANCH, merged.head);
      if (later) commitIn(built.worktrees[ISSUE], 'app/lib/later.dart', 'later\n');
      return merged;
    });

    assert.deepEqual([existsSync(repos.worktrees[ISSUE]), branchStays], [later, later]);
    assert.deepEqual(entry.worktreeNotRemoved, later ? { path: repos.worktrees[ISSUE], reason: `${BRANCH} holds commits that pull request #${PR} does not, so its worktree and branch stay.` } : undefined);
    assert.deepEqual([github.board.get(ISSUE), service.state.rows], ['Done', []]);
  });
}

test('in real repositories the dirty worktree of another branch at the path of the task does not keep the merged branch', async () => {
  const { repos, entry, branchStays } = await nextAfter((built) => {
    gitIn(built.worktrees[ISSUE], 'switch', '-q', '-c', OTHER_BRANCH);
    writeFileSync(join(built.worktrees[ISSUE], fileOf(ISSUE)), 'edited line\n');
    return mergedAsItIs(built);
  });

  assert.deepEqual([existsSync(repos.worktrees[ISSUE]), branchStays], [true, false]);
  assert.match(entry.worktreeNotRemoved.reason, new RegExp(`is the worktree of ${OTHER_BRANCH}, not of ${BRANCH};`));
});
