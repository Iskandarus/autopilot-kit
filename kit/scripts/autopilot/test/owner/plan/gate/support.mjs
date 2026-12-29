// The merge world where 501 waits in Todo and core/x-one does not exist yet, with what begin asked GitHub about a plan and what it made.

import { BRANCH, ISSUE, PR, gitIn, mergeWorld } from '../../merge/step/support.mjs';
import { PARENT } from '../support.mjs';
import { wrapRunner } from '../../../../shell.mjs';

export const LOCAL = `refs/heads/${BRANCH}`;
export const ON_ORIGIN = `refs/remotes/origin/${BRANCH}`;
const BRANCH_READ = `git for-each-ref --format=%(refname) ${LOCAL} ${ON_ORIGIN}`;
export const COMMENTS_READ = `gh api --method GET repos/{owner}/{repo}/issues/${PARENT}/comments -F per_page=100 -F page=1`;

const asksOfPlan = (line, input) => line === 'gh api user' || line.includes(`/issues/${PARENT}`) || (line.startsWith('gh api graphql') && (input ?? '').includes('subIssues'));

/** The world of `mergeWorld` before 501 is begun, `standing` naming which of the refs `LOCAL` and `ON_ORIGIN` of its branch are there all the same; pull request 412 is there only beside one. With `branchesUnread` git fails to list those refs. */
export async function todoWorld({ standing = [], branchesUnread = false, ...options } = {}) {
  const world = await mergeWorld({ reviewed: false, ...options });
  const { root, origin, worktree, github, service } = world;
  gitIn(root, 'worktree', 'remove', '--force', worktree);
  if (!standing.includes(LOCAL)) gitIn(root, 'branch', '-q', '-D', BRANCH);
  if (!standing.includes(ON_ORIGIN)) {
    gitIn(root, 'update-ref', '-d', ON_ORIGIN);
    gitIn(origin, 'update-ref', '-d', LOCAL);
  }
  if (standing.length === 0) delete github.pulls[PR];
  github.board.set(ISSUE, 'Todo');
  service.state.rows[0].status = 'todo';
  const begunBefore = world.events('begin').length;
  const planReads = [];
  const unwrap = wrapRunner((next, command, args, options) => {
    const line = [command, ...args].join(' ');
    if (asksOfPlan(line, options?.input)) planReads.push(line);
    if (branchesUnread && line === BRANCH_READ) return { ok: false, status: 128, timedOut: false, stdout: '', stderr: 'fatal: not a git repository\n' };
    return next(command, args, options);
  });
  return {
    ...world,
    planReads,
    begin: (branch = BRANCH, ...flags) => world.call('begin', ISSUE, branch, ...flags),
    setBody: (number, body) => { github.issues[number].body = body; },
    made: () => ({
      worktrees: gitIn(root, 'worktree', 'list', '--porcelain').split('\n').filter((line) => line.startsWith('worktree ')).length - 1,
      branches: gitIn(root, 'for-each-ref', '--format=%(refname)', 'refs/heads').split('\n').filter((ref) => ref !== 'refs/heads/main'),
      card: github.board.get(ISSUE),
      begun: world.events('begin').length - begunBefore,
    }),
    async close() {
      unwrap();
      await world.close();
    },
  };
}

export const NOTHING = { worktrees: 0, branches: [], card: 'Todo', begun: 0 };
