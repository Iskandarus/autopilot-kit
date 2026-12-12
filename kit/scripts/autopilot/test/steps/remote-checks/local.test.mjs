import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { json } from '../../checks/remote/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST, noVerdictLines } from '../remote-gates/support.mjs';
import { checksWorld, placeOfChecks } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const QUOTA = { 'ecs run-task': [json({ tasks: [], failures: [{ reason: 'x' }] })] };
const FELL_BACK = { ran: [], fellBack: [{ check: PYTEST, reason: 'x' }] };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

async function begin(options) {
  world = await checksWorld(options);
  return world;
}

const heavyRows = () => world.record().checks.filter(({ name }) => name === PYTEST || name === NODE_TEST).map(({ name, exitCode }) => [name, exitCode]);

test('TC-checks-remote-03 a check with no remote verdict runs locally in one place of its own and is named in fellBack', async () => {
  await begin({ script: QUOTA });

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote, FELL_BACK);
  assert.deepEqual(world.localRuns(), [PYTEST]);
  assert.deepEqual(world.joined(), [placeOfChecks(PYTEST)]);
  assert.deepEqual(world.outcomes(), ['done']);
  assert.deepEqual(heavyRows(), [[PYTEST, 0]]);
  assert.equal(world.record().checks.some((row) => 'remote' in row), false);
  assert.equal(noVerdictLines(world.recordLog()).length, 1);
});

test('TC-checks-remote-03 a fallback under a parent process that holds a cpu place makes no join and no refusal', async () => {
  await begin({ config: { extra: true }, script: QUOTA });
  world.holdAsParent();
  const before = world.lines().length;

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote, FELL_BACK);
  assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
  assert.deepEqual(world.lines().slice(before), []);
});

test('TC-checks-remote-03 a fallback that fails locally releases its place as failed and answers ok false naming it', async () => {
  await begin({ script: QUOTA });
  world.github.failing.add(PYTEST);

  const result = await world.checks();

  assert.equal(result.ok, false);
  assert.match(result.reason, /^Failed on the worktree head: pytest -q\. /);
  assert.deepEqual(result.remote, FELL_BACK);
  assert.deepEqual(world.outcomes(), ['failed']);
  assert.deepEqual(heavyRows(), [[PYTEST, 1]]);
});

test('TC-checks-remote-04 without a remote section each heavy check takes and releases one place, with no aws call and no remote key', async () => {
  const { fake } = await begin({ config: { remote: false, extra: true } });

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(fake.calls, []);
  assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
  assert.deepEqual(world.joined(), [PYTEST, NODE_TEST].map(placeOfChecks));
  assert.deepEqual(world.lines().map(({ event }) => event), ['joined', 'admitted', 'ended', 'joined', 'admitted', 'ended']);
  assert.deepEqual(world.outcomes(), ['done', 'done']);
  assert.doesNotMatch(JSON.stringify([result, world.record()]), /"remote":/);
});

test('TC-checks-remote-04 under a parent place it joins nothing, runs every check past a failure and answers as before', async () => {
  await begin({ config: { remote: false, extra: true } });
  world.github.failing.add(PYTEST);
  world.holdAsParent();
  const before = world.lines().length;

  const result = await world.checks();

  assert.deepEqual(Object.keys(result), ['ok', 'reason', 'timedOut', 'commit', 'tree', 'checks']);
  assert.match(result.reason, /^Failed on the worktree head: pytest -q\. .* Fix on the branch, commit and run checks again\.$/);
  assert.deepEqual(result.checks.map(({ name }) => name), ['check-repo-form', 'ruff check .', PYTEST, NODE_TEST]);
  assert.deepEqual(result.checks.map((row) => Object.keys(row)), result.checks.map(() => ['name', 'command', 'exitCode', 'durationMs', 'log']));
  assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
  assert.deepEqual(heavyRows(), [[PYTEST, 1], [NODE_TEST, 0]]);
  assert.deepEqual(world.lines().slice(before), []);
});

test('a queue that gives checks no place is a refusal that names checks and writes no record', async () => {
  await begin({ config: { remote: false } });
  world.context.queue = { list: () => [], join: async () => { throw new Error('the lock is held'); } };

  const result = await world.checks();

  assert.deepEqual(result, { ok: false, reason: 'The processor queue gave checks no place for pytest -q: the lock is held. Call checks again.' });
  assert.deepEqual(world.localRuns(), []);
  assert.equal(existsSync(world.recordFile()), false);
});
