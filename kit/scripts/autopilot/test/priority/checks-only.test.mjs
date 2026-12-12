import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { constants, getPriority } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { readyChecks, runGate } from '../../gates.mjs';
import { runEndingTree } from '../../process-tree/run.mjs';
import { run } from '../../shell.mjs';
import { runStep } from '../../skill.mjs';
import { mainFolder } from '../support/sandbox.mjs';
import { recorders, restore, twoChecks, validConfig } from './support.mjs';

let previous = null;

afterEach(() => restore(previous));

function readyWith(priority) {
  const { root } = mainFolder();
  previous = useConfig(validConfig(twoChecks(priority)));
  const checks = readyChecks(root, ['api/app.py']);
  const table = {
    ready: () => {
      run('git', ['status']);
      run('gh', ['pr', 'view']);
      return runGate(checks, join(root, 'gate.log'));
    },
  };
  return { checks, table };
}

test('TC-checks-only-lowered-01 the checks start below normal, the step, its gh and git calls start with no priority, and nothing sets the process', async () => {
  const { checks, table } = readyWith();
  const { started, log } = recorders();
  await runStep('ready', {}, [], table);
  assert.equal(checks.length, 2);
  const lowered = started.filter(({ priority }) => priority === 'belowNormal').map(({ command }) => command);
  assert.deepEqual(lowered, checks.map(({ command }) => command));
  assert.deepEqual(started.filter(({ command }) => command === 'gh' || command === 'git').map(({ priority }) => priority), [undefined, undefined]);
  assert.ok(!log.some((entry) => entry.startsWith('priority(')));
});

test('TC-checks-only-lowered-02 the real supervisor lowers the check and not the caller, and leaves the check at the caller priority for normal', () => {
  const printer = ['-e', 'console.log(require("os").getPriority())'];
  const before = getPriority();
  const lowered = runEndingTree(process.execPath, printer, { timeoutMs: 20000, priority: 'belowNormal' });
  assert.equal(lowered.stdout.trim(), String(constants.priority.PRIORITY_BELOW_NORMAL));
  assert.equal(lowered.priorityRefused, undefined);
  assert.equal(getPriority(), before);
  const normal = runEndingTree(process.execPath, printer, { timeoutMs: 20000, priority: 'normal' });
  assert.equal(normal.stdout.trim(), String(before));
  assert.equal(getPriority(), before);
});

test('TC-checks-only-lowered-03 with checks.priority normal no check is lowered and nothing is set', async () => {
  const { table } = readyWith('normal');
  const { started, log } = recorders();
  await runStep('ready', {}, [], table);
  assert.ok(started.length >= 2);
  assert.ok(started.every(({ priority }) => priority === 'normal' || priority === undefined));
  assert.ok(!log.some((entry) => entry.startsWith('priority(')));
});

test('TC-checks-only-lowered-05 a refusal by the supervisor with EACCES or ESRCH leaves both checks and the result as without it and writes one line naming the code', async () => {
  for (const code of ['EACCES', 'ESRCH']) {
    const { table } = readyWith();
    recorders();
    const expected = await runStep('ready', {}, [], table);
    const refused = recorders({ refuseCheck: code });
    assert.deepEqual(await runStep('ready', {}, [], table), expected);
    assert.equal(refused.started.filter(({ priority }) => priority === 'belowNormal').length, 2);
    assert.equal(refused.stderr.length, 1);
    assert.match(refused.stderr[0], new RegExp(code));
    assert.equal(refused.stderr[0].trim().split('\n').length, 1);
  }
});
