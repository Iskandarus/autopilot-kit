import { breakable, eventsOf, readHistory, readState, request } from '../support.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { runQueued } from '../../../resources/run.mjs';

const WINDOW_MS = 75 * 1000;
const neverWakes = (_, signal) => new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }));

function fakeLaunch(onLaunch = () => {}) {
  const launch = () => {
    launch.calls += 1;
    onLaunch();
    const child = new EventEmitter();
    child.pid = 4001;
    setImmediate(() => child.emit('exit', 0));
    return child;
  };
  launch.calls = 0;
  return launch;
}

test('TC-queue-broken-state-05 a run whose waiting fails on a state broken past the window never launches and leaves no place behind', async () => {
  let updates = 0;
  let world;
  world = breakable({
    wrapStore: (real) => ({
      ...real,
      update(change) {
        const result = real.update(change);
        updates += 1;
        if (updates === 1) world.breakFor(WINDOW_MS + 5000);
        return result;
      },
    }),
  });
  const launch = fakeLaunch();
  await assert.rejects(runQueued({ place: request('A', { exclusive: false }), command: 'node' }, { queue: world.queue, launch }), /is not JSON/);
  assert.equal(launch.calls, 0);
  assert.deepEqual(readState(world.dir).filter((place) => place.pid === process.pid), []);
  const ended = readHistory(world.dir).filter((line) => line.event === 'ended');
  assert.deepEqual(ended.map((line) => line.outcome), ['failed']);
});

test('TC-queue-broken-state-06 a holder whose release meets a state broken for 10 s releases its place as done once it is repaired', async () => {
  let world;
  const launch = fakeLaunch(() => world.breakFor(10 * 1000));
  world = breakable();
  const code = await runQueued({ place: request('A', { exclusive: false }), command: 'node' }, { queue: { ...world.queue, sleep: neverWakes }, launch });
  assert.equal(code, 0);
  assert.equal(launch.calls, 1);
  assert.deepEqual(world.pauses.reduce((sum, pause) => sum + pause, 0), 10 * 1000);
  assert.deepEqual(readState(world.dir), []);
  const key = readHistory(world.dir)[0].key;
  assert.deepEqual(eventsOf(world.dir, key).map((line) => [line.event, line.outcome]), [['joined', undefined], ['admitted', undefined], ['ended', 'done']]);
});
