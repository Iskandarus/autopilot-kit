// The world of a red main after merges: the merge world of the session with a queue for baseline, its last green commit at the start, the check flutter test failing on main, and the steps and the reads of a revert.

import { TEMP } from '../../support/sandbox.mjs';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { checksConfigHash } from '../../../checks/record.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { openState, updateState } from '../../../service/state.mjs';
import { wrapRunner } from '../../../shell.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { DOC, ISSUE, PR, TITLE, commitAll, docChange, gitIn, mergeWorld } from '../../owner/merge/step/support.mjs';

export { DOC, ISSUE, PR, TITLE, gitIn };

export const REVERT_BRANCH = 'revert/x-one';
export const RED_CHECK = 'flutter test';
export const SUBJECT = `${TITLE} (#${PR})`;

function testQueue() {
  const clock = fakeClock();
  return openQueue({ dir: mkdtempSync(join(TEMP, 'queue-')), now: clock.now, sleep: clock.sleep, wait: clock.wait, alive: () => true, watch: null });
}

/** Squashes the head of each pull request GitHub merges onto main of the origin, as GitHub does. */
function squashEveryMerge(world) {
  world.github.mergeCommit = (number) => {
    const pull = world.github.pulls[number];
    gitIn(world.worktree, 'fetch', '-q', 'origin');
    const squashed = gitIn(world.worktree, 'commit-tree', `${pull.head}^{tree}`, '-p', 'refs/remotes/origin/main', '-m', `${pull.title} (#${number})`);
    gitIn(world.worktree, 'push', '-q', 'origin', `${squashed}:refs/heads/main`);
    return squashed;
  };
  gitIn(world.root, 'branch', '-q', '--set-upstream-to=origin/main', 'main');
}

/** The red world: `options` go to the merge world; main stays green at its start until a merge lands on it. */
export async function redWorld(options = {}) {
  const world = await mergeWorld(options);
  const unwraps = [];
  world.context.queue = testQueue();
  updateState(world.context.stateDir, (data) => Object.assign(data, { baselineGreen: world.main, baselineConfigHash: checksConfigHash() }));
  squashEveryMerge(world);
  world.github.failing.add(RED_CHECK);
  const at = (ref) => gitIn(world.origin, 'rev-parse', ref);
  return {
    ...world,
    at,
    baseline: () => world.call('baseline'),
    automerge: (...args) => world.call('automerge', ...args),
    mergeRevert: (pr) => world.call('merge', ISSUE, pr),
    state: () => openState(world.context.stateDir).data,
    /** Merges pull request 412 by the session and answers the squash commit on main. */
    async sessionMerge() {
      const ready = await world.ready();
      if (ready.merge !== 'session') throw new Error(`ready did not hand over to merge: ${JSON.stringify(ready)}`);
      const merged = await world.merge();
      if (!merged.ok) throw new Error(`merge failed: ${JSON.stringify(merged)}`);
      return merged.sha;
    },
    /** Commits `files` on main as a merge of pull request `pr`, labelled as the session's when `auto`, and pushes it; answers the commit. */
    landOnMain(pr, files, { auto = false, title = `Change ${pr}` } = {}) {
      gitIn(world.root, 'pull', '-q', '--ff-only');
      const commit = commitAll(world.root, files, `${title} (#${pr})`);
      gitIn(world.root, 'push', '-q', 'origin', 'main');
      world.github.issues[pr] = { state: 'CLOSED', labels: auto ? ['auto-merged'] : [], title };
      world.github.pulls[pr] = { branch: `core/change-${pr}`, head: commit, state: 'MERGED', sha: commit, title };
      return commit;
    },
    /** Pushes `files` onto main of the origin from the worktree while the red check runs. */
    landDuringCheck(files, message) {
      unwraps.push(wrapRunner((next, command, args, runOptions) => {
        if ([command, ...args].join(' ').startsWith(RED_CHECK)) {
          gitIn(world.worktree, 'fetch', '-q', 'origin');
          gitIn(world.worktree, 'checkout', '-q', '--detach', 'refs/remotes/origin/main');
          gitIn(world.worktree, 'push', '-q', 'origin', `${commitAll(world.worktree, files, message)}:refs/heads/main`);
        }
        return next(command, args, runOptions);
      }));
    },
    /** Gives the revert pull request the head its branch holds on the origin, as GitHub does on a push. */
    syncRevertHead(pr) {
      world.github.pulls[pr].head = at(`refs/heads/${REVERT_BRANCH}`);
      return world.github.pulls[pr].head;
    },
    commentsOn: (issue) => world.github.comments.filter((comment) => comment.issue === issue).map(({ text }) => text.trim()),
    rounds: () => world.events('round').map(({ issue, kind }) => ({ issue, kind })),
    async close() {
      for (const unwrap of unwraps) unwrap();
      await world.close();
    },
  };
}

export { docChange };
