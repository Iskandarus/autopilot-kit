import { openQueue as openOlderQueue } from '../cloud/older/queue.mjs';
import { cloudPlace } from '../cloud/support.mjs';
import { command, shared, short, states } from '../short/support.mjs';
import { MINUTE, eventsOf, readState, request, turns } from '../support.mjs';
import { device, joining, printedPlace, steppedSetup, whole } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const kindIn = (listed, holder) => listed.split('\n').find((line) => line.includes(`  ${holder}`)).split('  ')[3];

test('TC-whole-machine-place-01 a whole place waits for every other place of this computer, holds it alone and lets in those behind it at its end', async () => {
  const parts = steppedSetup();
  const { dir, queue } = parts;
  const a = queue.enqueue(device('A'));
  const b = queue.enqueue(short('B'));
  queue.enqueue(cloudPlace('C'));
  const w = await joining(parts, 'W', ['cpu', '--whole']);
  queue.enqueue(request('D'));
  queue.enqueue(request('E', { resource: 'port:8080' }));
  queue.enqueue(short('F'));
  const behind = { C: 'holding', D: 'waiting', E: 'waiting', F: 'waiting' };
  assert.deepEqual(states(dir), { A: 'holding', B: 'holding', W: 'waiting', ...behind });
  assert.equal(kindIn((await command(['list'], parts)).out, 'W'), 'whole');

  queue.release(b.key);
  await turns(3);
  assert.equal(w.done, false);
  assert.deepEqual(states(dir), { A: 'holding', W: 'waiting', ...behind });

  queue.release(a.key);
  const place = await printedPlace(w);
  assert.deepEqual([place.resource, place.exclusive, place.whole, place.state], ['cpu', true, true, 'holding']);
  assert.deepEqual(states(dir), { W: 'holding', ...behind });
  assert.equal(kindIn((await command(['list'], parts)).out, 'W'), 'whole');

  queue.release(place.key);
  assert.deepEqual(states(dir), { C: 'holding', D: 'holding', E: 'holding', F: 'holding' });
  assert.deepEqual(eventsOf(dir, place.key).map(({ event, whole }) => [event, whole]), [['joined', true], ['admitted', true], ['ended', true]]);
});

test('TC-whole-machine-place-01 a queue of an older kit on the same file lets no cpu place in beside a whole one and keeps its keys', async () => {
  const parts = steppedSetup();
  const { dir, clock } = parts;
  const { key } = await printedPlace(await joining(parts, 'W', ['cpu', '--whole']));
  const older = openOlderQueue({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });

  for (const place of [request('heavy'), shared('light'), short('brief')]) older.enqueue(place);
  clock.wait(10 * MINUTE);
  older.heartbeat(key, { minutes: 30 });

  assert.deepEqual(states(dir), { W: 'holding', heavy: 'waiting', light: 'waiting', brief: 'waiting' });
  assert.equal(readState(dir)[0].whole, true);
});

for (const [state, others] of [['waits', { A: 'holding' }], ['holds', {}]]) {
  test(`a whole place that ${state} goes with its process and lets in the places behind it`, () => {
    const { dir, dead, queue } = steppedSetup();
    for (const holder of Object.keys(others)) queue.enqueue(device(holder));
    queue.enqueue(whole('W', { pid: 4001 }));
    queue.enqueue(request('D'));
    assert.deepEqual(states(dir), { ...others, W: state === 'waits' ? 'waiting' : 'holding', D: 'waiting' });

    dead.add(4001);
    queue.evaluate();

    assert.deepEqual(states(dir), { ...others, D: 'holding' });
  });
}

test('a whole place whose expected end passed with no heartbeat goes, and one kept alive stays', () => {
  const { dir, clock, queue } = steppedSetup();
  const w = queue.enqueue(whole('W', { minutes: 20 }));
  queue.enqueue(device('E', { minutes: 60 }));
  clock.wait(19 * MINUTE);
  queue.heartbeat(w.key, { minutes: 20 });
  clock.wait(19 * MINUTE);
  queue.evaluate();
  assert.deepEqual(states(dir), { W: 'holding', E: 'waiting' });
  clock.wait(2 * MINUTE);
  queue.evaluate();
  assert.deepEqual(states(dir), { E: 'holding' });
});

test('a waiter behind a whole place that leaves keeps nobody waiting', () => {
  const { dir, queue } = steppedSetup();
  const w = queue.enqueue(whole('W'));
  const d = queue.enqueue(request('D'));
  queue.enqueue(request('D2'));
  queue.leave(d.key);
  queue.release(w.key);
  assert.deepEqual(states(dir), { D2: 'holding' });
});
