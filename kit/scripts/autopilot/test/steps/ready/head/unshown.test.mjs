import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { gitIn } from '../../changed-files/support.mjs';
import { BRANCH, ISSUE, PR } from '../support.mjs';
import { FOUR, PULL_HEAD, pushFromAnotherClone, pushedWorld, short } from './support.mjs';

const THREE_WAITS = [5000, 5000, 5000];
const FILES_READ = `/pulls/${PR}/files`;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** Posts the card for the head P with its move on the board refused, then lets the board take moves again. */
async function postCardThatStays() {
  world.github.writesRefused = true;
  const first = await world.ready();
  world.github.writesRefused = false;
  assert.equal(first.retry, true, first.reason);
  assert.deepEqual(world.ran(), FOUR);
  assert.equal(world.service.state.cards.length, 1);
  assert.equal(world.column(), 'In progress');
  world.forget();
}

/** Pushes W from another clone and fetches it, the worktree staying at P; answers W. */
function fetchOtherPush() {
  const commit = pushFromAnotherClone(world.main);
  gitIn(world.main, 'fetch', '-q', 'origin');
  assert.equal(gitIn(world.worktree, 'rev-parse', 'HEAD'), world.head);
  assert.equal(gitIn(world.worktree, 'rev-parse', `origin/${BRANCH}`), commit);
  return commit;
}

const lateText = ({ behind, commit }) => `The worktree ${world.worktree} is at ${short(commit)}, which origin/${BRANCH} holds, but GitHub still shows ${short(behind)} as ${PULL_HEAD}: call ready again in a minute.`;
const unshownText = (commit) => `GitHub shows ${short(world.head)} as ${PULL_HEAD}, but origin/${BRANCH} is at ${short(commit)} here: call ready again in a minute.`;

const pushes = [
  { name: 'GitHub shows the old head in all four reads', spoil: () => {}, text: lateText, sleeps: THREE_WAITS },
  {
    name: 'git cannot fetch',
    spoil: () => world.github.failing.add('git fetch origin'),
    text: ({ behind, commit }) => `The worktree ${world.worktree} is at ${short(commit)}, ahead of ${PULL_HEAD}, ${short(behind)}: run push ${ISSUE}, then call ready again.`,
    sleeps: [],
  },
];

for (const { name, spoil, text, sleeps } of pushes) {
  test(`TC-ready-checks-pull-head-06 ready does not move the card posted for the old head after a push when ${name}`, async () => {
    world = await pushedWorld();
    await postCardThatStays();
    const pushed = world.pushOneMore();
    spoil();

    const result = await world.ready();

    assert.deepEqual(result, { ok: false, reason: text(pushed) });
    assert.deepEqual(world.sleeps, sleeps);
    world.assertNothingRan();
  });
}

const atOldHead = [
  { name: 'on the first call', flags: [], before: () => {} },
  { name: 'with --solo', flags: ['--solo'], before: () => {} },
  { name: 'with a card posted for that head', flags: [], before: postCardThatStays },
];

for (const { name, flags, before } of atOldHead) {
  test(`TC-ready-checks-pull-head-06 ready ${name} refuses a worktree at the head GitHub shows while origin holds another commit`, async () => {
    world = await pushedWorld();
    await before();
    const commit = fetchOtherPush();

    const result = await world.ready(...flags);

    assert.deepEqual(result, { ok: false, reason: unshownText(commit) });
    assert.deepEqual(world.sleeps, THREE_WAITS);
    world.assertNothingRan();
  });
}

test('TC-ready-checks-pull-head-06 ready with equal heads moves the posted card with no gate and no second card', async () => {
  world = await pushedWorld();
  await postCardThatStays();

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.sleeps, []);
  assert.deepEqual(world.ran(), []);
  assert.deepEqual(world.github.commands.filter((line) => line.includes(FILES_READ)), []);
  assert.equal(world.service.state.cards.length, 1);
  assert.equal(world.column(), 'Waiting for owner');
});

test('a head GitHub shows right after the last read again is refused once and gets one card on the next call', async () => {
  world = await pushedWorld();
  const pushed = world.pushOneMore();
  world.showLate(pushed.behind, pushed.commit, 4);

  const first = await world.ready();

  assert.deepEqual(first, { ok: false, reason: lateText(pushed) });
  assert.deepEqual(world.sleeps, THREE_WAITS);
  world.assertNothingRan();

  const second = await world.ready();

  assert.deepEqual(second, { ok: true });
  assert.deepEqual(world.ran(), FOUR);
  assert.equal(world.service.state.cards.length, 1);
});

test('ready refuses a worktree at the old head when GitHub falls back to it after the first read', async () => {
  world = await pushedWorld();
  const commit = fetchOtherPush();
  world.showLate(commit, world.head, 1);

  const result = await world.ready();

  assert.deepEqual(result, { ok: false, reason: unshownText(commit) });
  assert.deepEqual(world.sleeps, []);
  world.assertNothingRan();
});
