import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../../config/active.mjs';
import { STATUS } from '../../../../parallel/project.mjs';
import { C2, HOLDER, ISSUE, PR, SIX_COMMANDS, T2, arrange, ownLines, testQueue } from '../support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const REFUSED = { ok: false, retry: true, reason: 'The checks passed, but the card did not move to Waiting for owner. Call ready --solo again.' };

let world;

afterEach(() => world?.service.close());

/** Runs a first `ready --solo` that passes every check and meets a refused move; lifts the refusal and forgets its commands. */
async function refusedFirst(options, before = () => {}) {
  world = await arrange(options);
  before(world);
  world.github.writesRefused = true;
  const first = await world.ready('--solo');
  world.github.writesRefused = false;
  world.forget();
  return first;
}

test('TC-solo-keeps-checks-01 a refused move after green checks is retried by ready --solo with no check and no place', async () => {
  world = await arrange();
  world.github.writesRefused = true;
  const first = await world.ready('--solo');

  assert.deepEqual(world.ran(), SIX_COMMANDS);
  assert.deepEqual(first, REFUSED);

  world.github.writesRefused = false;
  const queued = testQueue();
  world.context.queue = queued.queue;
  world.forget();
  const second = await world.ready('--solo');

  assert.equal(second.ok, true, second.reason);
  assert.deepEqual(world.ran(), []);
  assert.deepEqual(ownLines(queued.dir), []);
  assert.equal(world.github.board.get(ISSUE), STATUS.owner);
});

const changes = [
  { name: '(a) the head moved to C2', move: () => { world.github.head = C2; world.github.pulls[PR].head = C2; assert.equal(world.github.trees[C2], T2); } },
  {
    name: '(b) the checks configuration changed',
    move: () => {
      const changed = structuredClone(config());
      changed.checks.always[0].timeoutMinutes += 1;
      useConfig(changed);
    },
  },
  { name: '(c) the worktree was not clean at the first call', dirty: ' M app/lib/a.dart', move: () => { world.github.dirty = false; } },
  { name: '(d) a check failed on the first call', failing: 'node --test', move: () => world.github.failing.delete('node --test') },
];

for (const example of changes) {
  test(`TC-solo-keeps-checks-02 ready --solo runs all six checks again after ${example.name}`, async () => {
    const original = config();
    try {
      const first = await refusedFirst({}, ({ github }) => {
        if (example.dirty) github.dirty = example.dirty;
        if (example.failing) github.failing.add(example.failing);
      });
      assert.equal(first.ok, false);
      example.move();

      const second = await world.ready('--solo');

      assert.equal(second.ok, true, second.reason);
      assert.deepEqual(world.ran(), SIX_COMMANDS);
    } finally {
      useConfig(original);
    }
  });
}

test('TC-solo-keeps-checks-03 ready --solo runs all six checks again after one that moved the card', async () => {
  world = await arrange();
  const first = await world.ready('--solo');
  assert.equal(first.ok, true, first.reason);
  world.forget();

  const second = await world.ready('--solo');

  assert.equal(second.ok, true, second.reason);
  assert.deepEqual(world.ran(), SIX_COMMANDS);
});
