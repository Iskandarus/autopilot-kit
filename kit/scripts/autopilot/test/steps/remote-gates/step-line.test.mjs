import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { SECOND_TASK, answered, failed, fakeAws, json, remoteConfig, restoreRunner, runStep, started, stoppedTask, taskState, twoCommits } from '../../checks/remote/support.mjs';
import { gateConfig } from './support.mjs';

const VCPU_LIMIT = "You've reached the limit on the number of vCPUs you can run concurrently";
const SERVER_ERROR = 'An error occurred (ServerException) when calling the RunTask operation (reached max retries: 2): Server Error';
const NO_CAPACITY = json({ tasks: [], failures: [{ reason: 'Capacity is unavailable at this time.' }] });
const DENIED = 'upload failed: ./commit.tar.gz to s3://autopilot-checks-123456789012/checks/x.tar.gz An error occurred (AccessDenied) when calling the PutObject operation: Access Denied';
const NEW_FIELDS = ['taskMayHaveStarted', 'startedBy', 'stopped'];
const PASS_KEYS = ['ok', 'result', 'check', 'commit', 'exitCode', 'log', 'capacity', 'seconds'];

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
});

const present = (answer) => NEW_FIELDS.filter((name) => name in answer);

async function answerOf({ raw = remoteConfig(), configured = validConfig(raw), script, check = 'pytest -q', onCall, signals, clock }) {
  previous = useConfig(configured);
  const { root, a, commonDir } = twoCommits();
  fakeAws({ clock, script, onCall: (call) => onCall?.(call, commonDir) });
  return (await runStep([check, a], { root, signals, clock })).json;
}

const MAY_HAVE_STARTED = [
  { name: 'a run-task answer lost twice', script: { 'ecs run-task': [answered(''), answered('')] } },
  { name: 'a lost run-task answer and then a service error', script: { 'ecs run-task': [answered(''), failed(254, SERVER_ERROR)] } },
  { name: 'no Spot capacity, then a lost answer and no capacity on FARGATE', script: { 'ecs run-task': [NO_CAPACITY, answered(''), NO_CAPACITY] } },
  { name: 'a lost answer and no capacity on Spot, then a quota refusal on FARGATE', script: { 'ecs run-task': [answered(''), NO_CAPACITY, json({ tasks: [], failures: [{ reason: VCPU_LIMIT }] })] } },
];

for (const { name, script } of MAY_HAVE_STARTED) {
  test(`TC-remote-gates-05 ${name} gives taskMayHaveStarted and startedBy on a refused line`, async () => {
    const answer = await answerOf({ script });
    assert.equal(answer.result, 'refused');
    assert.equal(answer.taskMayHaveStarted, true);
    assert.equal(answer.startedBy, 'autopilot-example-sandbox');
    assert.equal(answer.stopped, undefined);
  });
}

const NONE = [
  { name: 'a quota failure of run-task', script: { 'ecs run-task': [json({ tasks: [], failures: [{ reason: VCPU_LIMIT }] })] } },
  { name: 'a refused s3 cp', script: { 's3 cp': [failed(1, DENIED)] } },
  { name: 'no remote section', raw: sandboxConfig() },
  { name: 'an unknown check', check: 'flutter test' },
  { name: 'a service error answered at once', script: { 'ecs run-task': [failed(254, SERVER_ERROR)] } },
];

for (const { name, ...example } of NONE) {
  test(`TC-remote-gates-05 ${name} gives none of the three fields`, async () => {
    const answer = await answerOf(example);
    assert.equal(answer.result, 'refused');
    assert.deepEqual(present(answer), []);
  });
}

for (const [when, at] of [['before', 'ecs register-task-definition'], ['during', 'ecs describe-tasks']]) {
  test(`TC-remote-gates-05 a SIGINT ${when} the run gives stopped: true`, async () => {
    const signals = new EventEmitter();
    const answer = await answerOf({ signals, onCall: (call) => { if (call.op === at) setImmediate(() => signals.emit('SIGINT')); } });
    assert.equal(answer.result, 'refused');
    assert.equal(answer.stopped, true);
    assert.equal(answer.taskMayHaveStarted, undefined);
    assert.equal(answer.startedBy, undefined);
  });
}

test('TC-remote-gates-08 a SIGINT followed by an unexpected error at the end of the run gives stopped: true', async () => {
  const signals = new EventEmitter();
  const answer = await answerOf({ signals, onCall: (call, commonDir) => {
    if (call.op !== 's3 rm') return;
    const logs = join(commonDir, 'autopilot', 'logs');
    const log = join(logs, readdirSync(logs)[0]);
    rmSync(log);
    mkdirSync(log);
    signals.emit('SIGINT');
  } });
  assert.deepEqual([answer.result, answer.stopped], ['refused', true]);
  assert.match(answer.reason, /EISDIR|EPERM|EACCES/);
});

test('TC-remote-gates-07 a check name two areas share is refused with both folders named and no aws call', async () => {
  const calls = [];
  const answer = await answerOf({ configured: gateConfig({ web: true }), onCall: ({ op }) => calls.push(op) });
  assert.equal(answer.result, 'refused');
  assert.equal(answer.reason, '2 checks are named "pytest -q", in the folders api, web; give their areas a label to tell them apart.');
  assert.deepEqual(calls, []);
});

test('TC-remote-gates-05 the pass, fail and timedOut lines carry exactly the fields they did', async () => {
  const limited = remoteConfig();
  limited.checks.areas[0].checks[1].timeoutMinutes = 20;
  const lines = {
    pass: await answerOf({}),
    fail: await answerOf({ script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] } }),
    timedOut: await answerOf({
      raw: limited,
      clock: fakeClock(),
      script: { 'ecs describe-tasks': (call, aws) => (aws.of('ecs stop-task').length > 0 ? stoppedTask({ exitCode: null, stopCode: 'UserInitiated', stoppedReason: 'stopped' }) : taskState('RUNNING')) },
    }),
  };
  assert.deepEqual(Object.values(lines).map((line) => line.result), ['pass', 'fail', 'timedOut']);
  for (const line of Object.values(lines)) assert.deepEqual(Object.keys(line), PASS_KEYS);
  const afterLostSpot = await answerOf({ script: { 'ecs run-task': [answered(''), NO_CAPACITY, started(SECOND_TASK, 'FARGATE')] } });
  assert.deepEqual([afterLostSpot.result, Object.keys(afterLostSpot)], ['pass', PASS_KEYS]);
});
