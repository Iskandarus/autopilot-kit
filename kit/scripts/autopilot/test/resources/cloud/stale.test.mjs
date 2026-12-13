import { MINUTE, eventsOf, readState, setup } from '../support.mjs';
import { cloudPlace, isoAt, states } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const UNTIL = 40 * MINUTE;

test('TC-cloud-places-05 the place of a dead runner goes at once with no task and stays to its until with one starting', () => {
  const { dir, clock, dead, queue } = setup();
  const idle = queue.enqueue(cloudPlace('idle', { runnerPid: 3001 }));
  const starting = queue.enqueue(cloudPlace('starting', { runnerPid: 3002 }));
  queue.mark(starting.key, { cloudTask: 'starting', until: isoAt(UNTIL) });
  dead.add(3001).add(3002);

  queue.evaluate();

  assert.deepEqual(states(dir), { starting: 'holding' });
  assert.equal(eventsOf(dir, idle.key).at(-1).outcome, 'stale');
  clock.wait(UNTIL);
  queue.evaluate();
  assert.deepEqual(states(dir), { starting: 'holding' });
  clock.wait(1000);
  queue.evaluate();
  assert.deepEqual(readState(dir), []);
  assert.equal(eventsOf(dir, starting.key).at(-1).outcome, 'stale');
});

test('a waiting place in a cloud goes with its runner', () => {
  const { dir, dead, queue } = setup();
  queue.enqueue(cloudPlace('H', { vcpu: 24 }));
  queue.enqueue(cloudPlace('W', { runnerPid: 3002 }));
  dead.add(3002);
  queue.evaluate();
  assert.deepEqual(states(dir), { H: 'holding' });
});

test('a heartbeat keeps a cloud place alive and never moves its until', () => {
  const { dir, clock, queue } = setup();
  const { key, until } = queue.enqueue(cloudPlace('C', { minutes: 5 }));
  clock.wait(30 * MINUTE);
  queue.heartbeat(key, { minutes: 5 });
  assert.deepEqual(readState(dir).map((place) => [place.until, place.heartbeatAt]), [[until, isoAt(30 * MINUTE)]]);
  queue.evaluate();
  assert.deepEqual(states(dir), { C: 'holding' });
});
