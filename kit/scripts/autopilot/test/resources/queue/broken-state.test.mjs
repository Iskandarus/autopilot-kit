import { HALF_WRITTEN, breakable, eventsOf, readState, request, settled, turns } from '../support.mjs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { openStore } from '../../../resources/store.mjs';

const WINDOW_MS = 75 * 1000;
const PAUSE_MS = 250;
const MINUTE = 60 * 1000;
const total = (pauses) => pauses.reduce((sum, pause) => sum + pause, 0);

async function waiterBehind(world) {
  const a = await world.queue.join(request('A', { pid: 3001, minutes: 600 }));
  const b = world.queue.enqueue(request('B', { pid: 3002 }));
  const bWait = settled(world.queue.wait(b.key));
  await turns(3);
  return { a, b, bWait };
}

test('TC-queue-broken-state-01 a waiter keeps its place while the state is broken for 60 s and is admitted after the repair', async () => {
  const world = breakable();
  const { a, b, bWait } = await waiterBehind(world);
  world.breakFor(60 * 1000);
  await turns(3);
  assert.equal(bWait.done, false);
  assert.equal(total(world.pauses), 60 * 1000);
  assert.ok(world.pauses.every((pause) => pause === PAUSE_MS));
  assert.deepEqual(readState(world.dir).map((place) => place.holder), ['A', 'B']);
  assert.deepEqual(eventsOf(world.dir, b.key).map((line) => line.event), ['joined']);
  world.queue.release(a.key);
  assert.equal((await bWait.promise).state, 'holding');
  world.queue.release(b.key);
});

for (const [name, action] of [['evaluate', (queue) => queue.evaluate()], ['enqueue', (queue) => queue.enqueue(request('A'))]]) {
  test(`TC-queue-broken-state-02 ${name} throws that the state is not JSON only after the 75 s window and leaves the folder as it was`, () => {
    const world = breakable();
    world.breakFor();
    assert.throws(() => action(world.queue), /is not JSON/);
    assert.ok(world.clock.now() >= WINDOW_MS);
    assert.ok(world.pauses.length > 1);
    assert.equal(readFileSync(world.file, 'utf8'), HALF_WRITTEN);
    assert.deepEqual(readdirSync(world.dir), ['resources-in-use.json']);
  });
}

test('TC-queue-broken-state-03 a waiter that fails on a state broken past the window removes its place once the state is whole', async () => {
  const world = breakable();
  const { a, b, bWait } = await waiterBehind(world);
  const holderBefore = readState(world.dir)[0];
  world.breakFor(WINDOW_MS + 5000);
  await assert.rejects(bWait.promise, /is not JSON/);
  assert.deepEqual(readState(world.dir).map((place) => place.key), [a.key]);
  assert.deepEqual(readState(world.dir)[0], holderBefore);
  const events = eventsOf(world.dir, b.key);
  assert.deepEqual(events.map((line) => line.event), ['joined', 'ended']);
  assert.equal(events[1].outcome, 'failed');
});

test('TC-queue-broken-state-04a a waiter that fails on a state that is no array has its failure in the history', async () => {
  const world = breakable();
  const { b, bWait } = await waiterBehind(world);
  writeFileSync(world.file, '{}');
  await assert.rejects(bWait.promise, /does not hold a JSON array/);
  assert.equal(readFileSync(world.file, 'utf8'), '{}');
  const ended = eventsOf(world.dir, b.key).filter((line) => line.event === 'ended');
  assert.deepEqual(ended.map((line) => line.outcome), ['failed']);
});

test('TC-queue-broken-state-04b a waiter whose state update throws is removed and its history line is failed', async () => {
  let calls = null;
  const world = breakable({
    wrapStore: (real) => ({
      ...real,
      update(change) {
        if (calls !== null) calls += 1;
        if (calls === 2) throw new Error('disk full');
        return real.update(change);
      },
    }),
  });
  const a = await world.queue.join(request('A', { pid: 3001, minutes: 600 }));
  calls = 0;
  const b = world.queue.enqueue(request('B', { pid: 3002 }));
  await world.clock.sleep(6 * MINUTE);
  await assert.rejects(world.queue.wait(b.key), /disk full/);
  assert.deepEqual(readState(world.dir).map((place) => place.key), [a.key]);
  const ended = eventsOf(world.dir, b.key).filter((line) => line.event === 'ended');
  assert.deepEqual(ended.map((line) => line.outcome), ['failed']);
});

test('the store reads a state that is whole at once without a pause', () => {
  const world = breakable();
  openStore(world.dir).update(() => ({ entries: [] }));
  assert.deepEqual(world.queue.evaluate(), []);
  assert.deepEqual(world.pauses, []);
});
