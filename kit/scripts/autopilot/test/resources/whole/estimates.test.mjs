import { joinSooner, lookNow } from '../../../resources/cloud/choice.mjs';
import { cloudRequest } from '../../../resources/cloud/place.mjs';
import { AWS, CLOUD, cloudPlace } from '../cloud/support.mjs';
import { command, short } from '../short/support.mjs';
import { MINUTE, request, setup } from '../support.mjs';
import { DEVICE, device, whole } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const NO_TIMES = { hereMs: null, cloudMs: null };
const wholeCloud = (holder, extra = {}) => ({ resource: CLOUD, machine: AWS, whole: true, holder, minutes: 40, ...extra });

const waitsOf = (queue) => queue.list().map(({ resource, holder, position, waitMs }) => [resource, holder, position, waitMs === null ? null : waitMs / MINUTE]);

/** The choice for one run of a session of its own in `queue`, whose cloud has `size`. */
function choose(queue, size) {
  const { resource, exclusive, ...fields } = request('one');
  return joinSooner(queue, { size, word: null, refusal: null, times: NO_TIMES, limitMs: null }, {
    requests: { cloud: cloudRequest(size, fields), here: request('one') }, parentIn: () => null, joinsParent: true,
  });
}

test('the waits of every resource of this computer count the whole place before them', () => {
  const { queue } = setup();
  queue.enqueue(device('A', { minutes: 50 }));
  queue.enqueue(short('B'));
  queue.enqueue(whole('W', { minutes: 20 }));
  queue.enqueue(request('D', { minutes: 15 }));
  queue.enqueue(device('E', { resource: 'port:8080' }));
  queue.enqueue(short('F'));
  queue.enqueue(request('G'));

  assert.deepEqual(waitsOf(queue), [
    [DEVICE, 'A', 1, null],
    ['cpu', 'B', 1, null], ['cpu', 'W', 2, 50], ['cpu', 'D', 3, 70], ['cpu', 'F', 4, 70], ['cpu', 'G', 5, 85],
    ['port:8080', 'E', 1, 70],
  ]);
});

test('the wait for one more heavy run here counts a whole place that waits for a device', () => {
  const { queue } = setup();
  assert.deepEqual(lookNow(queue, null).waits, { here: 0 });
  queue.enqueue(device('A', { minutes: 50 }));
  assert.deepEqual(lookNow(queue, null).waits, { here: 0 });
  queue.enqueue(whole('W', { minutes: 20 }));
  assert.deepEqual(lookNow(queue, null).waits, { here: 70 });
});

test('a check that chooses goes round a whole cloud, with a capacity or none, and says why', () => {
  for (const size of [{ machine: AWS, vcpu: 4, capacity: 24 }, { machine: AWS, vcpu: 4 }]) {
    const { queue } = setup();
    queue.enqueue(wholeCloud('W'));
    const { to, reason, told } = choose(queue, size);
    assert.deepEqual([to, reason, told], ['here', `${AWS} is held or waited for whole by one session and this computer is free`, true]);
  }
});

test('a check that chooses goes to the cloud while this computer is taken whole, and to the sooner one when both are', () => {
  const size = { machine: AWS, vcpu: 4, capacity: 24 };
  const { queue } = setup();
  queue.enqueue(device('A', { minutes: 5 }));
  queue.enqueue(whole('W', { minutes: 20 }));
  assert.equal(choose(queue, size).to, 'cloud');

  const both = setup().queue;
  both.enqueue(whole('W', { minutes: 20 }));
  both.enqueue(wholeCloud('V', { minutes: 40 }));
  const { to, reason } = choose(both, size);
  assert.deepEqual([to, reason], ['here', `both are busy: a place is expected in 40 min in ${AWS} and in 20 min on this computer`]);
});

test('history names the kind of a whole place, on this computer and in a cloud', async () => {
  const parts = setup();
  for (const place of [whole('W'), wholeCloud('V')]) parts.queue.release(parts.queue.enqueue(place).key);
  const rows = (await command(['history'], parts)).out.split('\n');
  assert.match(rows[0], / {2}cpu whole {2}W /);
  assert.ok(rows[1].includes(`  ${CLOUD} whole  V`), rows[1]);
});

test('an estimate of the cloud run keeps its expected time beside the last moment of its task', () => {
  const { queue } = setup();
  const run = queue.enqueue(cloudPlace('R', { minutes: 10 }));
  queue.mark(run.key, { cloudTask: 'starting', until: new Date(60 * MINUTE).toISOString() });
  queue.enqueue(wholeCloud('W'));
  queue.enqueue(cloudPlace('N'));
  assert.deepEqual(waitsOf(queue).map(([, holder, , wait]) => [holder, wait]), [['R', null], ['W', 10], ['N', 50]]);
});
