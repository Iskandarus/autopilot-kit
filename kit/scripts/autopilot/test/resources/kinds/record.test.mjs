import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kindsOf } from '../../../heavy/history/kinds.mjs';
import { children, runHere } from '../local-limit/support.mjs';
import { DAY, FLUTTER, MINUTE, NODE, entriesOf, kinds, kindsWorld, seed } from './support.mjs';

const HISTORY = [
  { kind: FLUTTER, ago: 5 * DAY, result: 'overLimit', ms: 5 * MINUTE, limitMs: 5 * MINUTE },
  { kind: FLUTTER, ago: 4 * DAY, result: 'overLimit', ms: 5 * MINUTE, limitMs: 5 * MINUTE },
  { kind: FLUTTER, ago: 3 * DAY, result: 'passed', ms: 3 * MINUTE, cloud: true },
  { kind: FLUTTER, ago: 2 * DAY, result: 'passed', ms: 4 * MINUTE, cloud: true },
  { kind: NODE, ago: DAY, result: 'passed', ms: 2 * MINUTE },
  { kind: 'run: pytest -q other/**', ago: DAY, result: 'passed', ms: 9 * MINUTE, repo: 'd:/other/repo' },
];

test('TC-record-of-kinds-01 kinds --json prints one object a kind of this repository with the times here and in the cloud and a proposal', async () => {
  const world = kindsWorld();
  seed(world, HISTORY);

  const entries = await entriesOf({ cwd: world.root, ...world });

  assert.deepEqual(entries, [
    { kind: FLUTTER, here: { runs: 2, medianMinutes: 5, overLimit: 2 }, cloud: { runs: 2, medianMinutes: 3.5 }, hereOnly: null, propose: 'cloud' },
    { kind: NODE, here: { runs: 1, medianMinutes: 2, overLimit: 0 }, cloud: null, hereOnly: null, propose: 'cloud' },
  ]);
});

test('TC-record-of-kinds-01 kinds --kind flutter prints one line with the stops at the limit and the proposal cloud', async () => {
  const world = kindsWorld();
  seed(world, HISTORY);

  const { code, stdout } = await kinds(['--kind', 'flutter'], { cwd: world.root, ...world });

  assert.equal(code, 0);
  assert.equal(stdout.split('\n').length, 1, stdout);
  assert.ok(stdout.includes('2 stopped at the limit') && stdout.endsWith('proposal: cloud'), stdout);
});

const NOW = 100 * DAY;
const here = (ago, result, ms, limitMs) => ({ kind: FLUTTER, at: new Date(NOW - ago).toISOString(), result, ms, limitMs, machine: 'm', resource: 'cpu' });
const proposals = (lines, limitMs = 5 * MINUTE) => kindsOf(lines, { limitMs, now: NOW }).map(({ propose, here: counted }) => [propose, counted?.medianMinutes ?? null]);
const stopped = (ago, limitMs = 5 * MINUTE) => here(ago, 'overLimit', limitMs, limitMs);

test('TC-record-of-kinds-03 the median of five forgives one slow run: 2, 2, 6 stopped at 5, 2, 2 stays here', () => {
  const lines = [here(5 * DAY, 'passed', 2 * MINUTE), here(4 * DAY, 'passed', 2 * MINUTE), here(3 * DAY, 'overLimit', 6 * MINUTE, 5 * MINUTE), here(2 * DAY, 'passed', 2 * MINUTE), here(DAY, 'passed', 2 * MINUTE)];
  assert.deepEqual(proposals(lines), [['here', 2]]);
});

test('TC-record-of-kinds-03 one run stopped at 5 is proposed to the cloud', () => {
  assert.deepEqual(proposals([stopped(DAY)]), [['cloud', 5]]);
});

test('TC-record-of-kinds-03 two runs stopped at 5 that are 14 days and 1 s old give no entry, and 14 days exactly still count', () => {
  assert.deepEqual(proposals([stopped(14 * DAY + 1000), stopped(14 * DAY + 1000)]), []);
  assert.deepEqual(proposals([stopped(14 * DAY), stopped(14 * DAY)]), [['cloud', 5]]);
});

test('TC-record-of-kinds-03 two runs stopped at 5 under a limit of 10 now stay here with no median', () => {
  assert.deepEqual(proposals([stopped(2 * DAY), stopped(DAY)], 10 * MINUTE), [['here', null]]);
});

test('TC-record-of-kinds-03 two runs stopped at 5 with no limit stay here', () => {
  assert.deepEqual(proposals([stopped(2 * DAY), stopped(DAY)], null), [['here', null]]);
});

test('TC-record-of-kinds-03 two runs stopped at 5 under localLimitMinutes false stay here', async () => {
  const world = kindsWorld({ change: (raw) => { raw.checks.localLimitMinutes = false; } });
  seed(world, [{ kind: FLUTTER, ago: 2 * DAY, result: 'overLimit', ms: 5 * MINUTE, limitMs: 5 * MINUTE }, { kind: FLUTTER, ago: DAY, result: 'overLimit', ms: 5 * MINUTE, limitMs: 5 * MINUTE }]);

  const entries = await entriesOf({ cwd: world.root, ...world });

  assert.deepEqual(entries.map(({ propose, here: counted }) => [propose, counted]), [['here', null]]);
});

test('TC-record-of-kinds-03 only the last 5 runs in a place count', () => {
  const lines = [...[6, 5, 4, 3, 2].map((ago) => stopped(ago * DAY)), ...[3, 2, 1].map((ago) => here(ago * 60 * MINUTE, 'passed', MINUTE))];
  assert.deepEqual(proposals(lines), [['here', 1]]);
});

test('TC-record-of-kinds-01 a catalogue check line gives no entry and a run of its kind is never sent to the cloud', async () => {
  const world = kindsWorld();
  seed(world, [
    { kind: 'node-tests', command: 'node --test', ago: 3 * DAY, result: 'overLimit', ms: 5 * MINUTE, limitMs: 5 * MINUTE },
    { kind: 'node-tests', command: 'node --test', ago: 2 * DAY, result: 'overLimit', ms: 5 * MINUTE, limitMs: 5 * MINUTE },
  ]);
  const kids = children(world.clock, [{ pid: 777, exitAt: MINUTE, code: 0 }]);

  assert.deepEqual(await entriesOf({ cwd: world.root, ...world }), []);
  const { code, err } = await runHere(['--kind', 'node-tests', '--', 'node', '--test'], { cwd: world.root, ...world, kids });

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(err, []);
});

test('TC-record-of-kinds-01 the lines name "1 run" for one and the stops at the limit without a limit of today', async () => {
  const world = kindsWorld();
  seed(world, [
    { kind: FLUTTER, ago: 3 * DAY, result: 'overLimit', ms: 7 * MINUTE, limitMs: 7 * MINUTE },
    { kind: FLUTTER, ago: 2 * DAY, result: 'passed', ms: 3 * MINUTE, cloud: true },
  ]);

  const { stdout } = await kinds([], { cwd: world.root, ...world });

  assert.ok(stdout.includes('here 1 run, median 7 min, 1 stopped at the limit; cloud 1 run, median 3 min'), stdout);
});
