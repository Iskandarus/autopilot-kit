import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { TASK, answered, failed, json, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { HOLDER, ISSUE, PR } from '../ready/support.mjs';
import { NODE_TEST, PYTEST, noVerdictLines, readyWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const VCPU_LIMIT = "You've reached the limit on the number of vCPUs you can run concurrently";
const UNREACHABLE = 'Could not connect to the endpoint URL: "https://ecs.us-east-1.amazonaws.com/"';
const PULL_FAILED = 'CannotPullContainerError: pull image manifest has been retried 5 time(s): not found';
const NO_PROFILE = 'The config profile (autopilot) could not be found';
const UNDECIDED = { taskMayHaveStarted: true, startedBy: 'autopilot-example-sandbox' };
const LOST_TWICE = 'A task may have started under --started-by autopilot-example-sandbox: aws ecs run-task answered with no JSON.';

const profileMissing = (text) => ({ '*': (call, fake) => (fake.calls.length === 1 ? failed(253, text) : null) });
const quota = (text) => ({ 'ecs run-task': [json({ tasks: [], failures: [{ reason: text }] })] });
const neverStarted = (text) => ({ 'ecs describe-tasks': [stoppedTask({ exitCode: null, stopCode: 'TaskFailedToStart', stoppedReason: text })] });
const lostPolls = (text) => ({ 'ecs describe-tasks': [taskState('RUNNING'), failed(255, text)], 'ecs stop-task': [failed(254, text)] });
const lostTwice = (answer = answered('')) => ({ 'ecs run-task': [answer, answer] });
const lostThenError = (text) => ({ 'ecs run-task': [answered(''), failed(254, text)] });

const EXAMPLES = [
  { name: 'the profile missing', script: profileMissing(NO_PROFILE), fell: { reason: NO_PROFILE } },
  { name: 'a quota failure of run-task', script: quota(VCPU_LIMIT), fell: { reason: VCPU_LIMIT } },
  { name: 'TaskFailedToStart', script: neverStarted(PULL_FAILED), fell: { reason: PULL_FAILED } },
  { name: 'three lost polls with a stop-task that failed', script: lostPolls(UNREACHABLE), fell: { reason: UNREACHABLE, taskLeft: TASK } },
  { name: 'a run-task answer lost twice', script: lostTwice(), fell: { reason: LOST_TWICE, ...UNDECIDED } },
  { name: 'a run-task answer lost once and then a service error', script: lostThenError('ServerException'), fell: { reason: 'ServerException', ...UNDECIDED } },
  { name: 'the profile missing, reason x', script: profileMissing('x'), fell: { reason: 'x' } },
  { name: 'a quota failure, reason x', script: quota('x'), fell: { reason: 'x' } },
  { name: 'TaskFailedToStart, reason x', script: neverStarted('x'), fell: { reason: 'x' } },
  { name: 'three lost polls, reason x', script: lostPolls('x'), fell: { reason: 'x', taskLeft: TASK } },
  { name: 'a run-task answer lost twice, reason x', script: lostTwice(failed(255, 'x')), fell: { reason: 'A task may have started under --started-by autopilot-example-sandbox: x', ...UNDECIDED } },
  { name: 'a run-task answer lost once and then a service error, reason x', script: lostThenError('x'), fell: { reason: 'x', ...UNDECIDED } },
];

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

for (const { name, script, fell } of EXAMPLES) {
  test(`TC-remote-gates-03 ready falls back to a local run on ${name}: one place each, one more attempt of aws never`, async () => {
    world = await readyWorld({ config: { extra: true }, script });
    const { fake } = world;

    const result = await world.ready();

    assert.deepEqual(result, { ok: true, remote: { ran: [], fellBack: [{ check: PYTEST, ...fell }] } });
    assert.ok(fake.of('ecs run-task').length <= 2, 'one run-task and its retry at most');
    assert.ok(fake.of('s3 cp').length <= 1, 'node --test is not tried remotely');
    assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
    const lines = world.places();
    assert.deepEqual(lines.filter(({ event }) => event === 'joined').map(({ what }) => what), [`ready ${ISSUE} ${PR}: ${PYTEST}`, `ready ${ISSUE} ${PR}: ${NODE_TEST}`]);
    assert.deepEqual(lines.filter(({ event }) => event === 'ended').map(({ outcome }) => outcome), ['done', 'done']);
    const log = world.logText();
    assert.equal(noVerdictLines(log).length, 1);
    assert.match(log, /=> pytest -q passed/);
  });
}
