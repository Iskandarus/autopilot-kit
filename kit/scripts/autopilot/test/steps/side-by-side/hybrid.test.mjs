import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { AWS } from '../../resources/cloud/support.mjs';
import { HOLDER, historyLines } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { E2E, PULL_FAILED, RUFF, SLOW, butForm, drive, ownLogs, sideWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const ORDER = [RUFF, PYTEST, NODE_TEST, E2E, SLOW];
const FALLBACK = `(the remote run of ${PYTEST} gave no verdict: ${PULL_FAILED}; it runs here)`;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** The most places on the processor the gate held at once, by the history. */
function mostHeldHere() {
  const held = new Set();
  let most = 0;
  for (const { event, key } of historyLines(world.queued.dir)) {
    if (event === 'admitted') held.add(key);
    if (event === 'ended') held.delete(key);
    most = Math.max(most, held.size);
  }
  return most;
}

test('TC-cloud-checks-side-by-side-06 checks N in hybrid with cloudAtOnce 2 runs here, one at a time, what is marked local or fell back, beside the cloud', async () => {
  world = await sideWorld(
    { runOn: 'hybrid', atOnce: 2, extra: [E2E, SLOW], local: [NODE_TEST] },
    { cloud: { minutes: { [E2E]: 9 }, noVerdict: { [PYTEST]: 1 } }, here: { [NODE_TEST]: 2, [PYTEST]: 4, [SLOW]: 5 } },
  );

  const result = await drive(world, world.checks());

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(world.hereLines, [NODE_TEST, PYTEST, SLOW]);
  assert.deepEqual(world.tasks.map(({ name }) => name).sort(), [E2E, PYTEST].sort());
  const { chosen, ...remote } = result.remote;
  assert.deepEqual(remote, { ran: [E2E], fellBack: [{ check: PYTEST, reason: PULL_FAILED }] });
  assert.deepEqual(chosen, [[PYTEST, 0], [E2E, 8]].map(([check, used]) => ({ check, machine: AWS, reason: `${AWS} has a free place (${used} of 24 vCPU) and this computer is busy` })));
  const record = world.record();
  assert.deepEqual(butForm(record.checks).map(({ name, exitCode, remote }) => [name, exitCode, remote]), ORDER.map((name) => [name, 0, name === E2E ? true : undefined]));
  assert.equal(mostHeldHere(), 1);
  const text = world.recordLog();
  assert.equal(text.split('\n').filter((line) => line === FALLBACK).length, 1);
  const marks = [`=> ${RUFF} passed`, FALLBACK, ...ORDER.slice(1).map((name) => `=> ${name} passed`)].map((mark) => text.indexOf(mark));
  assert.deepEqual(marks, [...marks].sort((one, other) => one - other));
  assert.equal(marks.includes(-1), false);
  const blocks = ownLogs(record.log);
  assert.equal(blocks.length, 4);
  assert.ok(text.endsWith(blocks.join('')));
  assert.equal('overLocalLimit' in result, false);
});
