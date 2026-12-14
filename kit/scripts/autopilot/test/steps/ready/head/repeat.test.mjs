import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { gitIn } from '../../changed-files/support.mjs';
import { BRANCH, ISSUE } from '../support.mjs';
import { FOUR, PULL_HEAD, commitFile, pushedWorld, short } from './support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** Pushes a new commit to origin/main and rebases the worktree on it without a push; answers the commit the worktree is at then. */
function rebaseOnNewMain() {
  commitFile(world.main, 'merged.txt');
  gitIn(world.main, 'push', '-q', 'origin', 'main');
  gitIn(world.worktree, 'rebase', '-q', 'origin/main');
  return gitIn(world.worktree, 'rev-parse', 'HEAD');
}

const examples = [
  {
    name: 'the service refused the card',
    flags: [],
    refuse: () => world.service.state.refused.add('card'),
    lift: () => world.service.state.refused.delete('card'),
    cards: 1,
  },
  {
    name: 'with --solo the move of the card was refused',
    flags: ['--solo'],
    refuse: () => { world.github.writesRefused = true; },
    lift: () => { world.github.writesRefused = false; },
    cards: 0,
  },
];

for (const { name, flags, refuse, lift, cards } of examples) {
  test(`TC-ready-checks-pull-head-03 a ready repeated after ${name} refuses a rebase that was not pushed, and checks it once it is`, async () => {
    world = await pushedWorld();
    refuse();
    const first = await world.ready(...flags);
    assert.equal(first.retry, true, first.reason);
    assert.deepEqual(world.ran(), FOUR);
    lift();
    const commit = rebaseOnNewMain();
    world.forget();

    const second = await world.ready(...flags);

    assert.deepEqual(second, {
      ok: false,
      reason: `The worktree ${world.worktree} is at ${short(commit)}, and ${PULL_HEAD} is ${short(world.head)}, neither ahead of the other: run push ${ISSUE} when the branch was rewritten here, else bring the worktree to that head, then call ready again.`,
    });
    world.assertNothingRan();

    gitIn(world.worktree, 'push', '-q', '--force-with-lease', 'origin', BRANCH);
    world.pull.head = commit;

    const third = await world.ready(...flags);

    assert.equal(third.ok, true, third.reason);
    assert.deepEqual(world.ran(), FOUR);
    assert.deepEqual(world.sleeps, []);
    assert.equal(world.service.state.cards.length, cards);
    assert.equal(world.column(), 'Waiting for owner');
  });
}
