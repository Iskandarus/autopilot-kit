// Brings a task's branch up to origin/main and pushes it: -u until it tracks its own remote branch, --force-with-lease only when what was pushed has been rewritten.

import { git, run } from '../shell.mjs';

const lastLines = (result) => (result.stderr || result.stdout).trim().split('\n').slice(-5).join('\n');

const isAncestor = (worktree, older, newer) => run('git', ['merge-base', '--is-ancestor', older, newer], { cwd: worktree }).ok;

function remoteHead(worktree, branch) {
  const found = run('git', ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`], { cwd: worktree });
  return found.ok ? found.stdout.trim() : null;
}

function tracksOwnRemote(worktree, branch) {
  const found = run('git', ['rev-parse', '--abbrev-ref', `${branch}@{upstream}`], { cwd: worktree });
  return found.ok && found.stdout.trim() === `origin/${branch}`;
}

/** Whether the branch held the remote head at some point, so a rewrite of it was made here, as --force-if-includes checks. */
function integrated(worktree, branch, remote) {
  if (isAncestor(worktree, remote, 'HEAD')) return true;
  const log = run('git', ['rev-list', '--walk-reflogs', `refs/heads/${branch}`], { cwd: worktree });
  const held = log.ok ? [...new Set(log.stdout.split('\n').map((line) => line.trim()).filter(Boolean))] : [];
  return held.includes(remote) || held.some((sha) => isAncestor(worktree, remote, sha));
}

/** Fetches and names what stops the branch from being pushed; otherwise the remote branch's head, null when there is none. */
export function fetchBranch(worktree, branch) {
  git(['fetch', 'origin'], worktree);
  const remote = remoteHead(worktree, branch);
  if (remote && !integrated(worktree, branch, remote)) {
    return { refusal: `origin/${branch} holds commits the worktree does not: bring them into the branch first, so a push does not drop them.` };
  }
  return { remote };
}

/** Rebases the branch on origin/main when it is behind; a rebase that stops is aborted and its conflicting files named. */
export function rebaseOnMain(worktree) {
  if (isAncestor(worktree, 'refs/remotes/origin/main', 'HEAD')) return { rebased: false };
  const rebase = run('git', ['rebase', 'refs/remotes/origin/main'], { cwd: worktree });
  if (rebase.ok) return { rebased: true };
  const unmerged = run('git', ['diff', '--name-only', '--diff-filter=U'], { cwd: worktree });
  const files = unmerged.ok ? unmerged.stdout.split('\n').map((line) => line.trim()).filter(Boolean) : [];
  const abort = run('git', ['rebase', '--abort'], { cwd: worktree });
  if (!abort.ok) return { failed: `The rebase on origin/main stopped and its abort failed, so the worktree may be mid-rebase:\n${lastLines(abort)}` };
  if (files.length > 0) return { conflict: files };
  return { failed: `The rebase on origin/main failed and was aborted:\n${lastLines(rebase)}` };
}

/** Pushes only the task's branch, and says whether anything was pushed and which commit it holds. */
export function pushBranch(worktree, branch, remote) {
  const head = git(['rev-parse', 'HEAD'], worktree);
  const upstream = tracksOwnRemote(worktree, branch) ? [] : ['-u'];
  if (remote === head && upstream.length === 0) return { pushed: false, head };
  const lease = remote && !isAncestor(worktree, remote, head) ? [`--force-with-lease=${branch}:${remote}`] : [];
  const push = run('git', ['push', ...upstream, ...lease, 'origin', branch], { cwd: worktree });
  if (!push.ok) return { failed: `git push of ${branch} failed:\n${lastLines(push)}` };
  return { pushed: remote !== head, head };
}
