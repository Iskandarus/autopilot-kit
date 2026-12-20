import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { openQueue } from '../../../resources/queue.mjs';
import { fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { cloudPlace } from '../cloud/support.mjs';
import { runCloud } from '../in-cloud/support.mjs';
import { children, runHere } from '../local-limit/support.mjs';
import { request } from '../support.mjs';
import { DAY, FLUTTER, MINUTE, entriesOf, kinds, kindsWorld, seed } from './support.mjs';

afterEach(() => restoreRunner());

const FLUTTER_RUN = ['--', 'flutter', 'test', 'app/test/'];
const WAITS = 'now a place is expected in 20 min here and in 12 min in the cloud';
const full = { change: (raw) => { raw.remote.vcpuAtOnce = 8; } };

/** Fills this computer for 20 min and the cloud of `world` for 12. */
function fillBoth({ dir, clock }) {
  const queue = openQueue({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });
  queue.enqueue(request('another', { minutes: 20 }));
  queue.enqueue(cloudPlace('another', { vcpu: 8, capacity: 8, minutes: 12, runnerPid: process.pid }));
}

function filledWorld(runs) {
  const world = kindsWorld(full);
  seed(world, runs);
  fillBoth(world);
  return world;
}

const STOPPED = { kind: FLUTTER, ago: DAY, result: 'overLimit', ms: 5 * MINUTE, limitMs: 5 * MINUTE };

test('kinds adds the wait in each queue now to its line and its JSON', async () => {
  const world = filledWorld([STOPPED]);

  const { stdout } = await kinds([], { cwd: world.root, ...world });
  const [entry] = await entriesOf({ cwd: world.root, ...world });

  assert.ok(stdout.endsWith(`; ${WAITS}; proposal: cloud`), stdout);
  assert.deepEqual(entry.wait, { here: 20, cloud: 12 });
});

test('kinds of a project with no cloud names the wait here alone', async () => {
  const world = kindsWorld({ change: (raw) => { raw.checks.runOn = 'local'; } });
  seed(world, [STOPPED]);

  const { stdout } = await kinds([], { cwd: world.root, ...world });

  assert.ok(stdout.endsWith('; now a place is expected in 0 min here; proposal: here'), stdout);
});

test('the question about a kind the record sends to the cloud names the wait in each queue now', async () => {
  const world = filledWorld([STOPPED]);
  const kids = children(world.clock, [{ pid: 777 }]);

  const { code, err } = await runHere(FLUTTER_RUN, { cwd: world.root, ...world, kids });

  assert.equal(code, 2, err.join('\n'));
  assert.ok(err[0].includes(WAITS), err[0]);
});

test('the question about a kind recorded as here only names the wait in each queue now', async () => {
  const world = filledWorld([{ kind: FLUTTER, ago: DAY, result: 'passed', ms: 8 * MINUTE, why: 'needs the emulator' }]);
  fakeAws({ clock: world.clock });

  const { clock, dir } = world;
  const { code, last } = await runCloud(['--cwd', world.root, ...FLUTTER_RUN], { clock, dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });

  assert.equal(code, 2, last);
  assert.ok(last.includes(WAITS), last);
});
