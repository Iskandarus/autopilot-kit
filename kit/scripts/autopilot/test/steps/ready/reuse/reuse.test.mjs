import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../../config/active.mjs';
import { setMainFolderTask } from '../../../../service/state.mjs';
import { pullUrl } from '../../../support/fake-github.mjs';
import { BRANCH, C1, C2, C3, C4, ISSUE, PR, SIX, SIX_COMMANDS, T1, arrange } from '../support.mjs';

let world;

afterEach(() => world?.service.close());

const reusedOf = (names, log) => names.map((name) => ({ name, commit: C1, log }));

test('TC-reuse-green-checks-01 ready reuses every check of a green record of the same clean tree and says so in its answer and its event', async () => {
  world = await arrange();

  const checked = await world.checks();

  assert.equal(checked.ok, true, checked.reason);
  assert.equal(checked.tree, T1);
  assert.equal(checked.commit, C1);
  assert.deepEqual(checked.checks.map(({ name, exitCode }) => ({ name, exitCode })), SIX.map((name) => ({ name, exitCode: 0 })));
  for (const { durationMs, log } of checked.checks) {
    assert.ok(Number.isInteger(durationMs) && durationMs >= 0, String(durationMs));
    assert.ok(existsSync(log), log);
  }
  assert.deepEqual(world.ran(), SIX_COMMANDS);
  const [event] = world.events('checks');
  assert.equal(event.issue, ISSUE);
  assert.equal(event.tree, T1);
  assert.equal(event.result, 'pass');

  world.forget();
  const result = await world.ready();

  const reused = reusedOf(SIX, checked.checks[0].log);
  assert.deepEqual(result, { ok: true, reused });
  assert.deepEqual(world.ran(), []);
  assert.deepEqual(world.events('ready').map((ready) => ready.reused), [reused]);
  assert.equal(world.service.state.cards.length, 1);
});

test('TC-reuse-green-checks-01 a ready repeated after a refused move answers and logs the reused checks of the posted card', async () => {
  world = await arrange();
  const checked = await world.checks();
  world.forget();
  world.github.writesRefused = true;

  const refused = await world.ready();

  assert.equal(refused.retry, true, refused.reason);
  world.github.writesRefused = false;
  const result = await world.ready();

  const reused = reusedOf(SIX, checked.checks[0].log);
  assert.deepEqual(result, { ok: true, reused });
  assert.deepEqual(world.ran(), []);
  assert.deepEqual(world.events('ready').map((ready) => ready.reused), [reused]);
  assert.equal(world.service.state.cards.length, 1);
});

test('TC-reuse-green-checks-01 ready --solo reuses the record too and answers reused beside url and row', async () => {
  world = await arrange();
  const checked = await world.checks();
  world.forget();

  const result = await world.ready('--solo');

  assert.equal(result.ok, true, result.reason);
  assert.equal(result.url, pullUrl(PR));
  assert.ok('row' in result);
  assert.deepEqual(result.reused, reusedOf(SIX, checked.checks[0].log));
  assert.deepEqual(world.ran(), []);
});

const otherTrees = [
  { name: 'a new commit C2/T2 on the branch', head: C2, prHead: C2 },
  { name: 'a rebase on a newer origin/main giving C3/T3', head: C3, prHead: C3 },
  { name: 'PR head C2 on GitHub while the local worktree is still at C1', head: C1, prHead: C2 },
];

for (const example of otherTrees) {
  test(`TC-reuse-green-checks-02 ready runs all six checks again after ${example.name}`, async () => {
    world = await arrange();
    await world.checks();
    world.forget();
    world.github.head = example.head;
    world.github.pulls[PR].head = example.prHead;

    const result = await world.ready();

    assert.deepEqual(result, { ok: true });
    assert.deepEqual(world.ran(), SIX_COMMANDS);
  });
}

test('TC-reuse-green-checks-02 ready reuses the record of commit C1 for a message-only amend C4 that keeps tree T1', async () => {
  world = await arrange();
  const checked = await world.checks();
  world.forget();
  world.github.head = C4;
  world.github.pulls[PR].head = C4;

  const result = await world.ready();

  assert.deepEqual(result, { ok: true, reused: reusedOf(SIX, checked.checks[0].log) });
  assert.deepEqual(world.ran(), []);
});

const configChanges = [
  {
    name: 'the run of node --test gains --test-concurrency=1',
    change: (checks) => { checks.always[0].run = ['node', '--test', '--test-concurrency=1', 'scripts/**/*.test.mjs']; },
    commands: [...SIX_COMMANDS.slice(0, 5), 'node --test --test-concurrency=1 scripts/**/*.test.mjs'],
  },
  {
    name: 'timeoutMinutes of flutter test goes from 30 to 45',
    change: (checks) => {
      const flutterTest = checks.areas[0].checks.find((check) => check.name === 'flutter test');
      assert.equal(flutterTest.timeoutMinutes, 30);
      flutterTest.timeoutMinutes = 45;
    },
    commands: SIX_COMMANDS,
  },
  {
    name: 'the paths of the app area gain lib/',
    change: (checks) => { checks.areas[0].paths.push('lib/'); },
    commands: SIX_COMMANDS,
  },
];

for (const example of configChanges) {
  test(`TC-reuse-green-checks-05 ready runs every check of the new plan when ${example.name}`, async () => {
    world = await arrange();
    await world.checks();
    world.forget();
    const original = config();
    const changed = structuredClone(original);
    example.change(changed.checks);
    useConfig(changed);
    try {
      const result = await world.ready();

      assert.deepEqual(result, { ok: true });
      assert.deepEqual(world.ran(), example.commands);
    } finally {
      useConfig(original);
    }
  });
}

test('TC-reuse-green-checks-05 a change of checks.priority alone keeps the record', async () => {
  world = await arrange();
  await world.checks();
  world.forget();
  const original = config();
  useConfig({ ...original, checks: { ...original.checks, priority: original.checks.priority === 'normal' ? 'belowNormal' : 'normal' } });
  try {
    const result = await world.ready();

    assert.deepEqual(result.reused.map(({ name }) => name), SIX);
    assert.deepEqual(world.ran(), []);
  } finally {
    useConfig(original);
  }
});

test('checks runs in the main folder of a chat alone on the task branch, and ready --solo reuses it', async () => {
  world = await arrange({ begun: false });
  const { root, stateDir } = world.context;
  world.github.branches[resolve(root)] = BRANCH;
  setMainFolderTask(stateDir, { issue: ISSUE, branch: BRANCH });

  const checked = await world.checks();

  assert.equal(checked.ok, true, checked.reason);
  assert.ok(world.github.folders.filter(({ line }) => line === 'flutter test').every(({ cwd }) => cwd.startsWith(root)));
  world.forget();
  const result = await world.ready('--solo');

  assert.deepEqual(result.reused.map(({ name }) => name), SIX);
  assert.deepEqual(world.ran(), []);
});
