// Whether the work on an issue was begun before, so that it goes on whatever plan the issue is in.

import { REOPENED_LABEL } from '../../../parallel/issues.mjs';
import { lastLine, run } from '../../../shell.mjs';

/** True when the issue has the label of a reopened one among `labels`, or `branch` stands here or on origin as last fetched; throws when git cannot tell. */
export function isBegun(root, { branch, labels }) {
  if (labels.includes(REOPENED_LABEL)) return true;
  const wanted = [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`];
  const listed = run('git', ['for-each-ref', '--format=%(refname)', ...wanted], { cwd: root });
  if (!listed.ok) throw new Error(`the branches named ${branch} cannot be read: ${lastLine(listed)}`);
  return listed.stdout.split(/\r?\n/).some((ref) => wanted.includes(ref));
}
