// The fixture of the pull-head cases: issue 7012 in a real worktree whose branch ops/demo-gates is pushed to a bare origin, pull request 7205 at that commit, the four checks faked on this machine, and the wait of ready on a fake clock.

import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { RUFF, gitIn, realWorld } from '../../changed-files/support.mjs';
import { FORM, NODE_TEST, PYTEST } from '../../remote-gates/support.mjs';
import { BRANCH, HOLDER, ISSUE, PR } from '../support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

export const FOUR = [FORM, RUFF, PYTEST, NODE_TEST];
export const PULL_HEAD = `the head of pull request #${PR}`;
export const short = (commit) => commit.slice(0, 12);

/** Commits a new file `name` in `folder`; answers the commit. */
export function commitFile(folder, name) {
  writeFileSync(join(folder, name), `${name}\n`);
  gitIn(folder, 'add', name);
  gitIn(folder, 'commit', '-q', '-m', `Add ${name}`);
  return gitIn(folder, 'rev-parse', 'HEAD');
}

/** Pushes a commit on the branch from another clone of origin; answers the commit. */
export function pushFromAnotherClone(main) {
  const other = join(main, '..', 'other');
  gitIn(main, 'clone', '-q', '-b', BRANCH, join(main, '..', 'origin.git'), other);
  for (const [key, value] of [['user.name', 'Other'], ['user.email', 'other@example.com'], ['commit.gpgsign', 'false']]) gitIn(other, 'config', key, value);
  const commit = commitFile(other, 'other.txt');
  gitIn(other, 'push', '-q', 'origin', BRANCH);
  return commit;
}

/** Makes GitHub show `before` as the head of `pull` for its first `late` reads from now, and `after` from then on. */
function showLate(pull, before, after, late) {
  let reads = 0;
  const head = () => {
    reads += 1;
    return reads <= late ? before : after;
  };
  Object.defineProperty(pull, 'head', { configurable: true, get: head });
}

/** The world of `realWorld` with the branch pushed and the waits of ready on `context.clock`: the checks `ran()`, the `sleeps`, the places and cards gained since `forget()`, and the head of the pull request as `pull.head`. */
export async function pushedWorld() {
  const world = await realWorld({ runOn: 'local' });
  gitIn(world.worktree, 'push', '-q', '-u', 'origin', BRANCH);
  const clock = fakeClock();
  world.context.clock = clock;
  const pull = world.github.pulls[PR];
  let linesBefore = 0;
  let cardsBefore = 0;
  const ran = () => world.github.commands.filter((line) => FOUR.includes(line));
  return {
    ...world,
    pull,
    sleeps: clock.sleeps,
    ran,
    column: () => world.github.board.get(ISSUE),
    forget() {
      world.forget();
      linesBefore = world.lines().length;
      cardsBefore = world.service.state.cards.length;
    },
    showLate: (before, after, late) => showLate(pull, before, after, late),
    /** Commits W on top of the head P and pushes it; answers both. */
    pushOneMore() {
      const commit = commitFile(world.worktree, 'fix.txt');
      gitIn(world.worktree, 'push', '-q', 'origin', BRANCH);
      return { behind: world.head, commit };
    },
    assertNothingRan() {
      assert.deepEqual(ran(), []);
      assert.deepEqual(world.lines().slice(linesBefore), []);
      assert.deepEqual(world.service.state.cards.slice(cardsBefore), []);
      assert.equal(world.github.board.get(ISSUE), 'In progress');
    },
  };
}
