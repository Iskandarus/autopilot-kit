import { MINUTE, eventsOf, readState, request, setup, turns } from '../support.mjs';
import { alone, short, states } from './support.mjs';
import { fakeChild } from '../../heavy/run/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runQueued } from '../../../resources/run.mjs';
import { openQueue as openOlderQueue } from './older/queue.mjs';

/** The new queue and the older one on one state file and one clock. */
function both(options) {
  const parts = setup(options);
  return { ...parts, older: openOlderQueue({ dir: parts.dir, now: parts.clock.now, sleep: parts.clock.sleep, alive: (pid) => !parts.dead.has(pid), watch: null }) };
}

const placeOf = (dir, holder) => readState(dir).find((place) => place.holder === holder);

test('TC-short-runs-beside-heavy-04 an older heavy place left waiting beside a short run is let in by the next heartbeat of that run', async () => {
  const clock = fakeClock({ stepped: true });
  const { dir, queue, older } = both({ clock });
  const h1 = queue.enqueue(request('H1'));
  const fake = fakeChild();
  const { holder, agent, project, what, resource, exclusive, short: isShort, minutes } = short('S');
  const running = runQueued({ place: { holder, agent, project, what, resource, exclusive, short: isShort, minutes }, command: 'node', stdio: 'ignore' }, { queue, launch: fake.launch, endTree: fake.endTree, err: () => {} });
  await turns(3);
  older.enqueue(request('H2'));
  assert.deepEqual(older.list().map((row) => [row.holder, row.state, row.exclusive]), [['H1', 'holding', true], ['S', 'holding', false], ['H2', 'waiting', true]]);

  clock.advance(10 * 1000);
  older.release(h1.key);
  older.evaluate();
  assert.deepEqual(states(dir), { S: 'holding', H2: 'waiting' });
  clock.advance(50 * 1000);
  await turns(3);
  assert.deepEqual(states(dir), { S: 'holding', H2: 'holding' });
  fake.child.emit('exit', 0);
  assert.equal(await running, 0);
});

test('TC-short-runs-beside-heavy-04 an older reader lets no short run in beside an alone place and keeps the short key of the one it lets in', () => {
  const { dir, queue, older } = both();
  const l = queue.enqueue(alone('L'));
  const s = queue.enqueue(short('S'));
  older.evaluate();
  assert.deepEqual(states(dir), { L: 'holding', S: 'waiting' });
  older.heartbeat(l.key, { minutes: 30 });
  assert.equal(placeOf(dir, 'L').alone, true);
  older.release(l.key);
  assert.deepEqual(states(dir), { S: 'holding' });
  older.heartbeat(s.key, { minutes: 3 });
  assert.deepEqual([placeOf(dir, 'S').short, placeOf(dir, 'S').exclusive], [true, false]);
});

test('TC-short-runs-beside-heavy-04 an older reader lets no alone place in beside a short run and keeps the alone key of the one it lets in', () => {
  const { dir, queue, older } = both();
  const s = queue.enqueue(short('S'));
  queue.enqueue(alone('L'));
  older.evaluate();
  assert.deepEqual(states(dir), { S: 'holding', L: 'waiting' });
  older.release(s.key);
  assert.deepEqual([placeOf(dir, 'L').state, placeOf(dir, 'L').alone, placeOf(dir, 'L').exclusive], ['holding', true, true]);
});

test('TC-short-runs-beside-heavy-04 an older reader keeps a short run at 17 min while its process lives and drops it as stale once that is gone', () => {
  const { dir, clock, dead, queue, older } = both();
  const s = queue.enqueue(short('S', { pid: 2001 }));
  clock.wait(3 * MINUTE + 1000);
  older.evaluate();
  assert.deepEqual(states(dir), { S: 'holding' });
  clock.wait(17 * MINUTE - clock.now());
  older.evaluate();
  assert.deepEqual(states(dir), { S: 'holding' });
  dead.add(2001);
  older.evaluate();
  assert.deepEqual(states(dir), {});
  assert.equal(eventsOf(dir, s.key).at(-1).outcome, 'stale');
});
