import { TEMP } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, test } from 'node:test';
import { masker } from '../../../checks/remote/masker.mjs';
import { unexpected } from '../../../checks/remote/remote.mjs';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { committedRepo } from '../../config/support.mjs';
import { KEY_ID, SECOND_TASK, SIGNATURE, TASK, failed, fakeAws, json, logPage, presignOf, remoteConfig, restoreRunner, runStep, started, stoppedTask, tempLeft, twoCommits } from './support.mjs';

const STEP = fileURLToPath(new URL('../../../checks/remote/remote.mjs', import.meta.url));

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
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

const UNREACHABLE = 'Could not connect to the endpoint URL: "https://ecs.us-east-1.amazonaws.com/"';
const urlOf = (aws) => presignOf(aws.of('s3 cp')[0].args[3].replace('s3://autopilot-checks-123456789012/', ''));

test('a stop-task that throws leaves its ARN in taskLeft and the other stop and the removal still run', async () => {
  previous = useConfig(validConfig(remoteConfig()));
  const { root, a } = twoCommits();
  const fake = fakeAws({
    script: {
      'ecs run-task': [started(), started(SECOND_TASK, 'FARGATE')],
      'ecs describe-tasks': [stoppedTask({ exitCode: 143, stopCode: 'SpotInterruption', stoppedReason: 'Your Spot Task was interrupted.' }), failed(255, UNREACHABLE)],
      'ecs stop-task': (call, aws) => {
        if (call.args.includes(TASK)) throw new Error(`stop-task broke on\n${urlOf(aws)}`);
        return json({ task: { taskArn: SECOND_TASK } });
      },
    },
  });
  const { code, stdout, json: answer } = await runStep(['pytest -q', a], { root });
  assert.equal(code, 1);
  assert.deepEqual([answer.result, answer.reason, answer.taskLeft], ['refused', UNREACHABLE, TASK]);
  assert.deepEqual(fake.of('ecs stop-task').map((call) => call.args[call.args.indexOf('--task') + 1]), [TASK, SECOND_TASK]);
  assert.equal(fake.of('s3 rm').length, 1);
  const log = readFileSync(answer.log, 'utf8');
  assert.ok(log.includes('<hidden>'), log);
  for (const text of [stdout, log]) assert.ok(!text.includes(KEY_ID) && !text.includes(SIGNATURE), text);
  assert.deepEqual(tempLeft(), []);
});

test('an s3 rm that throws still answers the outcome of the run with the URL hidden', async () => {
  previous = useConfig(validConfig(remoteConfig()));
  const { root, a } = twoCommits();
  const fake = fakeAws({ script: { 's3 rm': (call, aws) => { throw new Error(`remove broke on ${urlOf(aws)}`); } } });
  const { code, stdout, json: answer } = await runStep(['pytest -q', a], { root });
  assert.deepEqual([code, answer.result], [0, 'pass']);
  assert.equal(fake.of('s3 rm').length, 1);
  const log = readFileSync(answer.log, 'utf8');
  for (const text of [stdout, log]) assert.ok(!text.includes(KEY_ID) && !text.includes(SIGNATURE), text);
  assert.deepEqual(tempLeft(), []);
});

test('a run that throws past its own clean-up answers one refused JSON line with the job fields', async () => {
  previous = useConfig(validConfig(remoteConfig()));
  const { root, a, commonDir } = twoCommits();
  let log = null;
  const fake = fakeAws({ onCall: (call) => {
    if (call.op !== 'ecs run-task') return;
    const logs = join(commonDir, 'autopilot', 'logs');
    log = join(logs, readdirSync(logs).find((name) => name.startsWith('remote-')));
    rmSync(log);
    mkdirSync(log);
  } });
  const { code, stdout, json: answer } = await runStep(['pytest -q', a], { root });
  assert.equal(code, 1);
  assert.equal(stdout.split('\n').length, 2);
  assert.deepEqual([answer.ok, answer.result, answer.check, answer.commit, answer.log], [false, 'refused', 'pytest -q', a, log]);
  assert.match(answer.reason, /EISDIR|EPERM|EACCES/);
  assert.deepEqual(fake.of('ecs stop-task').map((call) => call.args[call.args.indexOf('--task') + 1]), [TASK]);
  assert.equal(fake.of('s3 rm').length, 1);
  assert.equal(answer.taskLeft, undefined);
  assert.deepEqual(tempLeft(), []);
});

test('the reason of an unexpected error is masked by the job\'s masker', () => {
  const mask = masker();
  const url = presignOf('checks/autopilot-example-sandbox/x.tar.gz');
  mask.hide(url);
  const line = JSON.parse(unexpected(new Error(`it broke\nfetching ${url} failed`), { mask, check: 'pytest -q' }));
  assert.deepEqual([line.result, line.check, line.reason], ['refused', 'pytest -q', 'fetching <hidden> failed']);
});

test('the reason of an unexpected error is hidden before its last line is taken', () => {
  const mask = masker();
  mask.hide('first part\nsecond part');

  assert.equal(JSON.parse(unexpected(new Error('the key first part\nsecond part was refused'), { mask })).reason, 'the key <hidden> was refused');
});

test('the reason of an unexpected error that ends with a line end keeps its last line', () => {
  assert.equal(JSON.parse(unexpected(new Error('it broke\nno route\n'))).reason, 'no route');
});

test('a secret that holds another one is hidden whole, whichever the masker was given first', () => {
  for (const secrets of [['key-1', 'key-1-and-its-rest'], ['key-1-and-its-rest', 'key-1']]) {
    const mask = masker();
    secrets.forEach(mask.hide);

    assert.equal(mask.clean('first key-1-and-its-rest, then key-1'), 'first <hidden>, then <hidden>');
  }
});

test('a secret is hidden without the spaces and line ends it was given with, and one of several lines with any line end', () => {
  for (const [secret, text] of [['key-1\n', 'the key-1 of'], [' key-1\r\n', 'the key-1 of'], ['one\ntwo\n', 'the one\r\ntwo of'], ['one\r\ntwo', 'the one\ntwo of']]) {
    const mask = masker();
    mask.hide(secret);

    assert.equal(mask.clean(text), 'the <hidden> of');
  }
});

test('a secret with the signs of a pattern is hidden as it stands, and an empty one hides nothing', () => {
  const mask = masker();
  for (const secret of ['a.b*(c)$1', '', ' \n', undefined, null]) mask.hide(secret);

  assert.equal(mask.clean('a.b*(c)$1 but not aXb, undefined or null'), '<hidden> but not aXb, undefined or null');
});
