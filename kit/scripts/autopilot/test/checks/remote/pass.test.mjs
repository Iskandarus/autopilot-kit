import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { KEY_ID, REMOTE, SIGNATURE, definitionArn, described, failed, fakeAws, logPage, presignOf, remoteConfig, restoreRunner, runStep, stoppedTask, taskState, tempLeft, twoCommits, untar } from './support.mjs';

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
});

const use = (remote = REMOTE) => {
  const replaced = useConfig(validConfig(remoteConfig(remote)));
  previous ??= replaced;
};

const pairs = (args) => args.slice(-6).join(' ');

test('TC-kit-check-image-09 every aws call reads and writes UTF-8 whatever the code page of the machine, so a log of any text is read', async () => {
  use();
  const { root } = twoCommits();
  const clock = fakeClock();
  const fake = fakeAws({ clock });
  await runStep(['pytest -q'], { root, clock });
  assert.ok(fake.of('logs get-log-events').length > 0);
  for (const { op, env } of fake.calls) assert.deepEqual([op, env.AWS_CLI_OUTPUT_ENCODING, env.AWS_CLI_FILE_ENCODING, env.AWS_PAGER], [op, 'UTF-8', 'UTF-8', '']);
});

test('TC-remote-check-03 a check of a commit runs on Fargate Spot and answers pass with its log, the upload removed and nothing left', async () => {
  use();
  const { root, a, commonDir } = twoCommits();
  const clock = fakeClock();
  const fake = fakeAws({ clock });
  const { code, stdout, stderr, json } = await runStep(['pytest -q', a], { root, clock });
  assert.equal(code, 0);
  assert.equal(stdout.split('\n').length, 2);
  assert.ok(stdout.endsWith('\n'));
  assert.deepEqual(Object.keys(json), ['ok', 'result', 'check', 'commit', 'exitCode', 'log', 'capacity', 'seconds']);
  assert.deepEqual(json, { ok: true, result: 'pass', check: 'pytest -q', commit: a, exitCode: 0, log: json.log, capacity: 'FARGATE_SPOT', seconds: Math.round(clock.now() / 1000) });
  assert.match(a, /^[0-9a-f]{40}$/);
  assert.ok(json.log.startsWith(join(commonDir, 'autopilot', 'logs', 'remote-')) && json.log.endsWith('.log'), json.log);

  const [upload] = fake.of('s3 cp');
  const object = upload.args[3];
  assert.equal(untar(fake.uploads.get(object)).get('api/app.py'), 'A');

  const [definition] = fake.registered;
  assert.deepEqual(definition.requiresCompatibilities, ['FARGATE']);
  assert.equal(definition.networkMode, 'awsvpc');
  assert.equal(definition.cpu, '4096');
  assert.equal(definition.memory, '8192');
  assert.equal(definition.executionRoleArn, REMOTE.executionRole);
  const [container] = definition.containerDefinitions;
  assert.equal(container.image, REMOTE.image);
  assert.equal(container.logConfiguration.logDriver, 'awslogs');
  assert.equal(container.logConfiguration.options['awslogs-group'], '/autopilot/checks');
  assert.equal(container.logConfiguration.options['awslogs-region'], 'us-east-1');

  const [runTask] = fake.of('ecs run-task');
  const flag = (name) => runTask.args[runTask.args.indexOf(name) + 1];
  assert.equal(flag('--cluster'), 'autopilot-checks');
  assert.equal(flag('--capacity-provider-strategy'), 'capacityProvider=FARGATE_SPOT,weight=1');
  assert.equal(flag('--started-by'), 'autopilot-example-sandbox');
  assert.equal(flag('--task-definition'), definitionArn(1));
  const [network, overrides] = runTask.parameters;
  assert.deepEqual(network.awsvpcConfiguration, { subnets: REMOTE.subnets, securityGroups: [REMOTE.securityGroup], assignPublicIp: 'ENABLED' });
  const [override] = overrides.containerOverrides;
  assert.deepEqual(override.command, ['pytest', '-q']);
  const env = Object.fromEntries(override.environment.map(({ name, value }) => [name, value]));
  assert.equal(env.AUTOPILOT_ARCHIVE_URL, presignOf(object.replace('s3://autopilot-checks-123456789012/', '')));
  assert.equal(env.AUTOPILOT_CHECK_FOLDER, 'api');

  const log = readFileSync(json.log, 'utf8');
  assert.ok(log.startsWith('$ pytest -q\n'), log);
  assert.ok(log.includes('collected 12 items\n12 passed in 3.41s\n'), log);
  assert.ok(log.trimEnd().endsWith('=> pytest -q passed'), log);

  const removals = fake.of('s3 rm');
  assert.equal(removals.length, 1);
  assert.equal(removals[0].args[2], object);
  assert.ok(removals[0].index > fake.of('ecs describe-tasks').at(-1).index);
  assert.equal(fake.of('ecs describe-tasks').length, 3);
  assert.equal(fake.of('ecs stop-task').length, 0);
  assert.deepEqual(tempLeft(), []);
  for (const call of fake.calls) assert.equal(pairs(call.args), '--profile autopilot --region us-east-1 --output json', call.op);
  for (const text of [stdout, log, stderr]) {
    assert.ok(!text.includes(KEY_ID));
    assert.ok(!text.includes(SIGNATURE));
  }
});

test('TC-remote-check-03 a second run reuses the task definition and a changed memory registers a new one', async () => {
  use();
  const { root, a } = twoCommits();
  const fake = fakeAws({ script: { 'ecs describe-tasks': [stoppedTask()] } });
  await runStep(['pytest -q', a], { root });
  await runStep(['pytest -q', a], { root });
  assert.equal(fake.of('ecs register-task-definition').length, 1);
  assert.equal(fake.of('ecs run-task')[1].args.at(fake.of('ecs run-task')[1].args.indexOf('--task-definition') + 1), definitionArn(1));
  use({ ...REMOTE, memory: 16384 });
  await runStep(['pytest -q', a], { root });
  assert.equal(fake.of('ecs register-task-definition').length, 2);
  assert.equal(fake.registered[1].memory, '16384');
  assert.deepEqual(tempLeft(), []);
});

test('two runs of one check and commit at once write two logs named for the check, the commit and the run', async () => {
  use();
  const { root, a } = twoCommits();
  fakeAws({ script: { 'ecs describe-tasks': [stoppedTask()] } });
  const [first, second] = await Promise.all([runStep(['pytest -q', a], { root }), runStep(['pytest -q', a], { root })]);
  const name = new RegExp(`[\\\\/]remote-pytest-q-${a.slice(0, 7)}-[0-9a-f]{8}\\.log$`);
  assert.match(first.json.log, name);
  assert.match(second.json.log, name);
  assert.notEqual(first.json.log, second.json.log);
  for (const { json } of [first, second]) assert.equal(readFileSync(json.log, 'utf8').match(/^\$ pytest -q$/gm).length, 1);
});

const BY_HAND = [
  ['a task role', { task: { taskRoleArn: 'arn:aws:iam::123456789012:role/autopilot-admin' } }],
  ['an entry point', { container: { entryPoint: ['sh', '-c'] } }],
  ['an environment', { container: { environment: [{ name: 'TOKEN', value: 'x' }] } }],
  ['secrets', { container: { secrets: [{ name: 'TOKEN', valueFrom: 'arn:aws:ssm:us-east-1:123456789012:parameter/token' }] } }],
  ['a volume', { task: { volumes: [{ name: 'host' }] } }],
];

for (const [name, byHand] of BY_HAND) {
  test(`a latest revision with ${name} added by hand is not reused and a new one is registered`, async () => {
    use();
    const { root, a } = twoCommits();
    const fake = fakeAws({ script: { 'ecs describe-tasks': [stoppedTask()], 'ecs describe-task-definition': (call, aws) => described(aws, byHand) } });
    await runStep(['pytest -q', a], { root });
    await runStep(['pytest -q', a], { root });
    assert.equal(fake.of('ecs register-task-definition').length, 2);
    assert.deepEqual(fake.registered[1], fake.registered[0]);
    const second = fake.of('ecs run-task')[1].args;
    assert.equal(second[second.indexOf('--task-definition') + 1], definitionArn(2));
  });
}

test('TC-remote-check-03 an exit of 1 answers fail with the exit code in the log', async () => {
  use();
  const { root, a } = twoCommits();
  fakeAws({ script: { 'ecs describe-tasks': [taskState('RUNNING'), stoppedTask({ exitCode: 1 })] } });
  const { code, json } = await runStep(['pytest -q', a], { root });
  assert.equal(code, 1);
  assert.deepEqual([json.ok, json.result, json.exitCode], [false, 'fail', 1]);
  assert.ok(readFileSync(json.log, 'utf8').trimEnd().endsWith('=> pytest -q failed with 1'));
});

const EMPTY_LOG = '(the log of the task is empty)';
const NO_STREAM = failed(254, 'An error occurred (ResourceNotFoundException) when calling the GetLogEvents operation: The specified log stream does not exist.');

for (const [name, page] of [['that is missing', NO_STREAM], ['with no event', logPage([], 'f/1')]]) {
  for (const [exitCode, result, end] of [[0, 'pass', 'passed'], [124, 'fail', 'failed with 124']]) {
    test(`TC-kit-check-image-10 a log stream ${name} is said to be empty and an exit of ${exitCode} stays ${result}`, async () => {
      use();
      const { root, a } = twoCommits();
      fakeAws({ script: { 'ecs describe-tasks': [stoppedTask({ exitCode })], 'logs get-log-events': [page] } });
      const { json } = await runStep(['pytest -q', a], { root });
      assert.deepEqual([json.ok, json.result, json.exitCode], [exitCode === 0, result, exitCode]);
      assert.equal(readFileSync(json.log, 'utf8'), `$ pytest -q\n${EMPTY_LOG}\n=> pytest -q ${end}\n\n`);
    });
  }
}

test('a log that could not be read, or that holds a line, is not said to be empty', async () => {
  use();
  const { root, a } = twoCommits();
  for (const page of [failed(254, 'An error occurred (AccessDeniedException) when calling the GetLogEvents operation'), logPage(['1 passed'], 'f/1')]) {
    fakeAws({ script: { 'ecs describe-tasks': [stoppedTask()], 'logs get-log-events': [page] } });
    const { json } = await runStep(['pytest -q', a], { root });
    assert.equal(readFileSync(json.log, 'utf8').includes(EMPTY_LOG), false);
  }
});

test('TC-remote-check-03 an exit of 137 killed for memory answers fail and the log holds the reason', async () => {
  use();
  const { root, a } = twoCommits();
  const reason = 'OutOfMemoryError: Container killed due to memory usage';
  fakeAws({ script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 137, reason, stoppedReason: 'Essential container in task exited' })] } });
  const { code, json } = await runStep(['pytest -q', a], { root });
  assert.equal(code, 1);
  assert.deepEqual([json.ok, json.result, json.exitCode], [false, 'fail', 137]);
  const log = readFileSync(json.log, 'utf8');
  assert.ok(log.includes(reason), log);
  assert.ok(log.trimEnd().endsWith('=> pytest -q failed with 137'), log);
});
