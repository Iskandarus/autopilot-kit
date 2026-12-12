import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { sha256 } from '../../../checks/record.mjs';
import { stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { C1, HOLDER, T1 } from '../ready/support.mjs';
import { FORM, NODE_TEST, PYTEST, archivedCommit } from '../remote-gates/support.mjs';
import { checksWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const FAILED = { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

async function begin(options) {
  world = await checksWorld(options);
  return world;
}

const rowOf = (name) => world.record().checks.find((row) => row.name === name);

test('TC-checks-remote-01 checks runs the form check, then pytest remotely on the archive of HEAD with no place, and records its row', async () => {
  const { fake } = await begin();

  const result = await world.checks();

  assert.deepEqual([result.ok, result.commit, result.tree], [true, C1, T1]);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
  const { commands } = world.github;
  assert.ok(commands.includes(FORM), 'the form check ran');
  assert.ok(commands.indexOf(FORM) < commands.findIndex((line) => line.startsWith('aws ')), 'the form check runs before the first aws call');
  assert.equal(archivedCommit(fake), C1);
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.deepEqual(world.localRuns(), []);
  assert.deepEqual(world.joined(), []);
  const { durationMs, ...row } = rowOf(PYTEST);
  assert.deepEqual(row, { name: PYTEST, command: PYTEST, exitCode: 0, remote: true, log: result.log });
  assert.ok(Number.isInteger(durationMs) && durationMs > 0, String(durationMs));
  assert.deepEqual(result.checks, world.record().checks);
  assert.deepEqual(world.record().checks.filter((each) => 'remote' in each).map(({ name }) => name), [PYTEST]);
  assert.equal(world.record().logSha256, sha256(world.recordLog()));
  assert.match(world.recordLog().trimEnd(), /=> pytest -q passed$/);
});

test('TC-checks-remote-02 ready reuses the green remote run of checks with no aws call and no place', async () => {
  const { fake } = await begin();
  const checked = await world.checks();
  assert.equal(rowOf(PYTEST).remote, true);
  const calls = fake.calls.length;
  world.forget();

  const result = await world.ready();

  assert.deepEqual(result, { ok: true, reused: ['check-repo-form', 'ruff check .', PYTEST].map((name) => ({ name, commit: C1, log: checked.log })) });
  assert.equal(fake.calls.length, calls);
  assert.deepEqual(world.localRuns(), []);
  assert.deepEqual(world.joined(), []);
});

test('TC-checks-remote-02 ready does not reuse a remote run that failed with 1', async () => {
  const { fake } = await begin({ script: FAILED });

  const checked = await world.checks();

  assert.equal(checked.ok, false);
  assert.match(checked.reason, /^Failed on the worktree head: pytest -q\. /);
  assert.deepEqual([rowOf(PYTEST).exitCode, rowOf(PYTEST).remote], [1, true]);
  assert.equal(world.events('checks')[0].result, 'fail');

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
  assert.equal(fake.of('ecs run-task').length, 2);
});

test('TC-checks-remote-02 ready does not reuse a remote run of the same tree under a changed checks configuration', async () => {
  const { fake } = await begin();
  await world.checks();
  const changed = structuredClone(config());
  changed.checks.areas[0].checks[1].timeoutMinutes += 1;
  useConfig(changed);

  const result = await world.ready();

  assert.deepEqual(result, { ok: true, remote: { ran: [PYTEST], fellBack: [] } });
  assert.equal(fake.of('ecs run-task').length, 2);
});

test('checks runs and records every check after a remote one that failed', async () => {
  const { fake } = await begin({ config: { extra: true }, script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 }), stoppedTask()] } });

  const result = await world.checks();

  assert.equal(result.ok, false);
  assert.match(result.reason, /^Failed on the worktree head: pytest -q\. /);
  assert.deepEqual(result.remote, { ran: [PYTEST, NODE_TEST], fellBack: [] });
  assert.equal(fake.of('ecs run-task').length, 2);
  assert.deepEqual([rowOf(PYTEST).exitCode, rowOf(NODE_TEST).exitCode], [1, 0]);
});

for (const [first, second] of [[1, 0], [0, 1]]) {
  test(`two areas with a check of one name that exited ${first} and ${second} are a failure with a row each, and ready reuses neither`, async () => {
    const script = { 'ecs describe-tasks': [stoppedTask({ exitCode: first }), stoppedTask({ exitCode: second }), stoppedTask()] };
    const { fake } = await begin({ config: { web: true }, paths: ['api/x.py', 'web/x.py'], script });

    const checked = await world.checks();

    assert.equal(checked.ok, false);
    assert.match(checked.reason, /^Failed on the worktree head: pytest -q\. /);
    assert.deepEqual(world.record().checks.filter(({ name }) => name === PYTEST).map(({ exitCode }) => exitCode), [first, second]);

    const result = await world.ready();

    assert.equal(result.ok, true, result.reason);
    assert.equal(result.reused.some(({ name }) => name === PYTEST), false);
    assert.equal(fake.of('ecs run-task').length, 4);
  });
}

test('two areas with a check of one name, one failed and one past its limit, are named apart in the reason', async () => {
  const past = (call, aws) => {
    if (aws.of('ecs run-task').length === 1) return stoppedTask({ exitCode: 1 });
    return aws.of('ecs stop-task').length > 0 ? stoppedTask({ exitCode: null, stopCode: 'UserInitiated', stoppedReason: 'stopped' }) : taskState('RUNNING');
  };
  await begin({ config: { web: true }, paths: ['api/x.py', 'web/x.py'], script: { 'ecs describe-tasks': past } });

  const result = await world.checks();

  assert.match(result.reason, /^Failed on the worktree head: pytest -q, pytest -q \(timed out\)\. /);
  assert.deepEqual(result.timedOut, [PYTEST]);
  assert.deepEqual(world.record().checks.filter(({ name }) => name === PYTEST).map(({ exitCode, timedOut }) => [exitCode, timedOut]), [[1, undefined], [null, true]]);
});
