// The repository's pull requests through REST: one by its number, the paths it changes, and those of a branch with the one gh pr view would pick.

import { config } from '../config/active.mjs';
import { run } from '../shell.mjs';
import { PER_PAGE, readArgs, restPages, restRead } from './rest.mjs';

export const pullPath = (number, rest = '') => `repos/{owner}/{repo}/pulls/${Number(number)}${rest}`;

/** The pull request as `{number, open, merged, branch, head, mergeable, body, url}` from one REST read; throws with gh's error line. */
export function pullRead(root, number) {
  const data = restRead(root, pullPath(number));
  return {
    number: Number(number),
    open: data.state === 'open',
    merged: data.merged === true,
    branch: data.head.ref,
    head: data.head.sha,
    mergeable: data.mergeable !== false,
    body: data.body ?? '',
    url: data.html_url,
  };
}

/** The result of the REST read of the pull request as the runner gives it; never throws. */
export const pullAnswer = (root, number) => run('gh', readArgs(pullPath(number)), { cwd: root });

/** Every path the pull request changes, read page by page. */
export const pullPaths = (root, number) => restPages(root, pullPath(number, '/files')).flatMap((file) => (file.previous_filename ? [file.filename, file.previous_filename] : [file.filename]));

/** The pull requests in any state whose head is `branch` of the repository's owner, or null when GitHub refuses the list. */
export function branchPulls(root, branch) {
  const owner = config().repository.split('/')[0];
  const found = run('gh', readArgs('repos/{owner}/{repo}/pulls', { head: `${owner}:${branch}`, state: 'all', per_page: PER_PAGE }), { cwd: root });
  return found.ok ? JSON.parse(found.stdout) : null;
}

/** The pull request gh pr view takes among a branch's: the newest open one, else the newest; null for none. */
export function pickedPull(listed) {
  const newestFirst = [...listed].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return newestFirst.find((pull) => pull.state === 'open') ?? newestFirst[0] ?? null;
}
