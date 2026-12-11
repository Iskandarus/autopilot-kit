import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { TASK, failed, fakeAws, json, remoteConfig, restoreRunner, runStep, started, stoppedTask, taskState, tempLeft, twoCommits } from './support.mjs';

const UPLOAD_DENIED = 'upload failed: ./commit.tar.gz to s3://autopilot-checks-123456789012/checks/x.tar.gz An error occurred (AccessDenied) when calling the PutObject operation: Access Denied';
const PASS_ROLE = 'An error occurred (AccessDeniedException) when calling the RegisterTaskDefinition operation: User: arn:aws:iam::123456789012:user/autopilot-runner is not authorized to perform: iam:PassRole on resource: arn:aws:iam::123456789012:role/autopilot-check-execution';
const VCPU_LIMIT = "You've reached the limit on the number of vCPUs you can run concurrently";
const UNREACHABLE = 'Could not connect to the endpoint URL: "https://ecs.us-east-1.amazonaws.com/"';
const PULL_FAILED = 'CannotPullContainerError: pull image manifest has been retried 5 time(s): failed to resolve ref 123456789012.dkr.ecr.us-east-1.amazonaws.com/autopilot/example-sandbox:1: not found';

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
});

const argOf = (call, flag) => call.args[call.args.indexOf(flag) + 1];

const EXAMPLES = [
  { name: '(1) no remote section', raw: sandboxConfig(), reason: 'autopilot.config.json names no remote section.', noAws: true },
  { name: '(2) a check that is not configured', check: 'flutter test', reason: 'No check is named "flutter test"; the checks are: check-repo-form, ruff check ., pytest -q.', noAws: true },
  { name: '(3) a commit that does not exist', commit: '0000000000000000000000000000000000000000', reason: 'There is no commit 0000000000000000000000000000000000000000 in this repository.', noAws: true },
  { name: '(4) no aws command', script: { '*': () => ({ ok: false, status: null, timedOut: false, stdout: '', stderr: 'spawn aws ENOENT\n' }) }, reason: 'spawn aws ENOENT', named: 'aws' },
  { name: '(5) no autopilot profile', script: { '*': (call, fake) => (fake.calls.length === 1 ? failed(253, '\nThe config profile (autopilot) could not be found') : null) }, reason: 'The config profile (autopilot) could not be found' },
  { name: '(6) an upload refused', script: { 's3 cp': [failed(1, UPLOAD_DENIED)] }, reason: UPLOAD_DENIED, noRun: true },
  { name: '(7) a task definition refused', script: { 'ecs register-task-definition': [failed(254, PASS_ROLE)] }, reason: PASS_ROLE, noRun: true },
  { name: '(8) a vCPU quota', script: { 'ecs run-task': [json({ tasks: [], failures: [{ reason: VCPU_LIMIT }] })] }, reason: VCPU_LIMIT, runs: 1 },
  { name: '(9) describe-tasks unreachable three times', script: { 'ecs describe-tasks': [taskState('RUNNING'), failed(255, UNREACHABLE)] }, reason: UNREACHABLE, runs: 1 },
  { name: '(10) a task that failed to start', script: { 'ecs describe-tasks': [stoppedTask({ exitCode: null, stopCode: 'TaskFailedToStart', stoppedReason: PULL_FAILED })] }, reason: PULL_FAILED, runs: 1 },
];

for (const example of EXAMPLES) {
  test(`TC-remote-check-06 ${example.name} answers refused, stops every task it started and removes every upload`, async () => {
    previous = useConfig(validConfig(example.raw ?? remoteConfig()));
    const { root, a } = twoCommits();
    const fake = fakeAws({ script: example.script });
    const { code, stdout, json: answer } = await runStep([example.check ?? 'pytest -q', example.commit ?? a], { root });
    assert.equal(code, 1);
    assert.equal(stdout.split('\n').length, 2);
    assert.deepEqual([answer.ok, answer.result], [false, 'refused']);
    assert.equal(answer.reason, example.reason);
    assert.ok(answer.reason.length <= 300);
    if (example.named) assert.match(answer.reason, new RegExp(`\\b${example.named}\\b`));
    if (example.noAws) assert.deepEqual(fake.calls, []);
    if (example.noRun) assert.equal(fake.of('ecs run-task').length, 0);
    if (example.runs) assert.equal(fake.of('ecs run-task').length, example.runs);
    assert.deepEqual(fake.of('ecs stop-task').map((call) => argOf(call, '--task')), fake.startedTasks());
    const removed = fake.of('s3 rm').map((call) => call.args[2]);
    const uploaded = fake.of('s3 cp').filter((call) => call.answer.ok).map((call) => call.args[3]);
    assert.ok(uploaded.every((key) => removed.includes(key)), `${uploaded} not all in ${removed}`);
    assert.deepEqual(removed, fake.of('s3 cp').map((call) => call.args[3]));
    assert.deepEqual(tempLeft(), []);
  });
}

test('TC-remote-check-06 (9) the stop after three failed polls names the task ARN', async () => {
  previous = useConfig(validConfig(remoteConfig()));
  const { root, a } = twoCommits();
  const fake = fakeAws({ script: { 'ecs run-task': [started()], 'ecs describe-tasks': [failed(255, UNREACHABLE)] } });
  const { json: answer } = await runStep(['pytest -q', a], { root });
  assert.equal(fake.of('ecs describe-tasks').length, 3);
  assert.deepEqual(fake.of('ecs stop-task').map((call) => argOf(call, '--task')), [TASK]);
  assert.equal(answer.reason, UNREACHABLE);
});
