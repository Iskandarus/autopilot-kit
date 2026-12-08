import { eventsOf, queueFolder, readHistory, readState, request, setup, settled, turns } from '../support.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openQueue } from '../../../resources/queue.mjs';
import { openStore } from '../../../resources/store.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';

const POLL_MS = 30 * 1000;
const names = (dir, key) => eventsOf(dir, key).map((line) => line.event);
const withoutKey = (dir, key) => writeFileSync(join(dir, 'resources-in-use.json'), JSON.stringify(readState(dir).filter((place) => place.key !== key)));

async function waiterBehind(holder = 'A') {
  const world = setup();
  const a = await world.queue.join(request(holder, { pid: 3001, minutes: 600 }));
  const b = world.queue.enqueue(request('B', { pid: 3002 }));
  const bWait = settled(world.queue.wait(b.key));
  await turns(3);
  return { ...world, a, b, bWait };
}

test('TC-queue-place-survives-01 one read that shows an empty state does not end a waiting place', async () => {
  const dir = queueFolder();
  const clock = fakeClock();
  const real = openStore(dir);
  let emptyRead = false;
  const store = { ...real, read: () => (emptyRead ? ((emptyRead = false), []) : real.read()) };
  const queue = openQueue({ dir, store, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });
  const a = await queue.join(request('A', { pid: 3001, minutes: 600 }));
  const b = queue.enqueue(request('B', { pid: 3002 }));
  const bWait = settled(queue.wait(b.key));
  await turns(3);
  emptyRead = true;
  await clock.sleep(POLL_MS);
  await turns(3);
  assert.equal(emptyRead, false);
  assert.equal(bWait.done, false);
  assert.deepEqual(readState(dir).map((place) => place.holder), ['A', 'B']);
  assert.deepEqual(names(dir, b.key), ['joined']);
  queue.release(a.key);
  assert.equal((await bWait.promise).state, 'holding');
  queue.release(b.key);
});

test('TC-queue-place-survives-02 a waiter whose place another writer dropped joins again at its old place and is admitted in turn', async () => {
  const { dir, queue, a, b, bWait } = await waiterBehind();
  const c = queue.enqueue(request('C', { pid: 3003 }));
  const cWait = settled(queue.wait(c.key));
  await turns(3);
  withoutKey(dir, b.key);
  queue.evaluate();
  await turns(10);
  assert.equal(bWait.done, false);
  const rows = readState(dir);
  assert.deepEqual(rows.map((place) => place.holder), ['A', 'B', 'C']);
  const back = rows[1];
  assert.equal(back.key, b.key);
  assert.equal(back.joinedAt, b.joinedAt);
  assert.equal(back.state, 'waiting');
  assert.deepEqual(names(dir, b.key), ['joined', 'rejoined']);
  queue.release(a.key);
  assert.equal((await bWait.promise).key, b.key);
  await turns(3);
  assert.equal(cWait.done, false);
  queue.release(b.key);
  assert.equal((await cWait.promise).key, c.key);
  queue.release(c.key);
});

for (const outcome of ['stopped', 'done', 'failed']) {
  test(`TC-queue-place-survives-03 a place ended on purpose as ${outcome} is not joined again`, async () => {
    const { dir, queue, a, b, bWait } = await waiterBehind();
    if (outcome === 'stopped') queue.leave(b.key);
    else queue.release(b.key, outcome);
    await assert.rejects(bWait.promise, { code: 'PLACE_GONE' });
    assert.deepEqual(readState(dir).map((place) => place.holder), ['A']);
    assert.deepEqual(names(dir, b.key), ['joined', 'ended']);
    queue.release(a.key);
  });
}

test('TC-queue-place-survives-04 a place whose waiter is alive is dropped as stale only when the probe of another queue says dead, and then joins again', async () => {
  const { dir, clock, queue, a, b, bWait } = await waiterBehind();
  const other = (answer) => openQueue({ dir, now: clock.now, alive: (pid) => answer || pid !== b.pid, watch: null });
  other(true).evaluate();
  assert.deepEqual(readState(dir).map((place) => place.key), [a.key, b.key]);
  assert.equal(readHistory(dir).some((line) => line.outcome === 'stale'), false);

  const dead = other(false);
  dead.evaluate();
  assert.deepEqual(eventsOf(dir, b.key).map((line) => line.outcome ?? line.event), ['joined', 'stale']);
  queue.evaluate();
  await turns(10);
  assert.equal(bWait.done, false);
  assert.deepEqual(names(dir, b.key), ['joined', 'ended', 'rejoined']);
  assert.equal(readState(dir).find((place) => place.key === b.key).joinedAt, b.joinedAt);
  queue.leave(b.key);
});

test('TC-queue-place-survives-05 a place ended on purpose after the waiter polled and before its transaction is not joined again', async () => {
  const dir = queueFolder();
  const clock = fakeClock();
  const real = openStore(dir);
  let ended = null;
  const store = {
    ...real,
    update(change) {
      if (ended) {
        const place = ended;
        ended = null;
        appendFileSync(join(dir, 'resources-history.jsonl'), `${JSON.stringify({ event: 'ended', key: place.key, outcome: 'stopped' })}\n`);
      }
      return real.update(change);
    },
  };
  const queue = openQueue({ dir, store, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });
  const a = await queue.join(request('A', { pid: 3001, minutes: 600 }));
  const b = queue.enqueue(request('B', { pid: 3002 }));
  const bWait = settled(queue.wait(b.key));
  await turns(3);
  withoutKey(dir, b.key);
  ended = b;
  await clock.sleep(POLL_MS);
  await assert.rejects(bWait.promise, { code: 'PLACE_GONE' });
  assert.deepEqual(readState(dir).map((place) => place.holder), ['A']);
  assert.deepEqual(names(dir, b.key), ['joined', 'ended']);
  queue.release(a.key);
});
