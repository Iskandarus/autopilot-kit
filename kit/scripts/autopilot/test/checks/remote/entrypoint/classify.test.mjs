import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { failed } from '../support.mjs';
import { LINES, restoreWorld, stoppedWith } from './support.mjs';

afterEach(restoreWorld);

const argOf = (call, flag) => call.args[call.args.indexOf(flag) + 1];

for (const [exitCode, line] of Object.entries(LINES)) {
  test(`TC-entrypoint-failure-03 the code ${exitCode} with the line of the entrypoint last answers refused with the line and no taskLeft`, async () => {
    const run = await stoppedWith(Number(exitCode), [['starting', line]]);

    assert.equal(run.code, 1);
    assert.deepEqual([run.answer.ok, run.answer.result, run.answer.exitCode, run.answer.reason], [false, 'refused', null, line]);
    assert.equal('taskLeft' in run.answer, false);
    assert.match(run.text, new RegExp(`=> pytest -q refused: ${line.replace(/[()".]/g, '\\$&')}\\n\\n$`));
    assert.equal(run.reads, 1);
    assert.deepEqual(run.fake.of('s3 rm').map((call) => call.args[2]), run.fake.of('s3 cp').map((call) => call.args[3]));
    assert.deepEqual(run.tempLeft, []);
  });
}

test('TC-entrypoint-failure-03 the line is cut to 300 characters', async () => {
  const run = await stoppedWith(125, [[`autopilot-entrypoint: ${'x'.repeat(400)}`]]);

  assert.equal(run.answer.reason.length, 300);
  assert.ok(run.answer.reason.startsWith('autopilot-entrypoint: xxx'));
});

test('TC-entrypoint-failure-03 a CR at the end of the line is trimmed in the match', async () => {
  const run = await stoppedWith(120, [[`${LINES[120]}\r`, '']]);

  assert.deepEqual([run.answer.result, run.answer.reason], ['refused', LINES[120]]);
});

test('a refused run whose stop-task fails as the task has stopped names no taskLeft', async () => {
  const gone = failed(254, 'An error occurred (InvalidParameterException) when calling the StopTask operation: The referenced task was not found.');
  const run = await stoppedWith(120, [[LINES[120]]], { script: { 'ecs stop-task': [gone] } });

  assert.deepEqual([run.answer.result, run.answer.reason], ['refused', LINES[120]]);
  assert.equal('taskLeft' in run.answer, false);
  assert.equal(run.fake.of('ecs stop-task').length, 1);
  assert.equal(argOf(run.fake.of('ecs stop-task')[0], '--task'), run.fake.startedTasks()[0]);
});

const COMMANDS = [
  { name: '124 with the line of the entrypoint', code: 124, reads: [['autopilot-entrypoint: the limit of 5 seconds was reached']], count: 1 },
  { name: '127 with the line of the entrypoint', code: 127, reads: [['autopilot-entrypoint: the command "x" could not be started (ENOENT)']], count: 1 },
  { name: '1 with the line in the middle of 3 lines', code: 1, reads: [['one', LINES[120], 'three']], count: 1 },
  { name: '120 with the line followed by one more line', code: 120, reads: [[LINES[120], 'one more']], count: 3, note: true },
  { name: '120 with only output of the command', code: 120, reads: [['collected 12 items', '1 failed']], count: 3, note: true },
  { name: '137 with no line', code: 137, reads: [['Killed']], count: 1 },
];

for (const { name, code, reads, count, note } of COMMANDS) {
  test(`TC-entrypoint-failure-04 the code ${name} is a fail with the code, and never refused`, async () => {
    const run = await stoppedWith(code, reads);

    assert.deepEqual([run.answer.ok, run.answer.result, run.answer.exitCode], [false, 'fail', code]);
    assert.equal(run.reads, count);
    assert.deepEqual(run.waits, [5000, 10000].slice(0, count - 1));
    assert.match(run.text, new RegExp(`=> pytest -q failed with ${code}\\n\\n$`));
    assert.equal(run.text.includes(`(the code ${code} is taken as the command's: the log holds no autopilot-entrypoint: line)`), Boolean(note));
  });
}
