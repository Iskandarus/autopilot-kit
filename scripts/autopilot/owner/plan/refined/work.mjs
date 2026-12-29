// Whether the work on a task of a plan has begun, after which only the owner changes what it was agreed to do.

import { branchPulls } from '../../../gh-rest/pulls.mjs';
import { run } from '../../../shell.mjs';
import { listRemote } from '../../merge/setting.mjs';

function signOf(root, branch) {
  const refs = run('git', ['for-each-ref', '--format=%(refname)', `refs/heads/${branch}`, `refs/remotes/origin/${branch}`], { cwd: root });
  if (!refs.ok) return { unread: `the branches named ${branch} cannot be read` };
  if (refs.stdout.trim() !== '') return { begun: `the branch ${branch} exists` };
  const remote = listRemote(root, `refs/heads/${branch}`);
  if (!remote.ok) return { unread: `the branch ${branch} on the remote cannot be read` };
  if (remote.stdout.trim() !== '') return { begun: `the branch ${branch} exists on the remote` };
  const pulls = branchPulls(root, branch);
  if (pulls === null) return { unread: `the pull requests of ${branch} cannot be read` };
  return pulls.length > 0 ? { begun: `pull request #${pulls[0].number} comes from ${branch}` } : {};
}

const unreadReason = (number, unread) => `Whether the work on issue ${number} has begun cannot be told, as ${unread}, so nothing was sent.`;

/** The reason the task may not be refined because its work has begun or that cannot be told, or null. */
export function workReason(root, parent, { number, role, slug }) {
  const { begun, unread } = signOf(root, `${role}/${slug}`);
  if (begun) return `The work on issue ${number} has begun (${begun}), so only the owner agrees its Done when as it reads now: put the agreed text back, or send the plan with plan ${parent} --propose.`;
  return unread ? unreadReason(number, unread) : null;
}

/** The reason what the refinement line `part` split out of an agreed task may not go to another text because its work has begun or that cannot be told, or null. */
export function droppedReason(root, parent, { number, role, slug, from }) {
  const { begun, unread } = signOf(root, `${role}/${slug}`);
  if (begun) return `The work on issue ${number}, split out of issue ${from} before, has begun (${begun}), so only the owner agrees another text for what it took over: put issue ${from} and the tasks split out of it back as the newest refinement holds them, or send the plan with plan ${parent} --propose.`;
  return unread ? unreadReason(number, unread) : null;
}
