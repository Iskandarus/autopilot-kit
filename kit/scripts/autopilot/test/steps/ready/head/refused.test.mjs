import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setMainFolderTask } from '../../../../service/state.mjs';
import { gitIn } from '../../changed-files/support.mjs';
import { BRANCH, ISSUE } from '../support.mjs';
import { FOUR, PULL_HEAD, commitFile, pushFromAnotherClone, pushedWorld, short } from './support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const examples = [
  {
    name: 'a commit on top of the head that was not pushed',
    arrange: () => ({ commit: commitFile(world.worktree, 'fix.txt'), head: world.head }),
    rest: ({ head }) => `, ahead of ${PULL_HEAD}, ${short(head)}: run push ${ISSUE}, then call ready again.`,
  },
  {
    name: 'the parent of a head pushed from another clone',
    arrange() {
      const head = pushFromAnotherClone(world.main);
      assert.equal(gitIn(world.worktree, 'rev-parse', `origin/${BRANCH}`), world.head);
      return { commit: world.head, head };
    },
    rest: ({ head }) => `, behind ${PULL_HEAD}, ${short(head)}: run git merge --ff-only ${short(head)} in it, then call ready again.`,
  },
  {
    name: 'a message-only amend of a head whose checks are recorded green',
    async arrange() {
      const checked = await world.checks();
      assert.equal(checked.ok, true, checked.reason);
      assert.deepEqual(world.ran(), FOUR);
      gitIn(world.worktree, 'commit', '-q', '--amend', '-m', 'Add y again');
      assert.equal(gitIn(world.worktree, 'rev-parse', 'HEAD^{tree}'), checked.tree);
      return { commit: gitIn(world.worktree, 'rev-parse', 'HEAD'), head: world.head };
    },
    rest: ({ head }) => `, and ${PULL_HEAD} is ${short(head)}, neither ahead of the other: run push ${ISSUE} when the branch was rewritten here, else bring the worktree to that head, then call ready again.`,
  },
];

for (const { name, arrange, rest } of examples) {
  test(`TC-ready-checks-pull-head-02 ready refuses at once a worktree at ${name}`, async () => {
    world = await pushedWorld();
    const { commit, head } = await arrange();
    world.pull.head = head;
    world.forget();

    const result = await world.ready();

    assert.deepEqual(result, { ok: false, reason: `The worktree ${world.worktree} is at ${short(commit)}${rest({ head })}` });
    assert.deepEqual(world.sleeps, []);
    world.assertNothingRan();
  });
}

test('TC-ready-checks-pull-head-04 ready --solo in the main folder of a chat alone refuses a commit that was not pushed', async () => {
  world = await pushedWorld();
  gitIn(world.main, 'worktree', 'remove', '--force', world.worktree);
  gitIn(world.main, 'switch', '-q', BRANCH);
  setMainFolderTask(world.context.stateDir, { issue: ISSUE, branch: BRANCH });
  const commit = commitFile(world.main, 'fix.txt');

  const result = await world.ready('--solo');

  assert.deepEqual(result, {
    ok: false,
    reason: `The worktree ${world.main} is at ${short(commit)}, ahead of ${PULL_HEAD}, ${short(world.head)}: push the branch, then call ready again.`,
  });
  assert.deepEqual(world.sleeps, []);
  world.assertNothingRan();
});
