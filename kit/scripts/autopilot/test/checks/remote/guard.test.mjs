import { TEMP } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { committedRepo } from '../../config/support.mjs';
import { KEY_ID, SIGNATURE, TASK, failed, fakeAws, logPage, presignOf, remoteConfig, restoreRunner, runStep, tempLeft, twoCommits } from './support.mjs';

const STEP = fileURLToPath(new URL('../../../checks/remote/remote.mjs', import.meta.url));

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`a ${signal} while the task runs stops the task, removes the upload and answers refused`, async () => {
    previous = useConfig(validConfig(remoteConfig()));
    const { root, a } = twoCommits();
    const signals = new EventEmitter();
    const fake = fakeAws({ onCall: (call, aws) => {
      if (call.op === 'ecs describe-tasks' && aws.of(call.op).length === 1) setImmediate(() => signals.emit(signal));
    } });
    const { code, json } = await runStep(['pytest -q', a], { root, signals });
    assert.equal(code, 1);
    assert.deepEqual([json.ok, json.result, json.reason], [false, 'refused', `Stopped by ${signal} before the check ended.`]);
    assert.deepEqual(fake.of('ecs stop-task').map((call) => call.args[call.args.indexOf('--task') + 1]), [TASK]);
    assert.equal(fake.of('s3 rm').length, 1);
    assert.equal(json.taskLeft, undefined);
    assert.equal(signals.listenerCount(signal), 0);
    assert.deepEqual(tempLeft(), []);
  });
}

test('a stop-task that fails names the task ARN in taskLeft', async () => {
  previous = useConfig(validConfig(remoteConfig()));
  const { root, a } = twoCommits();
  const signals = new EventEmitter();
  fakeAws({
    script: { 'ecs stop-task': [failed(254, 'An error occurred (AccessDeniedException) when calling the StopTask operation')] },
    onCall: (call, aws) => {
      if (call.op === 'ecs describe-tasks' && aws.of(call.op).length === 1) setImmediate(() => signals.emit('SIGTERM'));
    },
  });
  const { json } = await runStep(['pytest -q', a], { root, signals, clock: fakeClock() });
  assert.equal(json.taskLeft, TASK);
  assert.equal(json.result, 'refused');
});

test('a presigned URL the container echoes is hidden in the log', async () => {
  previous = useConfig(validConfig(remoteConfig()));
  const { root, a } = twoCommits();
  const fake = fakeAws({
    script: {
      'logs get-log-events': [(call, aws) => logPage([`fetching ${presignOf(aws.of('s3 cp')[0].args[3].replace('s3://autopilot-checks-123456789012/', ''))}`], 'f/1'), logPage([], 'f/1')],
    },
  });
  const { stdout, json } = await runStep(['pytest -q', a], { root });
  const log = readFileSync(json.log, 'utf8');
  assert.ok(log.includes('fetching <hidden>'), log);
  for (const text of [stdout, log]) {
    assert.ok(!text.includes(KEY_ID));
    assert.ok(!text.includes(SIGNATURE));
  }
  assert.equal(fake.of('s3 rm').length, 1);
});

test('the step exits 2 with one refused JSON line when autopilot.config.json does not load', () => {
  const root = committedRepo(join(mkdtempSync(join(TEMP, 'remote-cli-')), 'main'), { 'autopilot.config.json': '{ "repository": ' });
  const ran = spawnSync(process.execPath, [STEP, 'pytest -q'], { cwd: root, encoding: 'utf8' });
  assert.equal(ran.status, 2, ran.stderr);
  const answer = JSON.parse(ran.stdout);
  assert.deepEqual([answer.ok, answer.result, answer.reason], [false, 'refused', 'autopilot.config.json: the file is not valid JSON.']);
});
