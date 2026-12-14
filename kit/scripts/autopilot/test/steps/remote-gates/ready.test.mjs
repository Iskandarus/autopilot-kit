import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { during } from '../gate-baseline/support.mjs';
import { C1, C2, HOLDER, ISSUE, PR } from '../ready/support.mjs';
import { FORM, NODE_TEST, PYTEST, archivedCommit, readyWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

async function begin(options) {
  world = await readyWorld(options);
  return world;
}

test('TC-remote-gates-02 ready runs the form check, then pytest remotely on the archive of HEAD, with no place', async () => {
  const { fake } = await begin();

  const result = await world.ready();

  assert.deepEqual(result, { ok: true, remote: { ran: [PYTEST], fellBack: [] } });
  const { commands } = world.github;
  assert.ok(commands.includes(FORM), 'the form check ran');
  assert.ok(commands.indexOf(FORM) < commands.findIndex((line) => line.startsWith('aws ')), 'the form check runs before the first aws call');
  assert.equal(archivedCommit(fake), C1);
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.ok(commands.includes('ruff check .'), 'the cheap check runs locally');
  assert.deepEqual(world.localRuns(), []);
  assert.deepEqual(world.places(), []);
  assert.match(world.logText(), /\$ pytest -q\n/);
  assert.match(world.logText().trimEnd(), /=> pytest -q passed$/);
});

test('TC-remote-gates-02 ready runs the heavy checks locally, one place each, when the worktree tree is not the pull request head', async () => {
  const { fake } = await begin();
  during('ruff check .', () => { world.github.head = C2; });

  const result = await world.ready();

  assert.equal(result.ok, true);
  assert.equal(typeof result.remote.skipped, 'string');
  assert.deepEqual(Object.keys(result.remote), ['skipped']);
  assert.deepEqual(fake.calls, []);
  assert.deepEqual(world.localRuns(), [PYTEST]);
  assert.equal(world.places().filter(({ event }) => event === 'joined').length, 1);
});

test('TC-remote-gates-04 ready refuses on a remote failure with no local run, no place and no second check', async () => {
  const { fake } = await begin({ config: { extra: true }, script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] } });

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /^Failed on the branch head: pytest -q\. /);
  assert.deepEqual(result.timedOut, []);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
  assert.deepEqual(world.localRuns(), []);
  assert.deepEqual(world.places(), []);
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.deepEqual(world.service.state.cards, []);
});

test('TC-remote-gates-04 ready refuses on a remote timeout past 20 minutes, with the stop sent and the log ended as a local one is', async () => {
  const { fake } = await begin({
    config: { extra: true, limitMinutes: 20 },
    script: { 'ecs describe-tasks': (call, aws) => (aws.of('ecs stop-task').length > 0 ? stoppedTask({ exitCode: null, stopCode: 'UserInitiated', stoppedReason: 'stopped' }) : taskState('RUNNING')) },
  });

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /^Failed on the branch head: pytest -q \(timed out\)\. /);
  assert.deepEqual(result.timedOut, [PYTEST]);
  assert.equal(fake.of('ecs stop-task').length, 1);
  assert.ok(fake.clock.now() >= 1200 * 1000);
  assert.match(world.logText().trimEnd(), /=> pytest -q timed out after 20 min \(limit 20 min\)$/);
  assert.deepEqual(world.localRuns(), []);
  assert.deepEqual(world.places(), []);
});

test('TC-remote-gates-04 a SIGINT during the remote run is a failure with no fallback and no second check', async () => {
  const { fake } = await begin({ config: { extra: true }, script: { 'ecs describe-tasks': () => { setImmediate(() => fake.signals.emit('SIGINT')); return taskState('RUNNING'); } } });

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /stopped by a signal while pytest -q ran remotely/);
  assert.deepEqual(world.localRuns(), []);
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.equal(fake.of('ecs stop-task').length, 1);
  assert.deepEqual(world.places(), []);
});

test('TC-remote-gates-06 ready without a remote section calls no aws, answers no remote key and takes a place for each heavy check', async () => {
  const { fake } = await begin({ config: { remote: false, extra: true } });

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(fake.calls, []);
  assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
  assert.deepEqual(world.places().filter(({ event }) => event === 'joined').map(({ what }) => what), [`ready ${ISSUE} ${PR}: ${PYTEST}`, `ready ${ISSUE} ${PR}: ${NODE_TEST}`]);
});

const folderOf = (call) => call.parameters.flatMap(({ containerOverrides = [] }) => containerOverrides).flatMap(({ environment }) => environment).find(({ name }) => name === 'AUTOPILOT_CHECK_FOLDER').value;

for (const [name, exitCode, expected] of [
  ['one task in each folder', 0, { ok: true }],
  ['a failure when only the second folder fails', 1, { ok: false, timedOut: [] }],
]) {
  test(`TC-remote-gates-07 two areas with a check of one name give ${name}`, async () => {
    const { fake } = await begin({ config: { web: true }, paths: ['api/x.py', 'web/x.py'], script: { 'ecs describe-tasks': [stoppedTask(), stoppedTask({ exitCode })] } });

    const { reason, ...result } = await world.ready();

    assert.deepEqual(result, { ...expected, remote: { ran: [PYTEST, PYTEST], fellBack: [] } });
    assert.deepEqual(fake.of('ecs run-task').map(folderOf), ['api', 'web']);
    if (exitCode === 1) assert.match(reason, /^Failed on the branch head: pytest -q\. /);
    assert.deepEqual(world.localRuns(), []);
  });
}
