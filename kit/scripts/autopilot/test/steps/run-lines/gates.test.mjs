import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config } from '../../../config/active.mjs';
import { json, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { historyLines, runLines } from '../../resources/history/lines.mjs';
import { C1, HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { slowChecks } from '../run-on/short-support.mjs';
import { GATES, modeWorld } from '../run-on/support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const RUFF = 'ruff check .';
const CLOUD = 'cloud:aws/123456789012/us-east-1';
const STOPPED = stoppedTask({ startedAt: '2026-12-14T10:00:00.000Z', executionStoppedAt: '2026-12-14T10:03:14.600Z' });
const SCRIPT = { 'ecs describe-tasks': [taskState('RUNNING'), taskState('RUNNING'), STOPPED] };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const linesOf = (kind) => runLines(world.queued.dir).filter((line) => line.kind === kind);
const finishedOf = (kind) => linesOf(kind).find(({ event }) => event === 'finished');

for (const { gate, call } of GATES) {
  test(`TC-one-queue-one-history-01 ${gate} in hybrid writes one started and one finished line for each of its four checks`, async () => {
    world = await modeWorld({ runOn: 'hybrid', local: [PYTEST] }, { script: SCRIPT });
    slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 1 }] });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    const form = config().checks.form.name ?? config().checks.form.run.join(' ');
    const kinds = [form, RUFF, PYTEST, NODE_TEST];
    for (const kind of kinds) assert.deepEqual(linesOf(kind).map(({ event }) => event), ['started', 'finished'], kind);
    assert.equal(runLines(world.queued.dir).length, 8);
    const commits = new Set(runLines(world.queued.dir).map(({ commit }) => commit));
    assert.equal(commits.size, 1);
    assert.match([...commits][0], /^[0-9a-f]{40}$/);
    assert.deepEqual([...commits], [{ 'checks N': result.commit, ready: C1, baseline: result.sha }[gate]]);
    for (const kind of [form, RUFF]) assert.deepEqual(linesOf(kind).map(({ resource, place }) => [resource, place]), [[undefined, undefined], [undefined, undefined]]);
    const pytest = finishedOf(PYTEST);
    const joined = world.lines().find(({ event, what }) => event === 'joined' && what.endsWith(`: ${PYTEST}`));
    assert.deepEqual([pytest.resource, pytest.result, pytest.exitCode, pytest.ms, pytest.place], ['cpu', 'passed', 0, 60000, joined.key]);
    const node = finishedOf(NODE_TEST);
    assert.deepEqual([node.resource, node.machine, node.capacity, node.containerMs, node.result, node.exitCode], [CLOUD, 'aws/123456789012/us-east-1', 'FARGATE_SPOT', 194600, 'passed', 0]);
    assert.equal(node.place, historyLines(world.queued.dir).find(({ event, resource }) => event === 'joined' && resource === CLOUD).key);
  });
}

test('TC-one-queue-one-history-01 baseline with no remote section writes both lines of every check and takes no place', async () => {
  world = await modeWorld({ remote: false });

  const result = await GATES[1].call(world);

  assert.equal(result.ok, true, result.reason);
  const lines = runLines(world.queued.dir);
  const kinds = [...new Set(lines.map(({ kind }) => kind))];
  assert.equal(kinds.length, 4);
  for (const kind of kinds) assert.deepEqual(linesOf(kind).map(({ event, resource, place }) => [event, resource, place]), [['started', undefined, undefined], ['finished', undefined, undefined]]);
  assert.deepEqual(world.lines(), []);
});

test('TC-one-queue-one-history-02 a cloud run that AWS refuses is noVerdict with no code and no container time', async () => {
  world = await modeWorld({ runOn: 'cloud' }, { script: { 'ecs run-task': [json({ tasks: [], failures: [{ reason: 'x' }] })] } });

  const result = await world.checks();

  assert.equal(result.ok, false);
  const pytest = finishedOf(PYTEST);
  assert.deepEqual([pytest.result, pytest.exitCode, 'containerMs' in pytest, 'capacity' in pytest, pytest.resource], ['noVerdict', null, false, false, CLOUD]);
});
