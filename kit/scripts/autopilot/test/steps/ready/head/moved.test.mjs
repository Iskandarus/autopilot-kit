import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { replaceRunner } from '../../../../shell.mjs';
import { pullUrl } from '../../../support/fake-github.mjs';
import { gitIn } from '../../changed-files/support.mjs';
import { NODE_TEST } from '../../remote-gates/support.mjs';
import { PR } from '../support.mjs';
import { FOUR, pushFromAnotherClone, pushedWorld, short } from './support.mjs';

const PULL_READ = `gh api repos/{owner}/{repo}/pulls/${PR}`;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** Calls `act` once as the check `node --test` starts. */
function duringNodeTest(act) {
  let inner = null;
  let done = false;
  inner = replaceRunner((command, args, options = {}) => {
    if (!done && [command, ...args].join(' ') === NODE_TEST) {
      done = true;
      act();
    }
    return inner(command, args, options);
  });
}

const movedText = (checked, now) => `The checks passed on ${short(checked)}, but the head of pull request #${PR} is ${short(now)} now, so nothing went to the owner. Call ready again: it checks the new head.`;

const pushes = {
  otherClone: () => {
    const commit = pushFromAnotherClone(world.main);
    world.pull.head = commit;
    return commit;
  },
  worktree: () => world.pushOneMore().commit,
};

const movedHeads = [
  { name: 'C pushed from another clone and shown by GitHub', push: 'otherClone', flags: [] },
  { name: 'C committed and pushed from the worktree while GitHub still shows A', push: 'worktree', flags: [] },
  { name: 'C pushed from another clone and shown by GitHub, with --solo', push: 'otherClone', flags: ['--solo'] },
];

/** Opens the world at A and pushes C by `push` while `node --test` runs; answers the first ready with A and C. */
async function readyWhilePushed(push, flags = []) {
  world = await pushedWorld();
  let commit = null;
  duringNodeTest(() => {
    commit = pushes[push]();
  });
  const result = await world.ready(...flags);
  return { result, checked: world.head, commit };
}

for (const { name, push, flags } of movedHeads) {
  test(`TC-card-for-checked-head-01 ready refuses the card when the head moved while the checks ran: ${name}`, async () => {
    const { result, checked, commit } = await readyWhilePushed(push, flags);

    assert.deepEqual(result, { ok: false, reason: movedText(checked, commit) });
    assert.deepEqual(world.ran(), FOUR);
    assert.deepEqual(world.service.state.cards, []);
    assert.equal(world.column(), 'In progress');
    assert.deepEqual(world.sleeps, []);
  });
}

test('TC-card-for-checked-head-02 after the refusal for C pushed from the worktree and now shown by GitHub, the next ready checks C once and posts the one card', async () => {
  const { result, checked, commit } = await readyWhilePushed('worktree');
  assert.deepEqual(result, { ok: false, reason: movedText(checked, commit) });
  world.pull.head = commit;
  world.forget();

  const next = await world.ready();

  assert.deepEqual(next, { ok: true });
  assert.deepEqual(world.ran(), FOUR);
  assert.equal(world.service.state.cards.length, 1);
  assert.equal(world.column(), 'Waiting for owner');
});

test('TC-card-for-checked-head-02 after the refusal for C pushed from another clone, ready asks for the merge with no check, then checks C once and posts the one card', async () => {
  const { result, checked, commit } = await readyWhilePushed('otherClone');
  assert.deepEqual(result, { ok: false, reason: movedText(checked, commit) });
  world.forget();

  const behind = await world.ready();

  assert.equal(behind.ok, false);
  assert.ok(behind.reason.endsWith(`run git merge --ff-only ${short(commit)} in it, then call ready again.`), behind.reason);
  assert.deepEqual(world.ran(), []);
  gitIn(world.worktree, 'merge', '-q', '--ff-only', commit);
  world.forget();

  const merged = await world.ready();

  assert.deepEqual(merged, { ok: true });
  assert.deepEqual(world.ran(), FOUR);
  assert.equal(world.service.state.cards.length, 1);
  assert.equal(world.column(), 'Waiting for owner');
});

const pullReads = () => world.github.commands.filter((line) => line === PULL_READ).length;

const lastReadAfterNodeTest = () => world.github.commands.lastIndexOf(PULL_READ) > world.github.commands.lastIndexOf(NODE_TEST);

test('TC-card-for-checked-head-03 ready with a head that stays posts one card after reading the pull request a third time after node --test', async () => {
  world = await pushedWorld();

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.ran(), FOUR);
  assert.equal(world.service.state.cards.length, 1);
  assert.deepEqual(world.sleeps, []);
  assert.equal(pullReads(), 3);
  assert.equal(lastReadAfterNodeTest(), true);
});

test('TC-card-for-checked-head-03 ready --solo with a head that stays moves the card after reading the pull request a third time after node --test', async () => {
  world = await pushedWorld();

  const result = await world.ready('--solo');

  assert.deepEqual(result, { ok: true, url: pullUrl(PR), row: true });
  assert.deepEqual(world.ran(), FOUR);
  assert.deepEqual(world.service.state.cards, []);
  assert.deepEqual(world.sleeps, []);
  assert.equal(pullReads(), 3);
  assert.equal(lastReadAfterNodeTest(), true);
});
