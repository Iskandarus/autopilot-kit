import { MINUTE, eventsOf, readHistory, readState, request, settled, setup, turns } from '../support.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const eventNames = (dir, key) => eventsOf(dir, key).map((line) => line.event);

test('TC-resource-queue-01 three exclusive joiners are let in in their order, a leaver never, each with its history', async () => {
  const { dir, clock, queue } = setup();
  const a = await queue.join(request('A', { minutes: 60 }));
  const b = queue.enqueue(request('B', { minutes: 20 }));
  const bWait = settled(queue.wait(b.key));
  const c = queue.enqueue(request('C', { minutes: 30 }));
  const cWait = settled(queue.wait(c.key));
  await turns(3);

  assert.equal(a.state, 'holding');
  assert.equal(bWait.done, false);
  assert.equal(cWait.done, false);
  const rows = queue.list();
  assert.deepEqual(rows.map((row) => [row.holder, row.state, row.position]), [['A', 'holding', 1], ['B', 'waiting', 2], ['C', 'waiting', 3]]);
  assert.equal(rows[0].waitMs, null);
  assert.equal(rows[1].waitMs, Date.parse(a.until) - clock.now());
  assert.equal(rows[2].waitMs, Date.parse(a.until) - clock.now() + 20 * MINUTE);
  assert.ok(rows[1].waitMs > 50 * MINUTE);

  assert.equal(queue.release(a.key), true);
  assert.equal((await bWait.promise).state, 'holding');
  await turns(3);
  assert.equal(cWait.done, false);

  const d = queue.enqueue(request('D'));
  const dWait = settled(queue.wait(d.key));
  assert.equal(queue.release(b.key), true);
  assert.equal((await cWait.promise).state, 'holding');
  await turns(3);
  assert.equal(dWait.done, false);
  assert.equal(queue.leave(d.key), true);
  await assert.rejects(dWait.promise, { code: 'PLACE_GONE' });
  assert.equal(queue.release(c.key), true);

  for (const key of [a.key, b.key, c.key]) {
    assert.deepEqual(eventNames(dir, key), ['joined', 'admitted', 'ended']);
    assert.equal(eventsOf(dir, key).at(-1).outcome, 'done');
  }
  assert.deepEqual(eventNames(dir, d.key), ['joined', 'ended']);
  assert.equal(eventsOf(dir, d.key).at(-1).outcome, 'stopped');
  assert.deepEqual(readState(dir), []);
});

test('TC-resource-queue-02 shared places hold together, an exclusive one waits for them and a shared one behind it waits for the exclusive one', async () => {
  const { queue } = setup();
  const s1 = await queue.join(request('S1', { exclusive: false }));
  const s2 = await queue.join(request('S2', { exclusive: false }));
  assert.deepEqual([s1.state, s2.state], ['holding', 'holding']);
  const x = queue.enqueue(request('X'));
  const xWait = settled(queue.wait(x.key));
  const s3 = queue.enqueue(request('S3', { exclusive: false }));
  const s3Wait = settled(queue.wait(s3.key));
  await turns(3);
  assert.deepEqual([xWait.done, s3Wait.done], [false, false]);

  queue.release(s1.key);
  await turns(3);
  assert.deepEqual([xWait.done, s3Wait.done], [false, false]);

  queue.release(s2.key);
  assert.equal((await xWait.promise).state, 'holding');
  await turns(3);
  assert.equal(s3Wait.done, false);

  queue.release(x.key);
  assert.equal((await s3Wait.promise).state, 'holding');
  queue.release(s3.key);
});

test('TC-resource-queue-02 a hand-written entry with no state blocks a shared and an exclusive joiner like a holding place', async () => {
  const { dir, dead, queue } = setup();
  const old = { resource: 'cpu', exclusive: true, holder: 'old-session', agent: 'Lead', project: 'other', what: 'a hand-written run', pid: 4242, since: '1970-01-01T00:00:00.000Z', until: '1970-01-01T05:00:00.000Z' };
  writeFileSync(join(dir, 'resources-in-use.json'), JSON.stringify([old]));
  const shared = queue.enqueue(request('J1', { exclusive: false }));
  const sharedWait = settled(queue.wait(shared.key));
  const exclusive = queue.enqueue(request('J2'));
  const exclusiveWait = settled(queue.wait(exclusive.key));
  await turns(3);
  assert.deepEqual([sharedWait.done, exclusiveWait.done], [false, false]);
  assert.deepEqual(readState(dir)[0], old);

  dead.add(4242);
  queue.evaluate();
  assert.equal((await sharedWait.promise).state, 'holding');
  await turns(3);
  assert.equal(exclusiveWait.done, false);
  queue.release(shared.key);
  assert.equal((await exclusiveWait.promise).state, 'holding');
  queue.release(exclusive.key);

  const oldEnd = readHistory(dir).find((line) => line.holder === 'old-session');
  assert.equal(oldEnd.event, 'ended');
  assert.equal(oldEnd.outcome, 'stale');
  assert.equal(oldEnd.key, 'cpu|old-session|1970-01-01T00:00:00.000Z|4242|');
});

for (const resource of ['emulator-5554', 'port:8080', 'mouse-keyboard']) {
  test(`TC-resource-queue-03 ${resource} joined as shared is stored exclusive and a second joiner waits for the first`, async () => {
    const { dir, queue } = setup();
    const first = await queue.join(request('P1', { resource, exclusive: false }));
    assert.equal(first.exclusive, true);
    assert.equal(readState(dir)[0].exclusive, true);
    const second = queue.enqueue(request('P2', { resource, exclusive: false }));
    assert.equal(second.exclusive, true);
    const secondWait = settled(queue.wait(second.key));
    await turns(3);
    assert.equal(secondWait.done, false);
    queue.release(first.key);
    assert.equal((await secondWait.promise).state, 'holding');
    queue.release(second.key);
  });
}
