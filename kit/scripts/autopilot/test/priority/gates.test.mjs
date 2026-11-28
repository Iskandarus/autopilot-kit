import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { baselineChecks, readyChecks, runGate } from '../../gates.mjs';
import { runStep } from '../../skill.mjs';
import { recorders, restore, twoChecks, validConfig } from './support.mjs';

let previous = null;

afterEach(() => restore(previous));

function stepsWith(priority, paths = []) {
  const { root } = mainFolder();
  previous = useConfig(validConfig(twoChecks(priority)));
  const log = join(root, 'gate.log');
  const planned = { baseline: baselineChecks(root), ready: readyChecks(root, paths) };
  const table = Object.fromEntries(Object.entries(planned).map(([name, checks]) => [name, () => runGate(checks, log)]));
  return { table, planned, log };
}

const commandsOf = (checks) => checks.map(({ command }) => command);

test('TC-low-priority-01 a step lowers the priority before its first check, for baseline and for ready', async () => {
  const { table, planned } = stepsWith(undefined, ['api/app.py']);
  for (const step of ['baseline', 'ready']) {
    const { log: calls } = recorders();
    await runStep(step, {}, [], table);
    assert.equal(planned[step].length, 2, step);
    assert.deepEqual(calls, ['priority(10)', ...commandsOf(planned[step])], step);
  }
});

test('TC-low-priority-01 a step that runs no checks does not lower the priority', async () => {
  const { table } = stepsWith();
  const { log: calls } = recorders();
  await runStep('status', {}, [], { ...table, status: () => ({ ok: true }) });
  assert.deepEqual(calls, []);
});

test('TC-low-priority-03 a step lowers for "belowNormal" and for the field absent, and never for "normal"', async () => {
  for (const [priority, expected] of [['normal', []], ['belowNormal', ['priority(10)']], [undefined, ['priority(10)']]]) {
    const { table, planned } = stepsWith(priority);
    const { log: calls } = recorders();
    await runStep('ready', {}, [], table);
    assert.deepEqual(calls, [...expected, ...commandsOf(planned.ready)], String(priority));
  }
});

test('TC-low-priority-04 a refusal with EACCES or ESRCH leaves the checks and the result as they were and tells stderr once', async () => {
  for (const code of ['EACCES', 'ESRCH']) {
    const { table, planned } = stepsWith();
    recorders();
    const expected = await runStep('ready', {}, [], table);
    const refused = recorders({ refuse: code });
    assert.deepEqual(await runStep('ready', {}, [], table), expected);
    assert.deepEqual(refused.log, ['priority(10)', ...commandsOf(planned.ready)]);
    assert.equal(refused.stderr.length, 1);
    assert.match(refused.stderr[0], new RegExp(code));
    assert.equal(refused.stderr[0].trim().split('\n').length, 1);
    await runStep('baseline', {}, [], table);
    assert.equal(refused.stderr.length, 1);
  }
});
