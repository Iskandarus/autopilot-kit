// The merge world with flow.review on: role core (kit/, review reviewer), role docs (docs/, review lead), the security path "the gates" (kit/gate/) and no merge by the session unless a case turns it on.

import { BRANCH, DOC, ISSUE, PR, commitAll, gitIn, mergeWorld } from '../merge/step/support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testQueue } from '../../steps/ready/support.mjs';

export { BRANCH, DOC, ISSUE, PR, commitAll, gitIn };

const CONFIG = 'autopilot.config.json';

export const CORE_REASON = `${DOC} belongs to the role core, whose review is reviewer`;
export const NO_VERDICT = 'no review verdict on the pull request: review it';

export const FLOW = {
  flow: { review: true },
  roles: {
    core: { folders: ['kit/'], description: 'Works in kit/', review: 'reviewer' },
    docs: { folders: ['docs/'], description: 'Works on the docs', review: 'lead' },
  },
  securityPaths: [{ name: 'the gates', paths: ['kit/gate/'] }],
};

export const lines = (count, word = 'line') => Array.from({ length: count }, (_, at) => `${word} ${at + 1}`).join('\n');

/** What ready answers without a pass verdict that counts, for a change the reviewer on the tier main must review. */
export const refusalOf = (head, found, { who = 'the reviewer on the tier main', reason = CORE_REASON, option = '' } = {}) => ({
  ok: false,
  reason: `Pull request #${PR} has no pass verdict for its current change: ${found}. It is reviewed by ${who}: ${reason}. Review it, post verdict ${PR} pass ${head}${option}, then call ready again.`,
});

export async function reviewWorld({ config = {}, ...options } = {}) {
  const world = await mergeWorld({ autoMerge: null, reviewed: false, config: { ...FLOW, ...config }, ...options });
  const { github, root, worktree } = world;
  const branch = options.branch ?? BRANCH;
  const headNow = () => github.pulls[PR].head;
  const readConfig = (folder) => JSON.parse(readFileSync(join(folder, CONFIG), 'utf8'));
  world.context.queue = testQueue().queue;
  return Object.assign(world, {
    headNow,
    reviewer: (issue = ISSUE) => world.call('reviewer', issue),
    verdict: (result, ...more) => world.call('verdict', PR, result, headNow(), ...more),
    solo: () => world.call('ready', ISSUE, PR, '--solo'),
    /** Commits `files` on the branch and shows the new head on the pull request. */
    change(files, message = 'Change more') {
      const head = commitAll(worktree, files, message);
      gitIn(worktree, 'push', '-q', 'origin', branch);
      github.pulls[PR].head = head;
      return head;
    },
    /** Commits `files` on main and pushes it to origin. */
    moveMain(files) {
      commitAll(root, files, 'Move main');
      gitIn(root, 'push', '-q', 'origin', 'main');
    },
    /** The configuration of `folder` with `change` laid over it, as a file of a commit. */
    configFile: (folder, change) => ({ [CONFIG]: JSON.stringify({ ...readConfig(folder), ...change }, null, 2) }),
    rebase() {
      gitIn(worktree, 'fetch', '-q', 'origin');
      gitIn(worktree, 'rebase', '-q', 'origin/main');
      gitIn(worktree, 'push', '-q', '--force-with-lease', 'origin', branch);
      github.pulls[PR].head = gitIn(worktree, 'rev-parse', 'HEAD');
      return headNow();
    },
    checksRun: () => github.commands.filter((line) => /^(node|flutter) /.test(line)),
    /** Asserts that nothing reached the owner: no card posted and the board card where it was. */
    assertNothingSent() {
      assert.deepEqual(world.cardPosts(), []);
      assert.equal(github.board.get(ISSUE), 'In progress');
    },
  });
}
