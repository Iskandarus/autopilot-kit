import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { children, finishedIn, placeLines, runHere } from '../local-limit/support.mjs';
import { DAY, FLUTTER, MINUTE, NODE, kindsWorld, seed } from './support.mjs';

afterEach(() => restoreRunner());

const HISTORY = [
  { kind: FLUTTER, ago: 5 * DAY, result: 'overLimit', ms: 5 * MINUTE, limitMs: 5 * MINUTE },
  { kind: FLUTTER, ago: 4 * DAY, result: 'overLimit', ms: 5 * MINUTE, limitMs: 5 * MINUTE },
  { kind: FLUTTER, ago: 3 * DAY, result: 'passed', ms: 3 * MINUTE, cloud: true },
  { kind: FLUTTER, ago: 2 * DAY, result: 'passed', ms: 4 * MINUTE, cloud: true },
  { kind: NODE, ago: DAY, result: 'passed', ms: 2 * MINUTE },
];

const FLUTTER_RUN = ['--', 'flutter', 'test', 'app/test/'];

test('TC-record-of-kinds-02 a run the record sends to the cloud exits 2, starts and joins nothing, and prints the record with both ways on', async () => {
  const world = kindsWorld();
  seed(world, HISTORY);
  const placesBefore = placeLines(world.dir, '').length;
  const kids = children(world.clock, [{ pid: 777 }]);

  const { code, err } = await runHere(FLUTTER_RUN, { cwd: world.root, ...world, kids });

  assert.equal(code, 2, err.join('\n'));
  assert.deepEqual(kids.started, []);
  assert.equal(placeLines(world.dir, '').length, placesBefore);
  assert.equal(err.length, 1, err.join('\n'));
  assert.ok(err[0].includes(`the last 2 runs of "${FLUTTER}" here took 5 min (2 stopped at the limit of 5 min); in the cloud the last 2 took 3.5 min`), err[0]);
  assert.ok(err[0].includes('run cloud') && err[0].includes('--why "<reason>"'), err[0]);
});

test('TC-record-of-kinds-02 with --why the same run goes on here past 5 min to its own code and its line holds the reason', async () => {
  const world = kindsWorld();
  seed(world, HISTORY);
  const fake = fakeAws({ clock: world.clock });
  const kids = children(world.clock, [{ pid: 777, exitAt: 12 * MINUTE, code: 3 }]);

  const { code, err } = await runHere(['--why', 'the cloud queue is full', ...FLUTTER_RUN], { cwd: world.root, ...world, kids });

  assert.equal(code, 3, err.join('\n'));
  assert.deepEqual(kids.ended, []);
  assert.deepEqual(fake.calls, []);
  const ran = finishedIn(world.dir).filter((line) => line.why !== undefined);
  assert.deepEqual(ran.map(({ kind, result, why }) => [kind, result, why]), [[FLUTTER, 'failed', 'the cloud queue is full']]);
});

test('TC-record-of-kinds-02 a kind that stays here joins at once and prints one line that names its 2 min', async () => {
  const world = kindsWorld();
  seed(world, HISTORY);
  const kids = children(world.clock, [{ pid: 777, exitAt: MINUTE, code: 0 }]);

  const { code, err } = await runHere(['--', 'node', '--test', 'kit/a/*'], { cwd: world.root, ...world, kids });

  assert.equal(code, 0, err.join('\n'));
  assert.equal(kids.started.length, 1);
  assert.equal(err.length, 1, err.join('\n'));
  assert.ok(err[0].includes(`"${NODE}" here took 2 min`), err[0]);
});

test('TC-record-of-kinds-02 a kind with no record prints nothing and a --short or --alone run is never asked', async () => {
  const world = kindsWorld();
  seed(world, HISTORY);

  for (const option of ['--short', '--alone']) {
    const kids = children(world.clock, [{ pid: 777, exitAt: MINUTE, code: 0 }]);
    const { code, err } = await runHere([option, ...FLUTTER_RUN], { cwd: world.root, ...world, kids });
    assert.deepEqual([code, err], [0, []], option);
  }
  const kids = children(world.clock, [{ pid: 778, exitAt: MINUTE, code: 0 }]);
  const unknown = await runHere(['--', 'pytest', '-q', 'api/'], { cwd: world.root, ...world, kids });
  assert.deepEqual([unknown.code, unknown.err], [0, []]);
});
