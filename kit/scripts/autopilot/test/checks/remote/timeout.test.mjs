import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { TASK, failed, fakeAws, logPage, remoteConfig, restoreRunner, runStep, stoppedTask, taskState, tempLeft, twoCommits } from './support.mjs';

const UNREACHABLE = 'Could not connect to the endpoint URL: "https://ecs.us-east-1.amazonaws.com/"';

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
});

function limitedTo20() {
  const raw = remoteConfig();
  raw.checks.areas[0].checks[1].timeoutMinutes = 20;
  return raw;
}

for (const status of ['RUNNING', 'PROVISIONING']) {
  test(`TC-remote-check-05 a task still ${status} past the 20 minute limit is stopped once and answers timedOut`, async () => {
    previous = useConfig(validConfig(limitedTo20()));
    const { root, a } = twoCommits();
    const clock = fakeClock();
    const seen = [];
    const fake = fakeAws({
      clock,
      script: {
        'ecs describe-tasks': (call, aws) => {
          const stopped = aws.of('ecs stop-task').length > 0;
          seen.push(stopped ? 'STOPPED' : status);
          return stopped ? stoppedTask({ exitCode: null, stopCode: 'UserInitiated', stoppedReason: 'The autopilot stopped the check past its limit.' }) : taskState(status);
        },
      },
    });
    const { code, json } = await runStep(['pytest -q', a], { root, clock });
    const stops = fake.of('ecs stop-task');
    assert.equal(stops.length, 1);
    assert.equal(stops[0].args[stops[0].args.indexOf('--task') + 1], TASK);
    assert.ok(stops[0].at >= 1200 * 1000, `stopped at ${stops[0].at} ms`);
    assert.ok(fake.of('ecs describe-tasks').some((call) => call.index > stops[0].index));
    assert.equal(seen.at(-1), 'STOPPED');
    assert.equal(code, 1);
    assert.deepEqual(json, { ok: false, result: 'timedOut', check: 'pytest -q', commit: a, exitCode: null, log: json.log, capacity: 'FARGATE_SPOT', seconds: json.seconds });
    assert.ok(json.seconds >= 1200, `${json.seconds} s`);
    assert.equal(json.seconds, Math.round(clock.now() / 1000));
    const log = readFileSync(json.log, 'utf8');
    assert.ok(log.trimEnd().endsWith('=> pytest -q timed out after 20 min (limit 20 min)'), log.slice(-300));
    const removals = fake.of('s3 rm');
    assert.equal(removals.length, 1);
    assert.equal(removals[0].args[2], fake.of('s3 cp')[0].args[3]);
    assert.deepEqual(tempLeft(), []);
  });
}

test('TC-kit-check-image-10 a task past its limit with a log stream that has no event says the log is empty and answers timedOut', async () => {
  previous = useConfig(validConfig(limitedTo20()));
  const { root, a } = twoCommits();
  const clock = fakeClock();
  const fake = fakeAws({
    clock,
    script: {
      'ecs describe-tasks': (call, aws) => (aws.of('ecs stop-task').length > 0 ? stoppedTask({ exitCode: null, stopCode: 'UserInitiated', stoppedReason: 'The autopilot stopped the check past its limit.' }) : taskState('RUNNING')),
      'logs get-log-events': [logPage([], 'f/1')],
    },
  });
  const { code, json } = await runStep(['pytest -q', a], { root, clock });
  assert.equal(fake.of('ecs stop-task').length, 1);
  assert.equal(code, 1);
  assert.deepEqual([json.result, json.exitCode], ['timedOut', null]);
  assert.ok(readFileSync(json.log, 'utf8').includes('(the log of the task is empty)'), readFileSync(json.log, 'utf8'));
  assert.equal(fake.of('s3 rm').length, 1);
  assert.deepEqual(tempLeft(), []);
});

test('a run whose limit stop was sent answers timedOut even when the polls after it fail', async () => {
  previous = useConfig(validConfig(limitedTo20()));
  const { root, a } = twoCommits();
  const clock = fakeClock();
  const fake = fakeAws({
    clock,
    script: { 'ecs describe-tasks': (call, aws) => (aws.of('ecs stop-task').length > 0 ? failed(255, UNREACHABLE) : taskState('RUNNING')) },
  });
  const { code, json } = await runStep(['pytest -q', a], { root, clock });
  assert.equal(fake.of('ecs stop-task').length, 1);
  assert.equal(code, 1);
  assert.deepEqual([json.result, json.exitCode, json.reason, json.taskLeft], ['timedOut', null, undefined, undefined]);
  assert.ok(readFileSync(json.log, 'utf8').includes(UNREACHABLE));
  assert.equal(fake.of('s3 rm').length, 1);
  assert.deepEqual(tempLeft(), []);
});
