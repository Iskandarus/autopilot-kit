// Whether a pull request from a revert/ branch is the exact inverse of a merge the session made itself, the one kind of revert `merge` takes.

import { AUTO_MERGED_LABEL, pullOf } from '../../owner/merge/github.mjs';
import { namesOf } from '../../owner/plan/sections.mjs';
import { issueBody, issueRead } from '../../parallel/issues.mjs';
import { run } from '../../shell.mjs';
import { REVERT_BRANCH, diffArgs, revertedIn } from '../revert.mjs';
import { pullOfSubject } from '../since.mjs';

const MAIN = 'refs/remotes/origin/main';
const SHORT = 12;
const HUNK = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@.*$/gm;
const INDEX = /^index [0-9a-f]+\.\.[0-9a-f]+(?: \d+)?$/gm;

const gitOk = (root, args) => run('git', args, { cwd: root }).ok;

function gitText(root, args, what) {
  const done = run('git', args, { cwd: root });
  if (!done.ok) throw new Error(`${what} cannot be read here: ${(done.stderr || done.stdout).trim().split('\n').at(-1)}. Fetch and call again.`);
  return done.stdout;
}

/** The text of a diff with its line numbers and blob names left out, so a change made at another place of the same files compares equal. */
const changeText = (root, from, to) => gitText(root, diffArgs(from, to), `The diff of ${from.slice(0, SHORT)} and ${to.slice(0, SHORT)}`).replace(HUNK, '@@').replace(INDEX, 'index');

/** The head commit as `{parents, message}`. */
function commitOf(root, head) {
  const [parents, ...message] = gitText(root, ['log', '-1', '--format=%P%n%B', head], `The commit ${head}`).split('\n');
  return { parents: parents.trim().split(' ').filter(Boolean), message: message.join('\n') };
}

/** Why the merge `sha` is not one the session made for issue `number` of `names`, or null. */
function notOwnMerge(root, number, names, sha) {
  const subject = gitText(root, ['log', '-1', '--format=%s', sha], `The commit ${sha}`).trim();
  const pr = pullOfSubject(subject);
  if (pr === null) return `${sha.slice(0, SHORT)} is no squash merge of a pull request`;
  const merged = pullOf(root, pr);
  if (!merged.merged || merged.sha !== sha) return `${sha.slice(0, SHORT)} is not the merge of pull request #${pr}`;
  if (!issueRead(root, pr).labels.includes(AUTO_MERGED_LABEL)) return `pull request #${pr} has no ${AUTO_MERGED_LABEL} label, so the session did not merge it`;
  return merged.branch === `${names.role}/${names.slug}` ? null : `pull request #${pr} comes from ${merged.branch}, not from the branch of issue ${number}`;
}

/** Why pull request `pull` is not the exact inverse of a merge by the session of issue `number`, or null when it is; throws when git or GitHub cannot be read. */
export function notARevert(root, number, pull) {
  if (pull.fork || pull.base !== 'main') return `pull request #${pull.number} comes from a fork or targets ${pull.base}, not main of this repository`;
  const names = namesOf(number, issueBody(root, number));
  if (names.reason) return names.reason;
  if (pull.branch !== `${REVERT_BRANCH}${names.slug}`) return `pull request #${pull.number} comes from ${pull.branch}, not from ${REVERT_BRANCH}${names.slug}`;
  const head = commitOf(root, pull.head);
  if (head.parents.length !== 1) return `the head of pull request #${pull.number} is a merge commit`;
  const [parent] = head.parents;
  const sha = revertedIn(head.message);
  if (sha === null) return `the head of pull request #${pull.number} names no commit it reverts`;
  if (!gitOk(root, ['merge-base', '--is-ancestor', parent, MAIN])) return `the head of pull request #${pull.number} is not one commit on origin/main`;
  if (!gitOk(root, ['merge-base', '--is-ancestor', sha, parent])) return `${sha.slice(0, SHORT)} is not on main under the head of pull request #${pull.number}`;
  const own = notOwnMerge(root, number, names, sha);
  if (own) return own;
  return changeText(root, parent, pull.head) === changeText(root, sha, `${sha}~1`) ? null : `the change of pull request #${pull.number} is not the exact inverse of ${sha.slice(0, SHORT)}`;
}
