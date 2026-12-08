// The checks step: runs ready's checks in a task's clean worktree and records the run, so ready can skip the checks that passed on the same tree.

import { existsSync, readFileSync } from 'node:fs';
import { cleanTree, logPath, readyChecks, runChecks, shortHead } from '../gates.mjs';
import { historyOf } from '../heavy/history/store.mjs';
import { sessionData } from '../owner/ask.mjs';
import { begunTask } from '../push/task.mjs';
import { logEvent } from '../run/events.mjs';
import { mainFolderTask } from '../service/state.mjs';
import { git } from '../shell.mjs';
import { currentBranch } from '../solo/guard.mjs';
import { checksConfigHash, logHeader, sha256, writeRecord } from './record.mjs';

const USAGE = 'checks <issue>';

function taskOf({ root, stateDir }, issue) {
  const begun = begunTask(root, issue);
  if (begun) return begun;
  const alone = stateDir ? mainFolderTask(stateDir) : null;
  return alone?.issue === issue ? { branch: alone.branch, worktree: root } : null;
}

function taskRefusal(issue, task) {
  if (!task) return `Issue ${issue} has no begin event in the run journals: begin it first.`;
  const { branch, worktree } = task;
  if (!existsSync(worktree)) return `The worktree ${worktree} of issue ${issue} does not exist.`;
  const current = currentBranch(worktree);
  if (current !== branch) return `The worktree ${worktree} is on ${current || 'a detached HEAD'}, not on the task's branch ${branch}.`;
  if (!cleanTree(worktree)) return `The worktree ${worktree} has uncommitted changes: commit them and run checks again (ignored files do not count).`;
  return null;
}

const headOf = (worktree) => ({ commit: git(['rev-parse', 'HEAD'], worktree), tree: git(['rev-parse', 'HEAD^{tree}'], worktree) });

const changedPaths = (worktree) => git(['diff', '--name-only', 'origin/main...HEAD'], worktree).split('\n').map((line) => line.trim()).filter(Boolean);

function unchanged(worktree, head) {
  if (!cleanTree(worktree)) return false;
  const now = headOf(worktree);
  return now.commit === head.commit && now.tree === head.tree;
}

export async function checksStep(context, [number, ...rest]) {
  if (!/^[1-9]\d*$/.test(number ?? '') || rest.length > 0) return { ok: false, reason: `Name the issue by its number: ${USAGE}.` };
  const issue = Number(number);
  const task = taskOf(context, issue);
  const refusal = taskRefusal(issue, task);
  if (refusal) return { ok: false, reason: refusal };
  const { branch, worktree } = task;
  const head = headOf(worktree);
  const log = logPath(worktree, `checks-${issue}-${shortHead(worktree)}.log`);
  const { failures, timedOut, results } = runChecks(readyChecks(worktree, changedPaths(worktree)), log, { header: logHeader({ issue, worktree, ...head }), history: historyOf(worktree) });
  if (!unchanged(worktree, head)) return { ok: false, reason: `The worktree ${worktree} changed while the checks ran, so no record was written. The output is in ${log}. Commit or drop the change and run checks again.` };
  const checks = results.map((result) => ({ ...result, log }));
  writeRecord(context.root, { issue, worktree, branch, ...head, configHash: checksConfigHash(), log, logSha256: sha256(readFileSync(log, 'utf8')), checks, writtenAt: new Date().toISOString() });
  const result = failures.length === 0 ? 'pass' : 'fail';
  logEvent(context.root, 'checks', { issue, tree: head.tree, commit: head.commit, result, ...(failures.length > 0 ? { failed: failures } : {}), log, ...sessionData() });
  if (failures.length > 0) {
    const named = failures.map((name) => (timedOut.includes(name) ? `${name} (timed out)` : name)).join(', ');
    return { ok: false, reason: `Failed on the worktree head: ${named}. The output is in ${log}. Fix on the branch, commit and run checks again.`, timedOut, ...head, checks };
  }
  return { ok: true, ...head, log, checks };
}
