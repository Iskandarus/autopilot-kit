import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { restoreRunner, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { BRANCH, C1, C2, HOLDER, ISSUE, PR, arrange, historyLines, testQueue } from '../ready/support.mjs';
import { FORM, NODE_TEST, PYTEST, archivedCommit, chainAws, gateConfig, readLog } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const API = { pulls: { [PR]: { branch: BRANCH, head: C1, files: ['api/x.py'] } }, changed: ['api/x.py'] };

let world = null;
let previous = null;

afterEach(() => {
  restoreRunner();
  world?.service.close();
  world = null;
  useConfig(previous);
  previous = null;
});

async function begin({ config = {}, world: options = {}, script } = {}) {
  previous = useConfig(gateConfig(config));
  world = await arrange({ ...API, ...options });
  const queued = testQueue({ stepped: true });
  world.context.queue = queued.queue;
  const fake = chainAws(world.github, world.context, { script });
  return { fake, queued };
}

const logText = () => readLog(join(world.github.commonDir, 'autopilot', 'logs', `ready-${ISSUE}-abc1234.log`));
const places = (queued) => historyLines(queued.dir).filter((line) => line.what?.startsWith('ready '));
const localRuns = () => world.github.commands.filter((line) => line === PYTEST || line === NODE_TEST);

test('TC-remote-gates-02 ready runs the form check, then pytest remotely on the archive of HEAD, with no place', async () => {
  const { fake, queued } = await begin();

  const result = await world.ready();

  assert.deepEqual(result, { ok: true, remote: { ran: [PYTEST], fellBack: [] } });
  const { commands } = world.github;
  assert.ok(commands.indexOf(FORM) < commands.findIndex((line) => line.startsWith('aws ')), 'the form check runs before the first aws call');
  assert.equal(archivedCommit(fake), C1);
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.ok(commands.includes('ruff check .'), 'the cheap check runs locally');
  assert.deepEqual(localRuns(), []);
  assert.deepEqual(places(queued), []);
  assert.match(logText(), /\$ pytest -q\n/);
  assert.match(logText().trimEnd(), /=> pytest -q passed$/);
});

test('TC-remote-gates-02 ready runs the heavy checks locally, one place each, when the worktree tree is not the pull request head', async () => {
  const { fake, queued } = await begin({ world: { head: C2, prHead: C1 } });

  const result = await world.ready();

  assert.equal(result.ok, true);
  assert.equal(typeof result.remote.skipped, 'string');
  assert.deepEqual(Object.keys(result.remote), ['skipped']);
  assert.deepEqual(fake.calls, []);
  assert.deepEqual(localRuns(), [PYTEST]);
  assert.equal(places(queued).filter(({ event }) => event === 'joined').length, 1);
});

test('TC-remote-gates-04 ready refuses on a remote failure with no local run, no place and no second check', async () => {
  const { fake, queued } = await begin({ config: { extra: true }, script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] } });

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /^Failed on the branch head: pytest -q\. /);
  assert.deepEqual(result.timedOut, []);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
  assert.deepEqual(localRuns(), []);
  assert.deepEqual(places(queued), []);
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.deepEqual(world.service.state.cards, []);
});

test('TC-remote-gates-04 ready refuses on a remote timeout past 20 minutes, with the stop sent and the log ended as a local one is', async () => {
  const { fake, queued } = await begin({
    config: { extra: true, limitMinutes: 20 },
    script: { 'ecs describe-tasks': (call, aws) => (aws.of('ecs stop-task').length > 0 ? stoppedTask({ exitCode: null, stopCode: 'UserInitiated', stoppedReason: 'stopped' }) : taskState('RUNNING')) },
  });

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /^Failed on the branch head: pytest -q \(timed out\)\. /);
  assert.deepEqual(result.timedOut, [PYTEST]);
  assert.equal(fake.of('ecs stop-task').length, 1);
  assert.ok(fake.clock.now() >= 1200 * 1000);
  assert.match(logText().trimEnd(), /=> pytest -q timed out after 20 min \(limit 20 min\)$/);
  assert.deepEqual(localRuns(), []);
  assert.deepEqual(places(queued), []);
});

test('TC-remote-gates-04 a SIGINT during the remote run is a failure with no fallback and no second check', async () => {
  let fake;
  let queued;
  ({ fake, queued } = await begin({ config: { extra: true }, script: { 'ecs describe-tasks': () => { setImmediate(() => fake.signals.emit('SIGINT')); return taskState('RUNNING'); } } }));

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /stopped by a signal while pytest -q ran remotely/);
  assert.deepEqual(localRuns(), []);
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.equal(fake.of('ecs stop-task').length, 1);
  assert.deepEqual(places(queued), []);
});

test('TC-remote-gates-06 ready without a remote section calls no aws, answers no remote key and takes a place for each heavy check', async () => {
  const { fake, queued } = await begin({ config: { remote: false, extra: true } });

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(fake.calls, []);
  assert.deepEqual(localRuns(), [PYTEST, NODE_TEST]);
  assert.deepEqual(places(queued).filter(({ event }) => event === 'joined').map(({ what }) => what), [`ready ${ISSUE} ${PR}: ${PYTEST}`, `ready ${ISSUE} ${PR}: ${NODE_TEST}`]);
});
