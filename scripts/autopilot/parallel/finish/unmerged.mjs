// The work of a merged task that its pull request does not hold, for which the worktree and the branch stay. A git command that fails without an answer throws, so it is never read as nothing to keep.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { changedFiles, namedFiles } from '../../checks/changes.mjs';
import { run } from '../../shell.mjs';
import { pathKey, worktreesFolder } from '../worktrees/folder.mjs';
import { branchRecord, worktreeRecords } from '../worktrees/records.mjs';
import { worktreePath } from '../worktrees.mjs';

const saysNo = ({ status, timedOut }) => status === 1 && !timedOut;

function isBranchGone(root, branch) {
  const found = run('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: root });
  if (!found.ok && !saysNo(found)) throw new Error(`Git could not say whether ${branch} still exists, so its worktree and branch stay for now.`);
  return !found.ok;
}

const compare = (root, branch, head) => run('git', ['merge-base', '--is-ancestor', `refs/heads/${branch}`, head], { cwd: root });

/** Whether the commit `head` of the pull request holds every commit of the branch; it is fetched once when it may be unknown here. */
function holdsBranch(root, branch, { pr, head }) {
  if (compare(root, branch, head).ok) return true;
  const unknown = `so whether it holds every commit of ${branch} is not known.`;
  if (!run('git', ['fetch', 'origin', `refs/pull/${pr}/head`], { cwd: root }).ok) throw new Error(`The head of pull request #${pr} could not be fetched, ${unknown}`);
  const compared = compare(root, branch, head);
  if (!compared.ok && !saysNo(compared)) throw new Error(`Git could not compare the head of pull request #${pr} with the branch, ${unknown}`);
  return compared.ok;
}

const isOfAnotherBranch = (records, path, branch) => records.some((record) => record.key === pathKey(path) && record.branch && record.branch !== `refs/heads/${branch}`);

function uncommittedWork(records, path, branch) {
  if (!existsSync(join(path, '.git')) || isOfAnotherBranch(records, path, branch)) return null;
  const files = changedFiles(path);
  if (files === null) return `Git could not list the uncommitted changes of the worktree, so it and ${branch} stay.`;
  return files.length > 0 ? `The worktree has uncommitted changes: ${namedFiles(files)}, so it and ${branch} stay.` : null;
}

/** Why the worktree and the branch stay, as `{path, reason}`, or null when the pull request `pr` holds all the work in them or closeWorktree removes nothing anyway; `head()` reads its head commit and is called only for a branch that still exists. */
export function unmergedWork(root, branch, { pr, head }) {
  if (worktreesFolder(root).reason) return null;
  const records = worktreeRecords(root);
  const path = branchRecord(records, root, branch)?.path ?? worktreePath(root, branch);
  const uncommitted = uncommittedWork(records, path, branch);
  if (uncommitted) return { path, reason: uncommitted };
  if (isBranchGone(root, branch) || holdsBranch(root, branch, { pr, head: head() })) return null;
  return { path, reason: `${branch} holds commits that pull request #${pr} does not, so its worktree and branch stay.` };
}
