import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../config/active.mjs';
import { replaceRunner } from '../../shell.mjs';
import { json } from '../checks/remote/support.mjs';
import { HOLDER } from '../steps/ready/support.mjs';
import { NODE_TEST, PYTEST, readyWorld } from '../steps/remote-gates/support.mjs';
import { checksWorld } from '../steps/remote-checks/support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const SHA = '5e1f00d0000000000000000000000000000000aa';
const REFUSED_CLOUD = { 'ecs run-task': [json({ tasks: [], failures: [{ reason: 'x' }] })] };
const OUTSIDE = new Set(['gh', 'git', 'aws']);

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

function lowered(opened) {
  world = opened;
  useConfig({ ...config(), checks: { ...config().checks, priority: 'belowNormal' } });
  const chain = replaceRunner(null);
  const calls = [];
  replaceRunner((command, args, options = {}) => {
    calls.push({ line: [command, ...args].join(' '), command, priority: options.priority });
    return chain(command, args, options);
  });
  return calls;
}

function assertOnlyChecksLowered(calls, expected) {
  const checks = calls.filter(({ command }) => !OUTSIDE.has(command));
  assert.deepEqual(checks.map(({ line }) => line).filter((line) => expected.includes(line)), expected);
  assert.ok(checks.every(({ priority }) => priority === 'belowNormal'), JSON.stringify(checks.filter(({ priority }) => priority !== 'belowNormal')));
  const outside = calls.filter(({ command }) => OUTSIDE.has(command));
  assert.ok(outside.length > 0);
  assert.ok(outside.every(({ priority }) => priority === undefined), JSON.stringify(outside.filter(({ priority }) => priority !== undefined)));
}

const LOCAL = { config: { extra: true, remote: false } };
const AFTER_REFUSED_CLOUD = { config: { extra: true }, script: REFUSED_CLOUD };

for (const [name, options, expected] of [
  ['local checks with a heavy one behind a queue place', LOCAL, [PYTEST, NODE_TEST]],
  ['the local run after a refused cloud run', AFTER_REFUSED_CLOUD, [PYTEST, NODE_TEST]],
]) {
  test(`TC-checks-only-lowered-01 ready on ${name} lowers only the checks`, async () => {
    const calls = lowered(await readyWorld(options));
    const result = await world.ready();
    assert.equal(result.ok, true, result.reason);
    assert.ok(world.places().some(({ event }) => event === 'joined'));
    assertOnlyChecksLowered(calls, expected);
  });

  test(`TC-checks-only-lowered-01 ready --solo on ${name} lowers only the checks`, async () => {
    const calls = lowered(await readyWorld(options));
    const result = await world.ready('--solo');
    assert.equal(result.ok, true, result.reason);
    assertOnlyChecksLowered(calls, expected);
  });

  test(`TC-checks-only-lowered-01 baseline on ${name} lowers only the checks`, async () => {
    const calls = lowered(await readyWorld({ ...options, world: { originMain: SHA } }));
    const { steps } = await import('../../skill.mjs');
    const result = await steps.baseline(world.context);
    assert.equal(result.ok, true, result.reason);
    assertOnlyChecksLowered(calls, expected);
  });

  test(`TC-checks-only-lowered-01 checks N on ${name} lowers only the checks`, async () => {
    const calls = lowered(await checksWorld(options));
    const result = await world.checks();
    assert.equal(result.ok, true, result.reason);
    assert.ok(world.joined().length > 0);
    assertOnlyChecksLowered(calls, expected);
  });
}
