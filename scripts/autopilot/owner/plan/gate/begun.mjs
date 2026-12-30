// Whether the work on an issue was begun before, so that it goes on whatever plan the issue is in.

import { REOPENED_LABEL } from '../../../parallel/issues.mjs';
import { lastLine, run } from '../../../shell.mjs';

/** The refs git lists for `patterns`; throws with what `named` says of them when git cannot tell. */
export function listRefs(root, patterns, named) {
  const listed = run('git', ['for-each-ref', '--format=%(refname)', ...patterns], { cwd: root });
  if (!listed.ok) throw new Error(`the branches${named} cannot be read: ${lastLine(listed)}`);
  return listed.stdout.split(/\r?\n/);
}

/** True when the issue has the label of a reopened one among `labels`, or `branch`, null when it is not known, stands here or on origin as last fetched among the `refs()` of a caller that has listed them all; throws when git cannot tell. */
export function isBegun(root, { branch, labels }, refs = null) {
  if (labels.includes(REOPENED_LABEL)) return true;
  if (branch === null) return false;
  const wanted = [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`];
  return (refs ? refs() : listRefs(root, wanted, ` named ${branch}`)).some((ref) => wanted.includes(ref));
}
