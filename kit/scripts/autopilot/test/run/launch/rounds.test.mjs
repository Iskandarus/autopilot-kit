import { BRANCH, ISSUE, launchWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { REVERT_ROUND, logRound } from '../../../shift/rounds.mjs';

let world;

beforeEach(async () => {
  world = await launchWorld();
  await world.pass('a1');
});

afterEach(() => world.close());

const reviewRound = () => world.launch('ops', '--round', 'review');

test('TC-agent-launch-04 a launch after a hand-back records its round once', async () => {
  const { round } = await reviewRound();

  assert.deepEqual(round, { kind: 'review', rounds: 1, left: 2, recorded: true });
  assert.deepEqual(world.kinds(), ['review']);
});

test('TC-agent-launch-04 a launch uses the round recorded by hand before it', async () => {
  await world.call('round', ISSUE, 'review');

  const { round } = await reviewRound();

  assert.deepEqual(round, { kind: 'review', rounds: 1, left: 2, recorded: false });
  assert.deepEqual(world.kinds(), ['review']);
});

test('TC-agent-launch-04 a launch uses the qa round of reopen, begun again in between', async () => {
  world.commit();
  assert.deepEqual(await world.sentBackByTester(), { rounds: 1, left: 2 });
  await world.call('begin', ISSUE, BRANCH);

  const { round } = await world.launch('ops');

  assert.deepEqual(round, { kind: 'qa', rounds: 1, left: 2, recorded: false });
  assert.deepEqual(world.kinds(), ['qa']);
});

test('TC-agent-launch-04 the qa round of reopen as the third still gives a brief', async () => {
  await world.pass('a2', { args: ['--round', 'review'] });
  await world.pass('f1', { role: 'fixer' });
  world.commit();
  assert.deepEqual(await world.sentBackByTester(), { rounds: 3, left: 0 });

  const { round, brief } = await world.launch('ops');

  assert.deepEqual(round, { kind: 'qa', rounds: 3, left: 0, recorded: false });
  assert.ok(brief.length > 0);
  assert.deepEqual(world.kinds(), ['review', 'fixer', 'qa']);
});

test('TC-agent-launch-04 a launch whose agent never started leaves its round to the next one', async () => {
  await reviewRound();

  const { round } = await reviewRound();

  assert.deepEqual(round, { kind: 'review', rounds: 1, left: 2, recorded: false });
  assert.deepEqual(world.kinds(), ['review']);
  assert.equal(world.block().filter((line) => line.startsWith('- launch:')).length, 1);
});

test('TC-agent-launch-04 a launch never started has used its round once the branch got a commit', async () => {
  await reviewRound();
  world.commit();

  const { round } = await reviewRound();

  assert.deepEqual(round, { kind: 'review', rounds: 2, left: 1, recorded: true });
  assert.deepEqual(world.kinds(), ['review', 'review']);
});

test('TC-agent-launch-04 an agent that ended cut is followed by one with no new round', async () => {
  await world.pass('a2', { args: ['--round', 'review'], outcome: 'cut' });

  const { round, brief } = await world.launch('ops');

  assert.equal(round, null);
  assert.ok(brief.length > 0);
  assert.deepEqual(world.kinds(), ['review']);
});

test('the round recorded while an agent was at work waits for the next one, whatever that agent ended with', async () => {
  await world.pass('a2', { args: ['--round', 'review'], outcome: 'cut' });
  await world.launch('ops');
  await world.launch('ops', '--started', 'a3');
  await world.call('round', ISSUE, 'owner');
  await world.launch('--ended', 'a3', 'done');

  const { round } = await world.launch('ops', '--round', 'owner');

  assert.deepEqual(round, { kind: 'owner', rounds: 2, left: 1, recorded: false });
  assert.deepEqual(world.kinds(), ['review', 'owner']);
});

test('the fixer takes the round that waits, whatever its kind, and else one of its own kind', async () => {
  await world.call('round', ISSUE, 'review');
  assert.deepEqual((await world.pass('f1', { role: 'fixer' })).round, { kind: 'review', rounds: 1, left: 2, recorded: false });
  assert.deepEqual((await world.launch('fixer')).round, { kind: 'fixer', rounds: 2, left: 1, recorded: true });
});

test('the round of a revert is used by the next launch, over the cap too', async () => {
  for (const [agent, kind] of [['a2', 'review'], ['a3', 'review'], ['a4', 'qa']]) await world.pass(agent, { args: ['--round', kind] });
  logRound(world.root, ISSUE, REVERT_ROUND);

  assert.deepEqual((await world.launch('ops')).round, { kind: REVERT_ROUND, rounds: 4, left: 0, recorded: false });
});

test('the reviewer and the test designer neither need nor record a round, and leave the one that waits', async () => {
  await world.call('round', ISSUE, 'review');
  for (const role of ['reviewer', 'test-designer']) {
    const answer = await world.launch(role);
    assert.deepEqual([answer.ok, answer.round], [true, null]);
    await world.launch(role, '--started', `x-${role}`);
    await world.launch('--ended', `x-${role}`, 'done');
  }

  assert.deepEqual((await world.launch('ops')).round, { kind: 'review', rounds: 1, left: 2, recorded: false });
});
