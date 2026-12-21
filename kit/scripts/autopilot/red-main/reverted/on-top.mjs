// The open tasks built on a merge that main dropped by a revert: one whose branch holds the merge is told to rebase, one whose Dependencies name the reverted task on a Blocked by line is blocked by it.

import { namesOf } from '../../owner/plan/sections.mjs';
import { commentOnce, issueBody, setDependency } from '../../parallel/issues.mjs';
import { STATUS, statusByIssue } from '../../parallel/project.mjs';
import { moveTask } from '../../parallel/tasks.mjs';
import { run } from '../../shell.mjs';

const OPEN = new Set([STATUS.todo, STATUS.progress, STATUS.review, STATUS.readytest, STATUS.test, STATUS.owner, STATUS.blocked]);
const DEPENDENCIES = /^##[ \t]+Dependencies[ \t]*$/m;
const NEXT_HEADING = /^#{1,2}[ \t]/m;

/** The text of the Dependencies section of `body`, empty when it has none. */
function dependenciesOf(body) {
  const start = DEPENDENCIES.exec(body);
  if (!start) return '';
  const rest = body.slice(start.index + start[0].length);
  const end = NEXT_HEADING.exec(rest);
  return end ? rest.slice(0, end.index) : rest;
}

const BLOCKED_BY = /^[ \t]*(?:[-*][ \t]+)?Blocked by\b/i;

/** Whether a `Blocked by` line of the Dependencies `text` names issue `number`. */
const blockedBy = (text, number) => text.split('\n').some((line) => BLOCKED_BY.test(line) && new RegExp(`#${number}(?!\\d)`).test(line));

/** Whether the branch of the task, here or on origin, holds `sha`. */
function holds(root, branch, sha) {
  return [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`].some((ref) => run('git', ['merge-base', '--is-ancestor', sha, ref], { cwd: root }).ok);
}

export const rebaseLine = (pr) => `Main dropped PR #${pr} by a revert: rebase on origin/main and run ready again.`;

/** Tells or blocks each open task built on the merge `sha` of pull request `pr` that the revert `revert` dropped from issue `number`: `{rebaseTold, blocked}`. */
export async function tellBuiltOnTop(context, number, { pr, sha, revert }) {
  const { root } = context;
  run('git', ['fetch', 'origin'], { cwd: root });
  const open = [...statusByIssue(root)].filter(([issue, { status }]) => issue !== Number(number) && OPEN.has(status)).map(([issue]) => issue).sort((a, b) => a - b);
  const told = [];
  const blocked = [];
  for (const issue of open) {
    const body = issueBody(root, issue);
    if (blockedBy(dependenciesOf(body), number)) {
      setDependency(root, issue, number);
      await moveTask(context, issue, 'blocked');
      blocked.push(issue);
    }
    const names = namesOf(issue, body);
    if (!names.reason && holds(root, `${names.role}/${names.slug}`, sha)) {
      commentOnce(root, issue, rebaseLine(pr), `revert ${revert}`);
      told.push(issue);
    }
  }
  return { rebaseTold: told, blocked };
}
