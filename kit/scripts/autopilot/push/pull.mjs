// The pull request of a task's branch: the open one, or a new one into main with the Lead's title and body.

import { gh } from '../shell.mjs';

export function openPull(worktree, branch) {
  const found = JSON.parse(gh(['pr', 'list', '--head', branch, '--state', 'open', '--json', 'number,url', '--limit', '1'], worktree));
  return found.length > 0 ? { pr: found[0].number, url: found[0].url } : null;
}

/** Opens the pull request through the API, so a title with spaces reaches GitHub whole on every shell. */
export function createPull(worktree, branch, { title, body }) {
  const input = JSON.stringify({ title, head: branch, base: 'main', body });
  const created = JSON.parse(gh(['api', '--method', 'POST', 'repos/{owner}/{repo}/pulls', '--input', '-'], worktree, input));
  return { pr: created.number, url: created.html_url };
}
