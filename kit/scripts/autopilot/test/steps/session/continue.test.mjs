import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { logEvent } from '../../../run/events.mjs';
import { startJournal } from '../../../run/journal.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

function sandbox() {
  fakeGitHub();
  const context = mainFolder();
  const journal = startJournal(context.root);
  logEvent(context.root, 'session_start', {}, journal);
  return { context, journal };
}

const decide = (context, ...args) => steps.continue(context, args);

test('TC-adaptive-batch-01 a session that begun 3 tasks with 1 next goes on when nothing else is set', async () => {
  const { context } = sandbox();

  const answer = await decide(context, 'begun=3', 'next=1');

  assert.equal(answer.ok, true);
  assert.equal(answer.continue, true);
  assert.equal(answer.ask, false);
});

test('TC-adaptive-batch-02 the session goes on up to 5 tasks, hands off at 6, after a compaction and when the owner asked', async () => {
  const { context, journal } = sandbox();

  const five = await decide(context, 'begun=4', 'next=1');
  const six = await decide(context, 'begun=5', 'next=1');
  const asked = await decide(context, 'begun=1', 'next=1', 'ownerAskedHandoff');
  logEvent(context.root, 'compaction', {}, journal);
  const compacted = await decide(context, 'begun=1', 'next=1');

  assert.equal(five.continue, true);
  assert.equal(six.continue, false);
  assert.equal(six.reason, 'size');
  assert.equal(asked.continue, false);
  assert.equal(asked.reason, 'owner');
  assert.equal(compacted.continue, false);
  assert.equal(compacted.reason, 'compaction');
});

test('TC-adaptive-batch-02 a compaction of an earlier session does not stop a later one', async () => {
  const { context, journal } = sandbox();
  logEvent(context.root, 'compaction', {}, journal);
  logEvent(context.root, 'session_start', {}, journal);

  const answer = await decide(context, 'begun=1', 'next=1');

  assert.equal(answer.continue, true);
});

test('TC-adaptive-batch-02 the log compaction step writes the event that continue reads', async () => {
  const { context } = sandbox();

  const logged = await steps.log(context, ['compaction', '{}']);
  const answer = await decide(context, 'begun=1', 'next=1');

  assert.equal(logged.ok, true);
  assert.equal(answer.reason, 'compaction');
});

test('TC-adaptive-batch-03 a bound stops at the count, 0, all and none leave only the rule, and a bound above the count lets it go on', async () => {
  const { context } = sandbox();

  const reached = await decide(context, 'begun=2', 'next=1', 'bound=2');
  const zero = await decide(context, 'begun=2', 'next=1', 'bound=0');
  const all = await decide(context, 'begun=2', 'next=1', 'bound=all');
  const none = await decide(context, 'begun=2', 'next=1');
  const above = await decide(context, 'begun=2', 'next=1', 'bound=3');

  assert.deepEqual([reached.continue, reached.reason], [false, 'bound']);
  assert.deepEqual([zero.continue, all.continue, none.continue, above.continue], [true, true, true, true]);
});

test('TC-adaptive-batch-03 a compaction still hands off when the bound is all', async () => {
  const { context, journal } = sandbox();
  logEvent(context.root, 'compaction', {}, journal);

  const answer = await decide(context, 'begun=1', 'next=1', 'bound=all');

  assert.deepEqual([answer.continue, answer.reason], [false, 'compaction']);
});

test('TC-adaptive-batch-04 checkpoint asks only when the rule says to go on', async () => {
  const { context } = sandbox();

  const asking = await decide(context, 'begun=2', 'next=1', 'checkpoint');
  const plain = await decide(context, 'begun=2', 'next=1');
  const stopping = await decide(context, 'begun=5', 'next=1', 'checkpoint');

  assert.deepEqual([asking.continue, asking.ask], [true, true]);
  assert.equal(plain.ask, false);
  assert.deepEqual([stopping.continue, stopping.ask], [false, false]);
});

test('continue refuses a count that is not a whole number', async () => {
  const { context } = sandbox();

  const answer = await decide(context, 'begun=many', 'next=1');
  const bound = await decide(context, 'begun=1', 'bound=-2');

  assert.equal(answer.ok, false);
  assert.match(answer.reason, /begun takes a whole number/);
  assert.equal(bound.ok, false);
});
