import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { loadConfig } from '../../../config/load.mjs';
import { catalogue } from '../../../heavy/catalogue/entries.mjs';
import { openHistory } from '../../../heavy/history/store.mjs';
import { openLessons } from '../../../heavy/lessons/store.mjs';
import { wrapRunner } from '../../../shell.mjs';
import { environmentOf } from '../in-cloud/support.mjs';
import { fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { recordRun } from '../../heavy/history/support.mjs';
import { MINUTE, children, fresh, limitWorld, runHere } from './support.mjs';

afterEach(() => restoreRunner());

const NODE_TEST = 'node --test';

/** The world with `node --test` in checks.always, its timeout `timeoutMinutes` when given, and the history and lessons of a run of it on `clock`. */
function namedWorld(timeoutMinutes) {
  const made = limitWorld({ change: (raw) => { raw.checks.always = [{ name: NODE_TEST, run: ['node', '--test'], ...(timeoutMinutes ? { timeoutMinutes } : {}) }]; } });
  const { clock, dir } = fresh();
  const history = openHistory({ dir, now: clock.now });
  const lessons = openLessons(join(dir, 'lessons.json'));
  const config = loadConfig(made.root);
  const deps = { config, mainRoot: made.root, history, lessons };
  return { ...made, clock, dir, history, lessons, config, deps, effective: () => catalogue(config, { history, lessons }).find(({ name }) => name === NODE_TEST).effectiveMinutes };
}

const ARGV = (root) => ['--run', NODE_TEST, '--cwd', root, '--main'];

test('TC-five-minutes-here-05 a named run whose effective limit is 35 min is ended at 5 min with no lesson, keeps its limit and gets its timeoutMinutes in the cloud', async () => {
  const world = namedWorld();
  recordRun(world.history, { name: NODE_TEST, command: 'node', args: ['--test'] }, { outcome: 'passed', ms: 28 * MINUTE, at: new Date(0).toISOString() });
  assert.equal(world.effective(), 35);
  const fake = fakeAws({ clock: world.clock });
  const kids = children(world.clock, [{ pid: 777 }]);

  const { code, err } = await runHere(ARGV(world.root), { cwd: world.root, clock: world.clock, dir: world.dir, kids, deps: world.deps });

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(kids.ended.map(({ at }) => at - kids.started[0].at), [5 * MINUTE]);
  assert.deepEqual(world.lessons.list(), []);
  assert.equal(world.effective(), 35);
  const [override] = fake.of('ecs run-task')[0].parameters[1].containerOverrides;
  assert.equal(environmentOf(override).AUTOPILOT_LIMIT_SECONDS, '1800');
});

test('TC-five-minutes-here-05 with timeoutMinutes 3 the same run ends at 3 min as a timeout: 124, one timeout lesson and no aws call', async () => {
  const world = namedWorld(3);
  const fake = fakeAws({ clock: world.clock });
  const kids = children(world.clock, [{ pid: 777 }]);

  const { code, err } = await runHere(ARGV(world.root), { cwd: world.root, clock: world.clock, dir: world.dir, kids, deps: world.deps });

  assert.equal(code, 124, err.join('\n'));
  assert.deepEqual(kids.ended.map(({ at }) => at - kids.started[0].at), [3 * MINUTE]);
  assert.deepEqual(world.lessons.list().map(({ kind, count }) => [kind, count]), [['timeout', 1]]);
  assert.deepEqual(fake.calls, []);
});

test('a named run whose own limit is at or under the limit here takes no tree of its worktree for the cloud', async () => {
  const world = namedWorld(3);
  fakeAws({ clock: world.clock });
  const kids = children(world.clock, [{ pid: 777 }]);
  const trees = [];
  const unwrap = wrapRunner((next, command, args, options) => {
    if (command === 'git' && args[0] === 'write-tree') trees.push(args);
    return next(command, args, options);
  });
  try {
    const { code, err } = await runHere(ARGV(world.root), { cwd: world.root, clock: world.clock, dir: world.dir, kids, deps: world.deps });

    assert.equal(code, 124, err.join('\n'));
    assert.deepEqual(trees, []);
  } finally {
    unwrap();
  }
});
