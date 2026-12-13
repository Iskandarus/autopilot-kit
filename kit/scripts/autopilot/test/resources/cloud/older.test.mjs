import { MINUTE, eventsOf, readState, request, setup } from '../support.mjs';
import { ARN, CLOUD, cloudPlace, isoAt } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openQueue as openOlderQueue } from './older/queue.mjs';

test('TC-cloud-places-03 an older queue lets its cpu place in beside a cloud place and keeps that place whole', () => {
  const { dir, clock, dead, queue } = setup();
  const older = openOlderQueue({ dir, now: clock.now, sleep: clock.sleep, alive: (pid) => !dead.has(pid), watch: null });
  const { key } = queue.enqueue(cloudPlace('C', { minutes: 5 }));
  queue.mark(key, { cloudTask: ARN, until: isoAt(40 * MINUTE) });
  const [cloud] = readState(dir);
  assert.equal('pid' in cloud, false);
  dead.add(cloud.runnerPid);

  const own = older.enqueue(request('H', { minutes: 30 }));

  assert.equal(own.state, 'holding');
  clock.wait(20 * MINUTE);
  older.heartbeat(own.key, { minutes: 30 });
  older.release(own.key);
  assert.deepEqual(readState(dir), [cloud]);
  assert.deepEqual(readState(dir).map(({ resource, vcpu, capacity, runnerPid, cloudTask }) => ({ resource, vcpu, capacity, runnerPid, cloudTask })), [{ resource: CLOUD, vcpu: 8, capacity: 24, runnerPid: 3001, cloudTask: ARN }]);
  assert.deepEqual(eventsOf(dir, key).map(({ event }) => event), ['joined', 'admitted']);
});
