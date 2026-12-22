// What the merge by the session asks of GitHub: the pull request as it stands, the squash merge pinned to the checked head, and the label that marks it.

import { pullPath } from '../../gh-rest/pulls.mjs';
import { restRead, restSend } from '../../gh-rest/rest.mjs';
import { addLabel } from '../../parallel/issues.mjs';
import { lastLine } from '../../shell.mjs';

export const AUTO_MERGED_LABEL = 'auto-merged';

/** The pull request as `{number, open, merged, sha, head, branch, base, fork, title, url}`, `sha` the commit of its merge; throws with gh's error line. */
export function pullOf(root, pr) {
  const data = restRead(root, pullPath(pr));
  return {
    number: Number(pr),
    open: data.state === 'open',
    merged: data.merged === true || Boolean(data.merged_at),
    sha: data.merge_commit_sha ?? null,
    head: data.head.sha,
    branch: data.head.ref,
    base: data.base?.ref ?? null,
    fork: !data.head.repo || data.head.repo.id !== data.base?.repo?.id,
    title: data.title ?? '',
    url: data.html_url,
  };
}

/** Squash-merges `pull` only while `head` is its head: `{sha}`, `{headMoved: true}` on GitHub's 409, else `{failure}` with gh's error line; `answered` when GitHub refused it with a 4xx status, so nothing was merged. */
export function squashMerge(root, pull, head) {
  const sent = restSend(root, 'PUT', pullPath(pull.number, '/merge'), { merge_method: 'squash', sha: head, commit_title: `${pull.title} (#${pull.number})`, commit_message: '' });
  if (sent.ok) return { sha: JSON.parse(sent.stdout).sha ?? null };
  const said = `${sent.stderr}\n${sent.stdout}`;
  const answered = /\(HTTP 4\d\d\)/.test(said);
  if (/\(HTTP 409\)/.test(said)) return { headMoved: true, answered };
  return { failure: lastLine(sent), answered };
}

/** Adds the label of a merge by the session to the pull request; true when GitHub took it. */
export const labelAutoMerged = (root, pr) => addLabel(root, pr, AUTO_MERGED_LABEL);
