import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { baselineChecks, readyChecks, runGate } from '../../gates.mjs';
import { recorders, restore, twoChecks, validConfig } from './support.mjs';

let previous = null;

afterEach(() => restore(previous));

function gateWith(priority) {
  const { root } = mainFolder();
  previous = useConfig(validConfig(twoChecks(priority)));
  return { root, log: join(root, 'gate.log') };
}

const commandsOf = (checks) => checks.map(({ command }) => command);

test('TC-low-priority-01 the gate lowers the priority before the first check, for baseline and for ready', () => {
  const { root, log } = gateWith();
  const steps = { baseline: baselineChecks(root), ready: readyChecks(root, ['api/app.py']) };
  for (const [step, checks] of Object.entries(steps)) {
    const { log: calls } = recorders();
    runGate(checks, log);
    assert.equal(checks.length, 2, step);
    assert.deepEqual(calls, ['priority(10)', ...commandsOf(checks)], step);
  }
});

test('TC-low-priority-03 the gate lowers for "belowNormal" and for the field absent, and never for "normal"', () => {
  for (const [priority, expected] of [['normal', []], ['belowNormal', ['priority(10)']], [undefined, ['priority(10)']]]) {
    const { root, log } = gateWith(priority);
    const checks = readyChecks(root, []);
    const { log: calls } = recorders();
    runGate(checks, log);
    assert.deepEqual(calls, [...expected, ...commandsOf(checks)], String(priority));
  }
});

test('TC-low-priority-04 a refusal with EACCES or ESRCH leaves the checks and the result as they were and tells stderr once', () => {
  for (const code of ['EACCES', 'ESRCH']) {
    const { root, log } = gateWith();
    const checks = readyChecks(root, []);
    recorders();
    const expected = runGate(checks, log);
    const refused = recorders({ refuse: code });
    assert.deepEqual(runGate(checks, log), expected);
    assert.deepEqual(refused.log, ['priority(10)', ...commandsOf(checks)]);
    assert.equal(refused.stderr.length, 1);
    assert.match(refused.stderr[0], new RegExp(code));
    assert.equal(refused.stderr[0].trim().split('\n').length, 1);
    runGate(checks, log);
    assert.equal(refused.stderr.length, 1);
  }
});
