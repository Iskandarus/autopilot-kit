import { MINUTE, eventsOf, readState, request, settled, setup, turns, untilTrue } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const POLL_MS = 30 * 1000;

test('TC-resource-queue-04 a holder whose pid is gone is dropped as stale and the waiter behind it is let in', async () => {
  const { dir, dead, queue } = setup();
  const a = await queue.join(request('A', { pid: 2001, minutes: 600 }));
  const b = queue.enqueue(request('B', { pid: 2002 }));
  const bWait = settled(queue.wait(b.key));
  await turns(3);
  assert.equal(bWait.done, false);

  dead.add(2001);
  queue.evaluate();
  assert.equal((await bWait.promise).state, 'holding');
  assert.deepEqual(readState(dir).map((place) => place.holder), ['B']);
  assert.deepEqual(eventsOf(dir, a.key).map((line) => line.event), ['joined', 'admitted', 'ended']);
  assert.equal(eventsOf(dir, a.key).at(-1).outcome, 'stale');
  queue.release(b.key);
});

const PAST_END = [
  { name: 'passed 16 min ago and no heartbeat is dropped', pastMs: 16 * MINUTE, heartbeatAgoMs: null, kept: false },
  { name: 'passed 14 min ago and no heartbeat is kept', pastMs: 14 * MINUTE, heartbeatAgoMs: null, kept: true },
  { name: 'passed 16 min ago with a heartbeat 1 min ago is kept', pastMs: 16 * MINUTE, heartbeatAgoMs: MINUTE, kept: true },
];

for (const { name, pastMs, heartbeatAgoMs, kept } of PAST_END) {
  test(`TC-resource-queue-04 a holder with a live pid whose expected end ${name}`, async () => {
    const { dir, clock, queue } = setup({ oneAttempt: [] });
    const a = await queue.join(request('A', { pid: 2003, minutes: 1 }));
    const endsAt = Date.parse(a.until);
    if (heartbeatAgoMs === null) await clock.sleep(endsAt + pastMs - clock.now());
    else {
      await clock.sleep(endsAt + pastMs - heartbeatAgoMs - clock.now());
      assert.ok(queue.heartbeat(a.key));
      await clock.sleep(heartbeatAgoMs);
    }
    assert.equal(clock.now(), endsAt + pastMs);

    queue.evaluate();
    assert.deepEqual(readState(dir).map((place) => place.holder), kept ? ['A'] : []);
    const last = eventsOf(dir, a.key).at(-1);
    assert.deepEqual([last.event, last.outcome], kept ? ['admitted', undefined] : ['ended', 'stale']);
    if (kept) queue.release(a.key);
  });
}

test('TC-resource-queue-04 a waiter with nothing to wake it polls at most once per 30 s on the fake clock', async () => {
  const { clock, queue } = setup();
  const a = await queue.join(request('A', { pid: 2004, minutes: 600 }));
  const b = queue.enqueue(request('B', { pid: 2005 }));
  const bWait = settled(queue.wait(b.key));
  await untilTrue(() => clock.now() >= 20 * MINUTE, 'twenty minutes on the fake clock');

  assert.equal(bWait.done, false);
  assert.ok(clock.sleeps.length >= 40, `${clock.sleeps.length} polls`);
  assert.ok(clock.sleeps.every((ms) => ms >= POLL_MS), `a poll came sooner than 30 s: ${clock.sleeps.filter((ms) => ms < POLL_MS)}`);
  assert.ok(clock.sleeps.length <= clock.now() / POLL_MS);
  queue.release(a.key);
  assert.equal((await bWait.promise).state, 'holding');
  queue.release(b.key);
});
