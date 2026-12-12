import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { SECOND_TASK, answered, failed, fakeAws, json, logPage, remoteConfig, restoreRunner, runStep, started, stoppedTask, taskState, tempLeft, twoCommits } from './support.mjs';

const INTERRUPTED = 'Your Spot Task was interrupted.';
const NO_SPOT_CAPACITY = 'Capacity is unavailable at this time. Please try again later or in a different availability zone';

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
});

const capacityOf = (call) => call.args[call.args.indexOf('--capacity-provider-strategy') + 1];

function interruptedThen(onDemand) {
  return {
    'ecs run-task': [started(), started(SECOND_TASK, 'FARGATE')],
    'ecs describe-tasks': [
      stoppedTask({ exitCode: 143, stopCode: 'SpotInterruption', stoppedReason: INTERRUPTED }),
      taskState('RUNNING', { taskArn: SECOND_TASK, capacityProviderName: 'FARGATE' }),
      stoppedTask({ exitCode: onDemand, taskArn: SECOND_TASK, capacityProviderName: 'FARGATE' }),
    ],
    'logs get-log-events': [logPage(['collecting ...'], 'f/1'), logPage([], 'f/1'), logPage(['collected 12 items'], 'f/2'), logPage(['12 passed in 3.41s'], 'f/3'), logPage([], 'f/3')],
  };
}

async function stepWith(script) {
  previous = useConfig(validConfig(remoteConfig()));
  const { root, a } = twoCommits();
  const clock = fakeClock();
  const fake = fakeAws({ clock, script });
  const ran = await runStep(['pytest -q', a], { root, clock });
  return { ...ran, fake, clock, log: readFileSync(ran.json.log, 'utf8') };
}

test('TC-remote-check-04 a Spot interruption runs the check once more on FARGATE, which answers the result', async () => {
  const { code, json: answer, fake, clock, log } = await stepWith(interruptedThen(0));
  const runs = fake.of('ecs run-task');
  assert.deepEqual(runs.map(capacityOf), ['capacityProvider=FARGATE_SPOT,weight=1', 'capacityProvider=FARGATE,weight=1']);
  assert.equal(code, 0);
  assert.deepEqual({ ok: answer.ok, result: answer.result, exitCode: answer.exitCode, capacity: answer.capacity }, { ok: true, result: 'pass', exitCode: 0, capacity: 'FARGATE' });
  assert.equal(answer.seconds, Math.round(clock.now() / 1000));
  assert.ok(answer.seconds * 1000 > runs[1].at, `${answer.seconds} s does not cover the first run`);
  assert.ok(log.indexOf(INTERRUPTED) > 0 && log.indexOf(INTERRUPTED) < log.indexOf('collected 12 items'), log);
  assert.ok(log.trimEnd().endsWith('=> pytest -q passed'), log);
  const removals = fake.of('s3 rm');
  assert.equal(removals.length, 1);
  assert.ok(removals[0].index > fake.of('ecs describe-tasks').at(-1).index);
  assert.equal(fake.of('s3 presign').length, 2);
  assert.equal(fake.of('ecs stop-task').length, 0);
  assert.deepEqual(tempLeft(), []);
});

test('TC-remote-check-04 a FARGATE run that exits 1 answers fail and no third run starts', async () => {
  const { code, json: answer, fake } = await stepWith(interruptedThen(1));
  assert.equal(code, 1);
  assert.deepEqual([answer.ok, answer.result, answer.exitCode, answer.capacity], [false, 'fail', 1, 'FARGATE']);
  assert.equal(fake.of('ecs run-task').length, 2);
});

test('TC-remote-check-04 a run-task that finds no Spot capacity gets one FARGATE run the same way', async () => {
  const { code, json: answer, fake, log } = await stepWith({
    'ecs run-task': [json({ tasks: [], failures: [{ arn: 'arn:aws:ecs:us-east-1:123456789012:capacity-provider/FARGATE_SPOT', reason: NO_SPOT_CAPACITY }] }), started(SECOND_TASK, 'FARGATE')],
    'ecs describe-tasks': [taskState('RUNNING', { taskArn: SECOND_TASK, capacityProviderName: 'FARGATE' }), stoppedTask({ taskArn: SECOND_TASK, capacityProviderName: 'FARGATE' })],
  });
  assert.equal(code, 0);
  assert.deepEqual(fake.of('ecs run-task').map(capacityOf), ['capacityProvider=FARGATE_SPOT,weight=1', 'capacityProvider=FARGATE,weight=1']);
  assert.deepEqual([answer.ok, answer.result, answer.exitCode, answer.capacity], [true, 'pass', 0, 'FARGATE']);
  assert.ok(log.indexOf(NO_SPOT_CAPACITY) < log.indexOf('collected 12 items'), log);
  assert.equal(fake.of('s3 rm').length, 1);
  assert.equal(fake.of('ecs stop-task').length, 0);
});

const UNREACHABLE = 'Could not connect to the endpoint URL: "https://ecs.us-east-1.amazonaws.com/"';
const tokenOf = (call) => call.args[call.args.indexOf('--client-token') + 1];

const TIMED_OUT = { ok: false, status: null, timedOut: true, stdout: '', stderr: '' };
const RUN_DENIED = 'An error occurred (AccessDeniedException) when calling the RunTask operation: User: arn:aws:iam::123456789012:user/autopilot-runner is not authorized to perform: ecs:RunTask';
const NO_CAPACITY_ERROR = `An error occurred (ServerException) when calling the RunTask operation: ${NO_SPOT_CAPACITY}`;

for (const [name, lost] of [['a failed', failed(255, UNREACHABLE)], ['a timed out', TIMED_OUT], ['an unparseable', answered('<html>gateway timeout</html>')]]) {
  test(`${name} run-task answer goes once more with the same client token`, async () => {
    const { code, json: answer, fake } = await stepWith({ 'ecs run-task': [lost, started()] });
    const runs = fake.of('ecs run-task');
    assert.equal(runs.length, 2);
    assert.match(tokenOf(runs[0]), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    assert.equal(tokenOf(runs[1]), tokenOf(runs[0]));
    assert.deepEqual(runs.map(capacityOf), ['capacityProvider=FARGATE_SPOT,weight=1', 'capacityProvider=FARGATE_SPOT,weight=1']);
    assert.deepEqual([code, answer.result, answer.capacity], [0, 'pass', 'FARGATE_SPOT']);
  });
}

test('a run-task whose answer is lost twice answers refused naming the started-by mark of a task that may run', async () => {
  const { code, json: answer, fake } = await stepWith({ 'ecs run-task': [failed(255, UNREACHABLE)] });
  assert.equal(fake.of('ecs run-task').length, 2);
  assert.equal(code, 1);
  assert.equal(answer.result, 'refused');
  assert.equal(answer.reason, `A task may have started under --started-by autopilot-example-sandbox: ${UNREACHABLE}`);
  assert.equal(fake.of('ecs stop-task').length, 0);
  assert.equal(fake.of('s3 rm').length, 1);
});

test('a run-task the service refuses with exit 254 answers its own line with no second ask', async () => {
  const { code, json: answer, fake } = await stepWith({ 'ecs run-task': [failed(254, RUN_DENIED), started()] });
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.deepEqual([code, answer.result, answer.reason], [1, 'refused', RUN_DENIED]);
  assert.equal(fake.of('ecs stop-task').length, 0);
  assert.equal(fake.of('s3 rm').length, 1);
});

test('a run-task error that finds no Spot capacity gets one FARGATE run', async () => {
  const { code, json: answer, fake, log } = await stepWith({
    'ecs run-task': [failed(254, NO_CAPACITY_ERROR), started(SECOND_TASK, 'FARGATE')],
    'ecs describe-tasks': [taskState('RUNNING', { taskArn: SECOND_TASK, capacityProviderName: 'FARGATE' }), stoppedTask({ taskArn: SECOND_TASK, capacityProviderName: 'FARGATE' })],
  });
  assert.deepEqual(fake.of('ecs run-task').map(capacityOf), ['capacityProvider=FARGATE_SPOT,weight=1', 'capacityProvider=FARGATE,weight=1']);
  assert.deepEqual([code, answer.result, answer.exitCode, answer.capacity], [0, 'pass', 0, 'FARGATE']);
  assert.ok(log.indexOf(NO_SPOT_CAPACITY) >= 0 && log.indexOf(NO_SPOT_CAPACITY) < log.indexOf('collected 12 items'), log);
});

test('the run on FARGATE gets a client token of its own', async () => {
  const { fake } = await stepWith(interruptedThen(0));
  const [spot, onDemand] = fake.of('ecs run-task').map(tokenOf);
  assert.ok(spot && onDemand && spot !== onDemand, `${spot} ${onDemand}`);
});
