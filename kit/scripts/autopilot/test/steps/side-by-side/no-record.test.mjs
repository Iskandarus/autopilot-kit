import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, test } from 'node:test';
import { readState } from '../../resources/support.mjs';
import { HOLDER, ISSUE, MINUTE } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { E2E, HEAVY, QUOTA, VCPU_LIMIT, cloudLines, drive, gatePlaces, hold, readText, sideWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const OLDER = JSON.stringify({ issue: ISSUE, written: 'by an older run' });

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const placeOf = (name) => `checks ${ISSUE}: ${name}`;
const outcomeOf = (name) => cloudLines(world).find((line) => line.event === 'ended' && line.what === placeOf(name))?.outcome;

/** Starts `checks N` beside an older record of the issue and drives it until `until()` holds; answers `{ running }`, its promise. */
async function begin(mode, options, until) {
  world = await sideWorld(mode, options);
  mkdirSync(dirname(world.recordFile()), { recursive: true });
  writeFileSync(world.recordFile(), OLDER);
  const running = world.checks();
  await drive(world, running, { until });
  return { running };
}

/** Asserts that every task started got exactly one stop-task, none started after the first stop, each place of `names` ended stopped and no record was written. */
function assertStoppedAll(names) {
  const started = world.tasks.map(({ arn }) => arn).sort();
  const stops = world.fake.of('ecs stop-task');
  assert.deepEqual(stops.map((call) => call.args[call.args.indexOf('--task') + 1]).sort(), started);
  const firstStop = stops[0]?.index ?? Infinity;
  assert.deepEqual(world.fake.of('ecs run-task').filter((call) => call.index > firstStop), []);
  assert.deepEqual(names.map(outcomeOf), names.map(() => 'stopped'));
  assert.deepEqual(gatePlaces(readState(world.queued.dir)), []);
  assert.equal(readText(world.recordFile()), OLDER);
}

test('TC-cloud-checks-side-by-side-05 a SIGINT at 5 min stops the three checks running in the cloud and writes no record', async () => {
  const { running } = await begin({ atOnce: 3 }, {}, () => world.queued.clock.now() >= 5 * MINUTE);
  assert.equal(world.tasks.length, 3);

  world.fake.signals.emit('SIGINT');
  const result = await drive(world, running);

  assert.equal(result.ok, false);
  assert.ok(result.reason.startsWith(`checks was stopped by a signal while ${PYTEST}, ${NODE_TEST} and ${E2E} ran remotely, and started nothing more, so no record was written. `), result.reason);
  assertStoppedAll(HEAVY);
});

test('TC-cloud-checks-side-by-side-05 node --test refused by the cloud stops the others and writes no record', async () => {
  world = await sideWorld({ atOnce: 3 }, { cloud: { refuse: { [NODE_TEST]: QUOTA } } });
  mkdirSync(dirname(world.recordFile()), { recursive: true });
  writeFileSync(world.recordFile(), OLDER);

  const result = await drive(world, world.checks());

  assert.deepEqual([result.ok, result.reason], [false, `The cloud gave no verdict on ${NODE_TEST}: ${VCPU_LIMIT}. checks.runOn is "cloud", so nothing ran on this machine.`]);
  assert.equal(result.remote.noVerdict.check, NODE_TEST);
  assert.equal(world.tasks.some(({ name }) => name === NODE_TEST), false);
  assertStoppedAll(world.tasks.map(({ name }) => name));
});

test('TC-cloud-checks-side-by-side-05 the waiting place of node --test e2e given up stops the two running and writes no record', async () => {
  const waitingE2e = () => gatePlaces(readState(world.queued.dir)).find(({ what, state }) => what === placeOf(E2E) && state === 'waiting');
  const { running } = await begin({ atOnce: 3, vcpuAtOnce: 16 }, {}, () => Boolean(waitingE2e()) && world.tasks.length === 2);
  const { key } = waitingE2e();

  world.queued.queue.leave(key);
  const result = await drive(world, running);

  assert.deepEqual([result.ok, result.reason], [false, `The queue gave checks no place for ${E2E}: the place ${key} is no longer in the queue. Call checks again.`]);
  assertStoppedAll(HEAVY);
});

const REFUSED = [false, `The cloud gave no verdict on ${NODE_TEST}: ${VCPU_LIMIT}. checks.runOn is "cloud", so nothing ran on this machine.`];

/** Starts `checks N` beside an older record with the refusal of ${NODE_TEST} and `holds`; answers `{ running }`, its promise. */
async function refusedWith(holds) {
  world = await sideWorld({ atOnce: 3 }, { cloud: { refuse: { [NODE_TEST]: QUOTA }, holds } });
  mkdirSync(dirname(world.recordFile()), { recursive: true });
  writeFileSync(world.recordFile(), OLDER);
  return { running: world.checks() };
}

function assertRefused(result) {
  assert.deepEqual([result.ok, result.reason], REFUSED);
  assert.equal(result.remote.noVerdict.check, NODE_TEST);
  assert.equal(world.fake.of('s3 rm').length, world.fake.of('s3 cp').length);
  assertStoppedAll([PYTEST, E2E]);
  assert.equal(outcomeOf(NODE_TEST), 'failed');
}

test('TC-side-by-side-refusal-timing-01 the refusal of node --test stops node --test e2e while its archive is still to be packed', async () => {
  const describing = hold();
  const refusing = hold();
  const { running } = await refusedWith([
    { op: 'ecs describe-task-definition', nth: 3, until: describing.promise },
    { op: 'ecs run-task', name: NODE_TEST, until: refusing.promise },
  ]);
  await drive(world, running, { until: () => world.fake.of('s3 cp').length === 2 });

  refusing.release();
  await drive(world, running, { until: () => [NODE_TEST, PYTEST].every((name) => outcomeOf(name) !== undefined) });
  assert.equal(outcomeOf(E2E), undefined);

  describing.release();
  const result = await drive(world, running);

  assertRefused(result);
  assert.equal(world.fake.of('s3 cp').length, 2);
  assert.equal(world.fake.of('ecs run-task').length, 2);
  assert.equal(outcomeOf(E2E), 'stopped');
});

test('TC-side-by-side-refusal-timing-02 the refusal of node --test comes after the archive of node --test e2e is uploaded', async () => {
  const describing = hold();
  const refusing = hold();
  const uploading = hold();
  const { running } = await refusedWith([
    { op: 'ecs describe-task-definition', nth: 3, until: describing.promise },
    { op: 'ecs run-task', name: NODE_TEST, until: refusing.promise },
    { op: 's3 cp', nth: 3, until: uploading.promise },
  ]);
  await drive(world, running, { until: () => world.fake.of('s3 cp').length === 2 });

  describing.release();
  await drive(world, running, { until: () => world.fake.of('s3 cp').length === 3 });

  refusing.release();
  await drive(world, running, { until: () => [NODE_TEST, PYTEST].every((name) => outcomeOf(name) !== undefined) });
  assert.equal(outcomeOf(E2E), undefined);

  uploading.release();
  const result = await drive(world, running);

  assertRefused(result);
  assert.equal(world.fake.of('s3 cp').length, 3);
  assert.equal(world.fake.of('s3 rm').length, 3);
  assert.equal(world.fake.of('ecs run-task').length, 2);
  assert.equal(outcomeOf(E2E), 'stopped');
});
