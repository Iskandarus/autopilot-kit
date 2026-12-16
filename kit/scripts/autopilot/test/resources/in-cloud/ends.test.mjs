import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { fakeAws, json, logPage, restoreRunner, started, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { readHistory, readState } from '../support.mjs';
import { finishedRuns, runCloud, tempLeft, world } from './support.mjs';

afterEach(() => restoreRunner());

const VCPU_LIMIT = "You've reached the limit on the number of vCPUs you can run concurrently";
const NO_FLUTTER = 'autopilot-entrypoint: the command "flutter" could not be started (ENOENT)';

const stoppedOnceAsked = (call, fake) => (fake.of('ecs stop-task').length > 0 ? stoppedTask({ exitCode: 137 }) : taskState('RUNNING'));

const ENDS = [
  { name: 'exit 1', words: ['pytest', '-q'], script: { 'ecs describe-tasks': [taskState('RUNNING'), stoppedTask({ exitCode: 1 })] }, code: 1, line: 'resources run: failed with 1 in the cloud', result: 'failed', stops: 0 },
  {
    name: 'exit 127 with the entrypoint line',
    words: ['flutter', 'test'],
    script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 127 })], 'logs get-log-events': [logPage(['Unpacked the archive', NO_FLUTTER], 'f/2'), logPage([], 'f/2')] },
    code: 125,
    line: 'resources run: no verdict of the cloud: the image could not start "flutter"',
    result: 'noVerdict',
    stops: 1,
  },
  { name: 'the vCPU quota of run-task', words: ['pytest', '-q'], script: { 'ecs run-task': [json({ tasks: [], failures: [{ reason: VCPU_LIMIT }] })] }, code: 125, line: `resources run: no verdict of the cloud: ${VCPU_LIMIT}`, result: 'noVerdict', stops: 0 },
  { name: 'a task that outlives 30 min', words: ['pytest', '-q'], script: { 'ecs describe-tasks': stoppedOnceAsked }, code: 124, line: 'resources run: timed out in the cloud at its limit of 30 min', result: 'timedOut', stops: 1 },
  { name: 'SIGINT', words: ['pytest', '-q'], script: { 'ecs run-task': [started()], 'ecs describe-tasks': [taskState('RUNNING')] }, abortOn: 'ecs describe-tasks', code: 130, line: 'resources run: stopped by SIGINT in the cloud', result: 'stopped', stops: 1 },
];

for (const { name, words, script, abortOn, code, line, result, stops } of ENDS) {
  test(`TC-run-in-the-cloud-02 ${name} ends with ${code} and a last line that says how, with nothing started here and no place left`, async () => {
    const { api } = world();
    const clock = fakeClock();
    const stopping = new AbortController();
    const onCall = ({ op }) => {
      if (op === abortOn) stopping.abort('SIGINT');
    };
    const fake = fakeAws({ clock, script, onCall });
    const dir = process.env.AUTOPILOT_RESOURCES_DIR;
    const placesBefore = readHistory(dir).length;

    const ended = await runCloud(['--cwd', api, '--', ...words], { clock, signal: stopping.signal });

    assert.equal(ended.code, code, ended.stderr.join('\n'));
    assert.ok(ended.last.startsWith(`${line} (`), ended.last);
    assert.match(ended.last, /, log .+\.log\)$/);
    assert.equal(fake.of('ecs stop-task').length, stops);
    assert.deepEqual(ended.startedHere, []);
    assert.deepEqual(readState(dir), []);
    const places = readHistory(dir).slice(placesBefore);
    assert.ok(places.every((place) => place.resource.startsWith('cloud:')), JSON.stringify(places));
    assert.equal(places.filter((place) => place.event === 'ended').length, 1);
    assert.equal(finishedRuns().at(-1).result, result);
    assert.deepEqual(tempLeft(), []);
  });
}

test('TC-run-in-the-cloud-02 an exit of 127 with no entrypoint line is the command\'s own failure', async () => {
  const { api } = world();
  const clock = fakeClock();
  fakeAws({ clock, script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 127 })], 'logs get-log-events': [logPage(['sh: 1: helper: not found'], 'f/2'), logPage([], 'f/2')] } });

  const { code, last } = await runCloud(['--cwd', api, '--', 'make', 'test'], { clock });

  assert.equal(code, 127);
  assert.ok(last.startsWith('resources run: failed with 127 in the cloud ('), last);
});

test('TC-run-in-the-cloud-02 --minutes above 30 sets the limit of the container', async () => {
  const { api } = world();
  const clock = fakeClock();
  const fake = fakeAws({ clock });

  await runCloud(['--minutes', '45', '--cwd', api, '--', 'pytest', '-q'], { clock });

  const [override] = fake.of('ecs run-task')[0].parameters[1].containerOverrides;
  assert.equal(override.environment.find(({ name }) => name === 'AUTOPILOT_LIMIT_SECONDS').value, '2700');
});
