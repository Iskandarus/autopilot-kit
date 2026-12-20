import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { isNoRoom } from '../../../../checks/remote/providers/aws/task.mjs';
import { AWS, CLOUD } from '../../../resources/cloud/support.mjs';
import { readState } from '../../../resources/support.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { ENTRY, REMOTE, SHORT, fakeAws, remoteConfig, removeAccounts, restoreRunner, runStep, started, tempLeft, twoCommits, writeAccounts } from '../support.mjs';

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
  removeAccounts();
});

const ORDER = [
  'ecs describe-task-definition', 'ecs register-task-definition', 's3 cp', 's3 presign', 'ecs run-task',
  ...Array(3).fill('ecs describe-tasks'), ...Array(3).fill('logs get-log-events'), 's3 rm',
];

const EXAMPLES = [
  { name: 'no provider', remote: REMOTE },
  { name: 'the provider "aws"', remote: { provider: 'aws', ...REMOTE } },
  { name: 'the short form and an entry without provider', remote: SHORT, entry: ENTRY },
  { name: 'the short form with "aws" and an entry without provider', remote: { provider: 'aws', ...SHORT }, entry: ENTRY },
  { name: 'the short form without provider and an entry with "aws"', remote: SHORT, entry: { provider: 'aws', ...ENTRY } },
  { name: 'the short form with "aws" in both', remote: { provider: 'aws', ...SHORT }, entry: { provider: 'aws', ...ENTRY } },
];

for (const { name, remote, entry } of EXAMPLES) {
  test(`TC-check-providers-01 a section with ${name} runs the check on Fargate Spot with the calls it always made`, async () => {
    previous = useConfig(validConfig(remoteConfig(remote)));
    if (entry) writeAccounts({ main: entry });
    const { root, a } = twoCommits();
    const clock = fakeClock();
    let held = [];
    const fake = fakeAws({ clock, script: { 'ecs run-task': () => {
      held = readState(process.env.AUTOPILOT_RESOURCES_DIR);
      return started();
    } } });

    const { code, json } = await runStep(['pytest -q', a], { root, clock });

    assert.deepEqual(fake.calls.map(({ op }) => op), ORDER);
    assert.deepEqual([code, json.result, json.exitCode, json.capacity, json.commit], [0, 'pass', 0, 'FARGATE_SPOT', a]);
    assert.deepEqual(held.map(({ resource, machine, vcpu }) => [resource, machine, vcpu]), [[CLOUD, AWS, 4]]);
    assert.equal(CLOUD, 'cloud:aws/123456789012/us-east-1');
    assert.deepEqual(readState(process.env.AUTOPILOT_RESOURCES_DIR), []);
    assert.deepEqual(tempLeft(), []);
  });
}

test('TC-check-providers-01 a section read without provider holds its ten fields and no provider', () => {
  const { remote } = validConfig(remoteConfig());

  assert.deepEqual(remote, REMOTE);
  assert.equal(Object.keys(remote).length, 10);
  assert.deepEqual(validConfig(remoteConfig({ provider: 'aws', ...REMOTE })).remote, { provider: 'aws', ...REMOTE });
});

for (const [reason, noRoom] of [
  ["You've reached the limit on the number of vCPUs you can run concurrently", true],
  ["An error occurred (LimitExceededException) when calling the RunTask operation: You've reached the limit on the number of Fargate tasks you can run concurrently", true],
  ['Capacity is unavailable at this time. Please try again later or in a different availability zone', true],
  ['The config profile (autopilot) could not be found', false],
  ['CannotPullContainerError: the image could not be pulled', false],
]) {
  test(`AWS ${noRoom ? 'calls' : 'does not call'} "${reason.slice(0, 60)}" a want of room`, () => {
    assert.equal(isNoRoom(reason), noRoom);
  });
}
