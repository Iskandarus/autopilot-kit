import { BRANCH, ISSUE, launchWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { startJournal } from '../../../run/journal.mjs';

let world;

beforeEach(async () => {
  world = await launchWorld();
});

afterEach(() => world.close());

function twoRounds() {
  world.plantPass('a1');
  world.plantPass('a2', { kind: 'review' });
  world.plantPass('f1', { kind: 'fixer', role: 'fixer' });
}

function threeRounds() {
  twoRounds();
  world.plantPass('a3', { kind: 'qa' });
}

/** Asserts that no launch of an agent that writes gives a brief or writes a byte. */
async function assertHeld() {
  const before = world.bytes();
  for (const args of [['ops'], ['fixer'], ['docs', '--round', 'review']]) {
    const answer = await world.launch(...args);
    assert.equal(answer.ok, false, args.join(' '));
    assert.ok(!('brief' in answer));
  }
  assert.deepEqual(world.bytes(), before);
}

for (const act of ['answer', 'send_back']) {
  test(`TC-agent-launch-03 a fourth round is refused as round refuses it, with nothing written, until the owner acts: ${act}`, async () => {
    await world.pass('a1');
    await world.pass('a2', { args: ['--round', 'review'] });
    await world.pass('f1', { role: 'fixer' });
    await world.pass('a3', { args: ['--round', 'qa'] });
    const before = world.bytes();

    const refused = await world.launch('ops', '--round', 'review');

    assert.equal(refused.capped, true);
    assert.equal(refused.rounds, 3);
    assert.ok(!('brief' in refused));
    assert.deepEqual(refused, await world.call('round', ISSUE, 'review'));
    assert.deepEqual(world.bytes(), before);

    await world.ownerActs(act);
    const allowed = await world.launch('ops', '--round', 'review');

    assert.deepEqual(allowed.round, { kind: 'review', rounds: 4, left: 0, recorded: true });
    assert.ok(allowed.brief.length > 0);
    await world.launch('ops', '--started', 'a4');
    await world.launch('--ended', 'a4', 'done');
    await assertHeld();
  });
}

const ORDERS = [
  ['round by hand after the third', async () => {
    threeRounds();
    assert.equal((await world.call('round', ISSUE, 'owner')).capped, true);
  }],
  ['begin again after the third', async () => {
    threeRounds();
    await world.call('begin', ISSUE, BRANCH);
  }],
  ['reopen that answers capped after the third', async () => {
    threeRounds();
    world.commit();
    assert.equal((await world.sentBackByTester()).capped, true);
    await world.call('begin', ISSUE, BRANCH);
  }],
  ['a third round recorded by hand and worked by an agent started by hand, then a reopen that answers capped', async () => {
    twoRounds();
    await world.call('round', ISSUE, 'review');
    world.commit();
    assert.equal((await world.sentBackByTester()).capped, true);
  }],
  ['test-take over a conflict that answers capped', async () => {
    threeRounds();
    world.commit('ops/pause.mjs', 'the branch\n');
    await world.call('status', ISSUE, 'readytest', '--test-on', 'Desktop');
    world.commitOnMain('ops/pause.mjs', 'main\n');
    assert.equal((await world.call('test-take', 'desktop')).conflicts[0].capped, true);
  }],
  ['the third launch never told as started, whose agent committed', async () => {
    twoRounds();
    await world.launch('ops', '--round', 'review');
    world.commit();
  }],
  ['the third launch never told as started, whose agent committed, and the task begun again on another branch at the old head', async () => {
    twoRounds();
    await world.launch('ops', '--round', 'review');
    world.commit();
    assert.equal((await world.call('begin', ISSUE, 'ops/pause-again')).ok, true);
  }],
  ['the third launch given again to another role, both started', async () => {
    twoRounds();
    await world.launch('ops', '--round', 'review');
    await world.launch('docs');
    assert.equal((await world.launch('ops', '--started', 'x1')).ok, false);
    await world.launch('docs', '--started', 'x2');
    assert.equal((await world.launch('ops', '--started', 'x1')).ok, false);
    await world.launch('--ended', 'x2', 'done');
  }],
  ['an agent that ended cut and then done', async () => {
    twoRounds();
    await world.pass('a3', { args: ['--round', 'review'], outcome: 'cut' });
    await world.launch('--ended', 'a3', 'done');
    assert.equal((await world.launch('--ended', 'a3', 'cut')).ok, false);
  }],
  ['an agent of the third round that ended cut and was resumed until the testers had the work', async () => {
    twoRounds();
    await world.pass('a3', { args: ['--round', 'review'], outcome: 'cut' });
    world.commit();
    await world.call('status', ISSUE, 'readytest', '--test-on', 'Desktop');
  }],
  ['an agent of the third round that ended cut, and the next one never told as started, which committed', async () => {
    twoRounds();
    await world.pass('a3', { args: ['--round', 'review'], outcome: 'cut' });
    await world.launch('ops');
    world.commit();
  }],
  ['the older agents ended again as cut after the third', async () => {
    threeRounds();
    for (const agent of ['a1', 'a2', 'f1', 'a3']) await world.launch('--ended', agent, 'cut');
  }],
  ['the reviewer started and ended after the third', async () => {
    threeRounds();
    await world.launch('reviewer');
    await world.launch('reviewer', '--started', 'r1');
    await world.launch('--ended', 'r1', 'cut');
  }],
  ['three rounds by hand with no launch recorded', async () => {
    for (const kind of ['review', 'fixer', 'review']) await world.call('round', ISSUE, kind);
  }],
];

for (const [name, order] of ORDERS) {
  test(`no order gives a pass past the cap: ${name}`, async () => {
    await order();
    await assertHeld();
  });
}

test('a finished run is over with its rounds, but not with the hand-back: the first launch of the next run names a round', async () => {
  threeRounds();
  await world.call('log', 'run_finished');
  startJournal(world.root);

  assert.match((await world.launch('ops')).reason, /--round <review\|fixer\|qa\|owner\|conflict>/);
});
