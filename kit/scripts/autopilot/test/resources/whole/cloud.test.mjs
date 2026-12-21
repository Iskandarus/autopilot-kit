import { AWS, CLOUD, cloudPlace } from '../cloud/support.mjs';
import { command, states } from '../short/support.mjs';
import { MINUTE, readState, request, turns } from '../support.mjs';
import { joining, printedPlace, queueInside, steppedSetup } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const wholeCloud = (parts, argv = []) => joining(parts, 'W', [CLOUD, '--whole', ...argv]);

test('TC-whole-machine-place-04 a whole cloud waits for the run there, holds alone and keeps later runs waiting, with a capacity or none, while cpu goes on', async () => {
  const parts = steppedSetup();
  const { dir, queue } = parts;
  const first = queue.enqueue(cloudPlace('first', { vcpu: 8 }));
  const w = await wholeCloud(parts);
  queue.enqueue(cloudPlace('limited', { capacity: 24 }));
  queue.enqueue(cloudPlace('free', { capacity: undefined }));
  const cpuStates = [queue.enqueue(request('P1', { exclusive: false })).state];
  assert.equal(w.done, false);
  assert.deepEqual(states(dir), { first: 'holding', W: 'waiting', limited: 'waiting', free: 'waiting', P1: 'holding' });

  queue.release(first.key);
  const place = await printedPlace(w);
  cpuStates.push(queue.enqueue(request('P2', { exclusive: false })).state);
  assert.deepEqual(states(dir), { W: 'holding', limited: 'waiting', free: 'waiting', P1: 'holding', P2: 'holding' });
  assert.deepEqual([place.resource, place.machine, place.whole], [CLOUD, AWS, true]);
  assert.match((await command(['list', '--resource', CLOUD], parts)).out, /^\S+ {2}1 {2}holding {2}whole {2}W /);

  queue.release(place.key);
  cpuStates.push(queue.enqueue(request('P3', { exclusive: false })).state);
  assert.deepEqual([states(dir).limited, states(dir).free], ['holding', 'holding']);
  assert.deepEqual(cpuStates, ['holding', 'holding', 'holding']);
});

test('a whole cloud leaves another cloud alone', async () => {
  const parts = steppedSetup();
  await wholeCloud(parts);
  assert.equal(parts.queue.enqueue(cloudPlace('other', { resource: 'cloud:fake/one', machine: 'fake/one' })).state, 'holding');
});

test('a run asked for inside a whole cloud place is let in beside it', async () => {
  const parts = steppedSetup();
  const { key } = await printedPlace(await wholeCloud(parts));
  assert.equal(queueInside(parts, key).enqueue(cloudPlace('gate')).state, 'holding');
  assert.equal(parts.queue.enqueue(cloudPlace('other')).state, 'waiting');
});

test('a gate that holds a run in the cloud gets its next one before a whole place that waits for it', async () => {
  const parts = steppedSetup();
  const { dir, queue } = parts;
  queue.enqueue(cloudPlace('gate'));
  const w = await wholeCloud(parts);
  assert.equal(queue.enqueue(cloudPlace('gate')).state, 'holding');
  for (const { key, holder } of readState(dir)) if (holder === 'gate') queue.release(key);
  await turns(3);
  assert.equal(w.done, true);
});

test('a heartbeat moves the expected end of a whole cloud place, which goes 15 min after it', async () => {
  const parts = steppedSetup();
  const { dir, clock, queue } = parts;
  const { key } = await printedPlace(await wholeCloud(parts, ['--minutes', '10']));
  clock.wait(9 * MINUTE);
  queue.heartbeat(key, { minutes: 30 });
  queue.enqueue(cloudPlace('next', { minutes: 90 }));
  assert.equal(queue.list().find(({ holder }) => holder === 'next').waitMs, 30 * MINUTE);
  clock.wait(44 * MINUTE);
  queue.evaluate();
  assert.equal(states(dir).W, 'holding');
  clock.wait(2 * MINUTE);
  queue.heartbeat(readState(dir)[1].key);
  assert.deepEqual(states(dir), { next: 'holding' });
});
