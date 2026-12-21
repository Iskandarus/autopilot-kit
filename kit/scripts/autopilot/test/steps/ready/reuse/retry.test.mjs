import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../../config/active.mjs';
import { STATUS } from '../../../../parallel/project.mjs';
import { clearPostedOf } from '../../../../service/state.mjs';
import { issueUrl, pullUrl } from '../../../support/fake-github.mjs';
import { C1, C2, C3, HOLDER, ISSUE, PR, SIX, SIX_COMMANDS, TITLE_READ, T2, T3, arrange, liftTitleRefusal, notCommitRefusal, ownLines, refuseTitleRead, testQueue } from '../support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const CARD = { issue: ISSUE, pr: PR, title: 'Gates', summary: 'Adds gates.', url: issueUrl(ISSUE), head: C1 };
const MAIN_REFUSAL = 'The branch head does not contain the current origin/main: rebase on origin/main and push, then call ready again.';

let world;

afterEach(() => world?.service.close());

/** Gives the world a fresh processor queue, so a place the next call takes shows in its `dir`. */
function freshQueue() {
  const queued = testQueue();
  world.context.queue = queued.queue;
  return queued;
}

/** Runs a first ready that passes every check and then fails to read the issue's URL and title; lifts the refusal and forgets its commands. */
async function retriedOnTitleRead(options) {
  world = await arrange(options);
  freshQueue();
  refuseTitleRead(world.github);
  const first = await world.ready();
  liftTitleRefusal(world.github);
  world.forget();
  return first;
}

test('TC-retry-after-green-checks-01 a refused title read after green checks answers retry, and the next ready on the same head posts the card with no check and no place', async () => {
  world = await arrange();
  freshQueue();
  refuseTitleRead(world.github);

  const first = await world.ready();

  assert.deepEqual(world.ran(), SIX_COMMANDS);
  assert.equal(first.ok, false);
  assert.equal(first.retry, true);
  assert.ok(first.reason.startsWith('The checks passed'), first.reason);
  assert.ok(first.reason.includes(`refused by the test: ${TITLE_READ}`), first.reason);
  assert.deepEqual(world.service.state.cards, []);
  assert.equal(world.github.board.get(ISSUE), STATUS.progress);
  assert.deepEqual(world.events('ready'), []);

  liftTitleRefusal(world.github);
  const { dir } = freshQueue();
  world.forget();
  const sentBefore = world.github.commands.length;
  const second = await world.ready();

  assert.deepEqual(second, { ok: true });
  assert.deepEqual(world.ran(), []);
  assert.deepEqual(ownLines(dir), []);
  assert.deepEqual(world.service.state.cards, [CARD]);
  assert.equal(world.github.board.get(ISSUE), STATUS.owner);
  assert.equal(world.events('ready').length, 1);
  for (const gate of [`gh api repos/{owner}/{repo}/pulls/${PR}`, 'git merge-base --is-ancestor refs/remotes/origin/main HEAD', TITLE_READ]) {
    assert.ok(world.github.commands.some((line) => line.startsWith(gate)), gate);
  }
  assert.ok(world.github.commands.slice(sentBefore).filter((line) => line.startsWith(TITLE_READ)).length >= 2);
});

test('TC-retry-after-green-checks-02 a card the service refused after green checks is posted on the next ready with no check and no place', async () => {
  world = await arrange();
  freshQueue();
  world.service.state.refused.add('card');

  const first = await world.ready();

  assert.deepEqual(world.ran(), SIX_COMMANDS);
  assert.equal(first.ok, false);
  assert.equal(first.retry, true);
  assert.match(first.reason, /did not take the card/);

  world.service.state.refused.delete('card');
  const { dir } = freshQueue();
  world.forget();
  const second = await world.ready();

  assert.deepEqual(second, { ok: true });
  assert.deepEqual(world.ran(), []);
  assert.deepEqual(ownLines(dir), []);
  assert.equal(world.service.state.cards.length, 1);
});

test('TC-retry-after-green-checks-03 a ready that reused a green record and failed the title read answers the reused checks on its retry', async () => {
  world = await arrange();
  const checked = await world.checks();
  assert.equal(checked.ok, true, checked.reason);
  world.forget();
  refuseTitleRead(world.github);

  const first = await world.ready();

  assert.equal(first.retry, true, first.reason);
  liftTitleRefusal(world.github);
  const second = await world.ready();

  const reused = SIX.map((name) => ({ name, commit: C1, log: checked.checks[0].log }));
  assert.deepEqual(second, { ok: true, reused });
  assert.deepEqual(world.ran(), []);
  assert.deepEqual(world.events('ready').map((ready) => ready.reused), [reused]);
  assert.equal(world.service.state.cards.length, 1);
});

const movedHeads = [
  { name: 'a new commit C2/T2', head: C2, tree: T2 },
  { name: 'a rebase C3/T3', head: C3, tree: T3 },
];

for (const example of movedHeads) {
  test(`TC-retry-after-green-checks-04 ready runs all six checks again when the pull request head moved to ${example.name} after a retry`, async () => {
    const first = await retriedOnTitleRead();
    assert.equal(first.retry, true, first.reason);
    assert.equal(world.github.trees[example.head], example.tree);
    world.github.head = example.head;
    world.github.pulls[PR].head = example.head;

    const second = await world.ready();

    assert.deepEqual(second, { ok: true });
    assert.deepEqual(world.ran(), SIX_COMMANDS);
    assert.equal(world.service.state.cards.length, 1);
  });
}

test('TC-retry-after-green-checks-05 (a) a ready whose node --test failed runs all six checks again on the same head', async () => {
  world = await arrange();
  world.github.failing.add('node --test');

  const first = await world.ready();

  assert.equal(first.ok, false);
  assert.ok(first.reason.startsWith('Failed on the branch head: node --test. '), first.reason);
  assert.equal('retry' in first, false);
  world.github.failing.delete('node --test');
  world.forget();
  const second = await world.ready();

  assert.deepEqual(world.ran(), SIX_COMMANDS);
  assert.deepEqual(second, { ok: true });
});

test('TC-retry-after-green-checks-05 (b) a ready after a completed one runs all six checks again and posts a second card', async () => {
  world = await arrange();
  const first = await world.ready();
  assert.deepEqual(first, { ok: true });
  assert.equal(world.github.board.get(ISSUE), STATUS.owner);
  world.forget();

  await world.ready();

  assert.deepEqual(world.ran(), SIX_COMMANDS);
  assert.equal(world.service.state.cards.length, 2);
});

const failedGates = [
  { name: 'pull request 7205 closed', make: (github) => { github.pulls[PR].state = 'CLOSED'; }, reason: `Pull request #${PR} is not open.` },
  { name: 'origin/main moved past C1', make: (github) => { github.containsMain = false; }, reason: MAIN_REFUSAL },
];

for (const example of failedGates) {
  test(`TC-retry-after-green-checks-06 a gate that fails after a retry refuses with no check: ${example.name}`, async () => {
    const first = await retriedOnTitleRead();
    assert.equal(first.retry, true, first.reason);
    example.make(world.github);

    const second = await world.ready();

    assert.deepEqual(second, { ok: false, reason: example.reason });
    assert.deepEqual(world.ran(), []);
    assert.deepEqual(world.service.state.cards, []);
  });
}

test('an owner event that clears the posts of the issue clears its checks mark too, so ready runs all six checks again', async () => {
  const first = await retriedOnTitleRead();
  assert.equal(first.retry, true, first.reason);
  clearPostedOf(world.context.stateDir, ISSUE);

  const second = await world.ready();

  assert.deepEqual(second, { ok: true });
  assert.deepEqual(world.ran(), SIX_COMMANDS);
});

test('a checks mark made under another checks configuration does not skip the checks', async () => {
  const first = await retriedOnTitleRead();
  assert.equal(first.retry, true, first.reason);
  const original = config();
  const changed = structuredClone(original);
  changed.checks.always[0].timeoutMinutes += 1;
  useConfig(changed);
  try {
    const second = await world.ready();

    assert.deepEqual(second, { ok: true });
    assert.deepEqual(world.ran(), SIX_COMMANDS);
  } finally {
    useConfig(original);
  }
});

test('a pull request head that is not an object id runs no check, on a second call too', async () => {
  const first = await retriedOnTitleRead({ prHead: 'HEAD' });
  assert.deepEqual(first, { ok: false, reason: notCommitRefusal('HEAD') });

  const second = await world.ready();

  assert.deepEqual(second, { ok: false, reason: notCommitRefusal('HEAD') });
  assert.deepEqual(world.ran(), []);
  assert.deepEqual(world.service.state.cards, []);
});

const PULL_READ = `gh api repos/{owner}/{repo}/pulls/${PR}`;
const UNREAD_HEAD = `The checks passed, but the head of pull request #${PR} could not be read again: `;

const unreadHeads = [
  { name: 'ready', flags: [], again: 'Call ready again.', done: { ok: true }, cards: 1, column: STATUS.owner },
  { name: 'ready --solo', flags: ['--solo'], again: 'Call ready --solo again.', done: { ok: true, url: pullUrl(PR), row: true }, cards: 0, column: STATUS.owner },
];

for (const { name, flags, again, done, cards, column } of unreadHeads) {
  test(`TC-card-for-checked-head-04 ${name} whose third read of the pull request is refused answers retry, and the next call runs no check and hands the card over`, async () => {
    world = await arrange();
    world.github.restFailures[PULL_READ] = [null, null, 'refused by the test'];

    const first = await world.ready(...flags);

    assert.deepEqual(world.ran(), SIX_COMMANDS);
    assert.equal(first.ok, false);
    assert.equal(first.retry, true);
    assert.ok(first.reason.startsWith(UNREAD_HEAD), first.reason);
    assert.ok(first.reason.endsWith(again), first.reason);
    assert.deepEqual(world.service.state.cards, []);
    assert.equal(world.github.board.get(ISSUE), STATUS.progress);
    world.forget();

    const second = await world.ready(...flags);

    assert.deepEqual(second, done);
    assert.deepEqual(world.ran(), []);
    assert.equal(world.service.state.cards.length, cards);
    assert.equal(world.github.board.get(ISSUE), column);
  });
}
