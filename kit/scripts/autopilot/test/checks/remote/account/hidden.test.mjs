import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { openQueue } from '../../../../resources/queue.mjs';
import { CLOUD, cloudPlace } from '../../../resources/cloud/support.mjs';
import { readState, untilTrue } from '../../../resources/support.mjs';
import { REMOTE, SHORT, TASK, failed, fakeAws, logPage, remoteConfig, removeAccounts, restoreRunner, runStep, stoppedTask, taskState, twoCommits } from '../support.mjs';
import { CUT, HIDDEN, hiddenWith } from './hidden.mjs';
import { namesIn, writeBoth } from './support.mjs';

const dir = process.env.AUTOPILOT_RESOURCES_DIR;

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
  removeAccounts();
});

async function stepWith(script, fields, remote = SHORT) {
  previous = useConfig(validConfig(remoteConfig(remote)));
  writeBoth(fields);
  fakeAws({ script });
  const { stdout, stderr, json } = await runStep(['pytest -q'], { root: twoCommits().root });
  return { json, log: readFileSync(json.log, 'utf8'), printed: stdout + stderr };
}

for (const { name, script, reason } of HIDDEN) {
  test(`TC-cloud-names-outside-git-04 the step hides the names in ${name}`, async () => {
    const { json, log, printed } = await stepWith(script);

    assert.equal(json.reason, reason);
    assert.deepEqual([namesIn(printed), namesIn(log)], [[], []]);
    assert.ok(log.includes(`=> pytest -q refused: ${reason}`), log);
  });
}

const ALIKE = [
  { alike: 'a profile and a cluster that hold the account number', fields: { profile: 'AdministratorAccess-123456789012', cluster: 'checks-123456789012' }, parts: ['AdministratorAccess', 'checks-'] },
  { alike: 'a profile and a cluster that begin with the name of the bucket', fields: { profile: 'autopilot-checks-me', cluster: 'autopilot-checks-prod', bucket: 'autopilot-checks' }, parts: ['-me', '-prod'] },
];

for (const { alike, fields, parts } of ALIKE) {
  for (const { name, script, reason } of hiddenWith(fields)) {
    test(`TC-cloud-names-outside-git-04 the step hides ${alike} whole in ${name}`, async () => {
      const { json, log, printed } = await stepWith(script, fields);

      assert.equal(json.reason, reason);
      assert.deepEqual([namesIn(printed), namesIn(log)], [[], []]);
      for (const part of parts) assert.ok(!json.reason.includes(part), json.reason);
    });
  }
}

for (const { name, script } of CUT) {
  test(`TC-cloud-names-outside-git-04 the step leaves no part of an account number that the cut to 300 characters meets in ${name}`, async () => {
    const { json, log, printed } = await stepWith(script);

    assert.equal(json.result, 'refused');
    assert.ok(json.reason.length <= 300 && json.reason.length >= 294, `${json.reason.length} characters`);
    assert.ok(![printed, log].join('').includes('123456'));
  });
}

const OUTPUT = [
  ['arn:aws:sts::123456789012:assumed-role/autopilot-check-execution/autopilot-runner is here.', 'arn:aws:sts::<account>:assumed-role/<hidden> is here.'],
  ['arn:aws:iam::123456789012:role/autopilot-check-execution-2', 'arn:aws:iam::<account>:role/<hidden>'],
  ['subnet-0a1b2c3d4e5f60718 subnet-0f1e2d3c4b5a69788 sg-0123456789abcdef0', '<subnet> <subnet> <securityGroup>'],
  ['https://autopilot-checks-123456789012.s3.amazonaws.com/checks/x.tar.gz', 'https://<bucket>.s3.amazonaws.com/checks/x.tar.gz'],
  ["task/autopilot-checks/1 AWS_PROFILE=autopilot profile 'autopilot'", "task/<cluster>/1 AWS_PROFILE=<profile> profile '<profile>'"],
  ['aws/123456789012/us-east-1 %22123456789012%22 \\u0022123456789012\\u0022 11234567890123', 'aws/<account>/us-east-1 %22<account>%22 \\u0022<account>\\u0022 1<account>3'],
  ['clusters/autopilot-checks/tasks service/autopilot-checks/web container-instance/autopilot-checks/1', 'clusters/<cluster>/tasks service/<cluster>/web container-instance/<cluster>/1'],
  ['cluster%2Fautopilot-checks task%2Fautopilot-checks%2F1 task\\/autopilot-checks\\/1', 'cluster%2F<cluster> task%2F<cluster>%2F1 task\\/<cluster>\\/1'],
  ['{"clusterName": "autopilot-checks"} {\\"cluster\\": \\"autopilot-checks\\"}', '{"clusterName": "<cluster>"} {\\"cluster\\": \\"<cluster>\\"}'],
  ['arn:aws:iam::111122223333:user/other-user, arn:aws:iam::111122223333:root', 'arn:aws:iam::<account>:user/<hidden>, arn:aws:iam::<account>:root'],
  ['arn:aws:iam::123456789012:policy/other-policy arn:aws:iam::123456789012:mfa/other-user', 'arn:aws:iam::<account>:policy/<hidden> arn:aws:iam::<account>:mfa/<hidden>'],
  ['arn:aws:iam::123456789012:role\\/team\\/other-role arn%3Aaws%3Aiam%3A%3A111122223333%3Auser%2Fother-user%22', 'arn:aws:iam::<account>:role\\/<hidden> arn%3Aaws%3Aiam%3A%3A<account>%3Auser%2F<hidden>%22'],
  ['scripts/autopilot/x.mjs of the autopilot', 'scripts/autopilot/x.mjs of the autopilot'],
  ['arn:aws:iam::111122223333:user/one,arn:aws:iam::111122223333:user/two', 'arn:aws:iam::<account>:user/<hidden>,arn:aws:iam::<account>:user/<hidden>'],
  ['arn:aws:iam::111122223333:user/a,arn:aws:iam::123456789012:role/b,arn:aws:sts::111122223333:assumed-role/c/d,', 'arn:aws:iam::<account>:user/<hidden>,arn:aws:iam::<account>:role/<hidden>,arn:aws:sts::<account>:assumed-role/<hidden>,'],
  ['arn:aws:iam::123456789012:role/autopilot-check-execution,arn:aws:iam::111122223333:user/two', '<executionRole>,arn:aws:iam::<account>:user/<hidden>'],
  ['arn%3Aaws%3Aiam%3A%3A111122223333%3Auser%2Fone%2Carn%3Aaws%3Aiam%3A%3A111122223333%3Auser%2Ftwo', 'arn%3Aaws%3Aiam%3A%3A<account>%3Auser%2F<hidden>%2Carn%3Aaws%3Aiam%3A%3A<account>%3Auser%2F<hidden>'],
  ['arn:aws:iam::111122223333:user/last,first.arn, arn:aws:iam::111122223333:user/last%2Cfirst.', 'arn:aws:iam::<account>:user/<hidden>, arn:aws:iam::<account>:user/<hidden>.'],
];

test('TC-cloud-names-outside-git-04 the output of the container is hidden in the log and the verdict kept', async () => {
  const { json, log } = await stepWith({ 'logs get-log-events': [logPage(OUTPUT.map(([line]) => line), 'f/1')], 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] });

  assert.deepEqual([json.result, json.exitCode], ['fail', 1]);
  assert.deepEqual(log.split('\n').slice(1, 1 + OUTPUT.length), OUTPUT.map(([, line]) => line));
});

const WITHIN = [
  { cluster: 'checks', profile: 'admin-cluster-checks' },
  { cluster: 'checks', profile: 'acme.cluster.checks' },
  { cluster: 'x-profile-runner', profile: 'runner' },
  { cluster: 'checks', profile: 'checks-admin' },
  { cluster: 'checks-admin', profile: 'checks' },
];

for (const { cluster, profile } of WITHIN) {
  test(`TC-cloud-names-outside-git-04 the cluster ${cluster} and the profile ${profile} are each hidden whole`, async () => {
    const line = (ofCluster, ofProfile) => `The config profile (${ofProfile}) could not be found, cluster/${ofCluster} --cluster ${ofCluster} --profile ${ofProfile}`;
    const { log } = await stepWith({ 'logs get-log-events': [logPage([line(cluster, profile)], 'f/1')] }, { cluster, profile });

    assert.equal(log.split('\n')[1], line('<cluster>', '<profile>'));
  });
}

test('TC-cloud-names-outside-git-04 the step hides the account in the name of its place once that was given up', async () => {
  const queue = openQueue();
  const other = queue.enqueue(cloudPlace('another', { vcpu: 4, capacity: 4, runnerPid: process.pid }));
  const running = stepWith({}, { vcpuAtOnce: 4 });
  await untilTrue(() => readState(dir).length === 2, 'joining the queue of the cloud');
  const { key } = readState(dir).find(({ state }) => state === 'waiting');

  queue.leave(key);
  const { json, log, printed } = await running;
  queue.release(other.key, 'done');

  assert.equal(json.reason, `the place ${key.replace(CLOUD, 'cloud:aws/<account>/us-east-1')} is no longer in the queue`);
  assert.deepEqual([namesIn(printed), namesIn(log)], [[], []]);
});

for (const { name, script, text } of [...HIDDEN, ...CUT]) {
  test(`TC-cloud-names-outside-git-05 a complete section leaves the reason of ${name} as AWS gave it`, async () => {
    const { json } = await stepWith(script, {}, REMOTE);

    assert.equal(json.reason, text.slice(0, 300));
  });
}

test('TC-cloud-names-outside-git-05 a complete section names its left task by the whole ARN', async () => {
  const { json } = await stepWith({ 'ecs describe-tasks': [taskState('RUNNING'), failed(255, 'x')], 'ecs stop-task': [failed(254, 'x')] }, {}, REMOTE);

  assert.equal(json.taskLeft, TASK);
});
