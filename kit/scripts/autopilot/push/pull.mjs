// The pull request of a task's branch: the open one, or a new one into main with the Lead's title and body.

import { config } from '../config/active.mjs';
import { restRead } from '../gh-rest/rest.mjs';
import { gh } from '../shell.mjs';

const PULLS = 'repos/{owner}/{repo}/pulls';

/** The open pull request of `branch`, listed with a head qualified by the repository's owner, since GitHub ignores a bare branch and lists every open one. */
export function openPull(worktree, branch) {
  const owner = config().repository.split('/')[0];
  const found = restRead(worktree, PULLS, { head: `${owner}:${branch}`, state: 'open', per_page: 1 });
  if (!Array.isArray(found)) throw new Error(`gh api ${PULLS} answered no list of pull requests for ${branch}`);
  return found.length > 0 ? { pr: found[0].number, url: found[0].html_url } : null;
}

/** Opens the pull request through the API, so a title with spaces reaches GitHub whole on every shell. */
export function createPull(worktree, branch, { title, body }) {
  const input = JSON.stringify({ title, head: branch, base: 'main', body });
  const created = JSON.parse(gh(['api', '--method', 'POST', PULLS, '--input', '-'], worktree, input));
  return { pr: created.number, url: created.html_url };
}
