// A branch that stands only on origin, at the very commit its pull request was merged with: its old name cannot carry new work, since the squashed commits would meet themselves in the rebase.

import { branchPulls, pickedPull } from '../../gh-rest/pulls.mjs';
import { run } from '../../shell.mjs';

const originTip = (root, branch) => run('git', ['rev-parse', `refs/remotes/origin/${branch}`], { cwd: root });

/** Why the branch, found only on origin, is not opened, or null when its pull request is not merged at origin's commit or GitHub does not answer. */
export function mergedBranchRefusal(root, branch) {
  const pulls = branchPulls(root, branch);
  const pull = pulls && pickedPull(pulls);
  if (!pull?.merged_at) return null;
  const tip = originTip(root, branch);
  if (!tip.ok || tip.stdout.trim() !== pull.head.sha) return null;
  return `Branch ${branch} was merged with pull request #${pull.number}: begin the task on a new branch, such as ${branch}-2.`;
}
