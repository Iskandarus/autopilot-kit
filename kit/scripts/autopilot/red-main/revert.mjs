// The revert of the one merge by the session that turned main red: one commit on origin/main whose change is the inverse of that merge, pushed to revert/<slug> and opened as a pull request into main.

import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { reasonOf } from '../issues/args.mjs';
import { pullOf } from '../owner/merge/github.mjs';
import { closingPullRequest } from '../parallel/issues.mjs';
import { createPull, openPull } from '../push/pull.mjs';
import { keep, updateState } from '../service/state.mjs';
import { git, lastLine, run } from '../shell.mjs';

export const REVERT_BRANCH = 'revert/';
const REVERTS = /^This reverts commit ([0-9a-f]{40})\.$/m;
const SHORT = 12;
const MAIN = 'refs/remotes/origin/main';

/** The commit a revert's message names, or null. */
export const revertedIn = (message) => REVERTS.exec(message)?.[1] ?? null;

export const isRevertSubject = (subject) => subject.startsWith('Revert "');

export const isRevertBranch = (branch) => branch.startsWith(REVERT_BRANCH);

/** The fixed arguments of a diff that git apply takes back whole. */
const diffArgs = (from, to) => ['-c', 'core.quotepath=false', 'diff', '--binary', '--full-index', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', from, to];

/** The tree of `base` with the change of `sha` undone: `{tree}`, or `{conflict: true}` when the inverse does not apply. */
export function inverseTree(root, sha, base) {
  if (base === sha) return { tree: git(['rev-parse', `${sha}~1^{tree}`], root) };
  const index = resolve(root, git(['rev-parse', '--git-path', 'autopilot-revert.index'], root));
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    const read = run('git', ['read-tree', base], { cwd: root, env });
    if (!read.ok) throw new Error(lastLine(read));
    const inverse = run('git', diffArgs(sha, `${sha}~1`), { cwd: root });
    if (!inverse.ok) throw new Error(lastLine(inverse));
    if (!run('git', ['apply', '--cached'], { cwd: root, env, input: inverse.stdout }).ok) return { conflict: true };
    const written = run('git', ['write-tree'], { cwd: root, env });
    if (!written.ok) throw new Error(lastLine(written));
    return { tree: written.stdout.trim() };
  } finally {
    rmSync(index, { force: true });
  }
}

const messageOf = (root, commit) => run('git', ['log', '-1', '--format=%B', commit], { cwd: root });

function pushRevert(root, branch, commit) {
  const ref = `refs/heads/${branch}`;
  const listed = run('git', ['ls-remote', 'origin', ref], { cwd: root });
  if (!listed.ok) throw new Error(lastLine(listed));
  const old = listed.stdout.split('\t')[0].trim();
  const pushed = run('git', ['push', `--force-with-lease=${ref}:${old}`, 'origin', `${commit}:${ref}`], { cwd: root });
  if (!pushed.ok) throw new Error(lastLine(pushed));
}

function issueOf(root, pr) {
  try {
    return closingPullRequest(root, pr).issues[0] ?? null;
  } catch {
    return null;
  }
}

const bodyOf = ({ pr, sha }, failures) => `Reverts #${pr}: main was red at ${sha.slice(0, SHORT)} on ${failures.join(', ')}, and this was the one merge since the last green commit.\n\nOpened by baseline. \`merge\` takes it only as the exact inverse of the session's own merge.\n`;

function keepRevert(context, branch, entry) {
  return keep(() => updateState(context.stateDir, (data) => {
    data.reverts = { ...(data.reverts ?? {}), [branch]: entry };
  }, context.stateLock));
}

/** The pull request of `branch` open already: `{pull}` when it reverts `sha`, else the `reason` nothing more is done. */
function openAlready(root, branch, sha) {
  const open = openPull(root, branch);
  if (!open) return {};
  const head = pullOf(root, open.pr).head;
  const message = messageOf(root, head);
  return message.ok && revertedIn(message.stdout) === sha ? { pull: open } : { reason: `pull request #${open.pr} of ${branch} is open and does not revert ${sha.slice(0, SHORT)}` };
}

function makeRevert(root, { sha, subject }, branch) {
  const base = git(['rev-parse', MAIN], root);
  const inverse = inverseTree(root, sha, base);
  if (inverse.conflict) return { reason: `the revert of ${sha.slice(0, SHORT)} conflicts` };
  const commit = git(['commit-tree', inverse.tree, '-p', base, '-m', `Revert "${subject}"`, '-m', `This reverts commit ${sha}.`], root);
  pushRevert(root, branch, commit);
  return { commit };
}

/** Reverts `merge`, the one merge by the session since main was green, on a branch of its own with a pull request: `{revert}` with its `pr`, or the `reason` it was not opened. */
export function openRevert(context, { merge, failures }) {
  const { root } = context;
  try {
    const original = pullOf(root, merge.pr);
    const slug = original.branch.slice(original.branch.indexOf('/') + 1);
    if (!original.branch.includes('/') || slug === '') return { reason: `pull request #${merge.pr} comes from ${original.branch}, which names no slug` };
    const branch = `${REVERT_BRANCH}${slug}`;
    git(['fetch', 'origin'], root);
    const already = openAlready(root, branch, merge.sha);
    if (already.reason) return already;
    if (!already.pull) {
      const made = makeRevert(root, merge, branch);
      if (made.reason) return made;
    }
    const pull = already.pull ?? createPull(root, branch, { title: `Revert "${merge.subject}"`, body: bodyOf(merge, failures) });
    const issue = issueOf(root, merge.pr);
    const kept = keepRevert(context, branch, { sha: merge.sha, pr: merge.pr, issue, failures, revert: pull.pr });
    return { revert: { pr: pull.pr, url: pull.url, branch, issue, reverts: merge.pr }, ...kept };
  } catch (error) {
    return { reason: `the revert of ${merge.sha.slice(0, SHORT)} could not be opened: ${reasonOf(error)}` };
  }
}
