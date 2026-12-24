// The checks step: runs ready's checks in a task's clean worktree, the heavy ones where ready runs them, and records the run, so ready can skip the checks that passed on the same tree.

import { existsSync, readFileSync } from 'node:fs';
import { logPath, readyChecks, runChecks, shortHead } from '../gates.mjs';
import { historyOf } from '../heavy/history/store.mjs';
import { runFields } from '../heavy/run/places.mjs';
import { commitChoice } from '../heavy/run/remote.mjs';
import { sessionData } from '../owner/ask.mjs';
import { splitWord } from '../owner/flags.mjs';
import { runHeavy } from '../owner/heavy.mjs';
import { begunTask } from '../push/task.mjs';
import { logEvent, logOwnerEvent } from '../run/events.mjs';
import { mainFolderTask, tryRead } from '../service/state.mjs';
import { git, must } from '../shell.mjs';
import { currentBranch } from '../solo/guard.mjs';
import { changedFiles, namedFiles, tellGate } from './changes.mjs';
import { changedPathsArgs, diffEnvironment, pathsOf } from '../task-diff/args.mjs';
import { checksConfigHash, logHeader, sha256, writeRecord } from './record.mjs';

const USAGE = 'checks <issue> [--here "<why>" | --cloud "<why>"]';

/** The task begun for `issue` as `{task}`, null when there is none, or `{unread}` when the state that may hold it could not be read. */
export function taskOf({ root, stateDir, stateLock }, issue) {
  const begun = begunTask(root, issue);
  if (begun || !stateDir) return { task: begun };
  const { value: alone, unread } = tryRead(() => mainFolderTask(stateDir, stateLock));
  return { unread, task: alone?.issue === issue ? { branch: alone.branch, worktree: root } : null };
}

function taskRefusal(issue, task) {
  if (!task) return `Issue ${issue} has no begin event in the run journals: begin it first.`;
  const { branch, worktree } = task;
  if (!existsSync(worktree)) return `The worktree ${worktree} of issue ${issue} does not exist.`;
  const current = currentBranch(worktree);
  if (current !== branch) return `The worktree ${worktree} is on ${current || 'a detached HEAD'}, not on the task's branch ${branch}.`;
  if (changedFiles(worktree)?.length !== 0) return `The worktree ${worktree} has uncommitted changes: commit them and run checks again (ignored files do not count).`;
  return null;
}

const headOf = (worktree) => ({ commit: git(['rev-parse', 'HEAD'], worktree), tree: git(['rev-parse', 'HEAD^{tree}'], worktree) });

const changedPaths = (worktree) => pathsOf(must('git', changedPathsArgs('refs/remotes/origin/main...HEAD'), { cwd: worktree, env: diffEnvironment() }));

/** Why the worktree no longer matches `head`: the changed files named, an empty text when only HEAD moved, or null when it does match. */
function movedFrom(worktree, head) {
  const files = changedFiles(worktree);
  const now = headOf(worktree);
  const headMoved = now.commit !== head.commit || now.tree !== head.tree;
  if (files?.length === 0) return headMoved ? '' : null;
  return files === null ? '' : ` (${namedFiles(files)})`;
}

const namesOf = (runs) => runs.map(({ timedOut, row }) => (timedOut ? `${row.name} (timed out)` : row.name)).join(', ');

/** Why a run ended with the checks `notRun` left, as the queue gave none of them a place for the reason `why`: with the checks of `failed` named when some had failed by then. */
function noPlace({ failed, notRun, why, log }) {
  if (failed.length === 0) return `The queue gave checks no place for ${notRun[0].name}: ${why}. Call checks again.`;
  return `Failed on the worktree head: ${namesOf(failed)}. Not run: ${notRun.map(({ name }) => name).join(', ')}, as the queue gave checks no place: ${why}. No record was written. The output is in ${log}. Fix on the branch, commit and run checks again.`;
}

/** Why a run ended with a check the cloud gave no verdict on, with those that had failed by then. */
const noVerdict = ({ failed, refusal, log }) => (failed.length === 0 ? refusal : `${refusal} Failed before it: ${namesOf(failed)}. The output is in ${log}.`);

/** Writes the line about a worktree the quick checks changed, before the first of the `heavy` checks starts. */
function tellOfChanges(worktree, log, heavy) {
  const files = heavy.length > 0 ? changedFiles(worktree) : null;
  if (files?.length > 0) tellGate(log, `(the worktree has changes: ${namedFiles(files)}; the checks go on, but no record of this run will be written)`);
}

/** Runs every check of the plan into `log`, past a failure too: the cheap ones first, then the heavy ones; answers their runs in the order of the plan, or why they did not all end, with `remote` as the choice gives it. */
async function runAll(context, { issue, worktree, commit, log, header, word }) {
  const plan = readyChecks(worktree, changedPaths(worktree));
  const history = historyOf(worktree, { dir: context.queue?.dir, commit, fields: runFields('checks') });
  const cheap = plan.filter((check) => check.cheap);
  const heavy = plan.filter((check) => !check.cheap);
  const first = runChecks(cheap, log, { header, history });
  tellOfChanges(worktree, log, heavy);
  const { refusal, why, stopped, remote, runs, notRun = heavy.slice(runs.length), overLocalLimit } = await runHeavy(context, { step: 'checks', what: `checks ${issue}`, joinsParent: true }, { heavy, root: worktree, log, history, remote: commitChoice(commit, word), toEnd: true });
  const withRemote = { ...(remote ? { remote } : {}), ...(overLocalLimit ? { overLocalLimit } : {}) };
  const failed = () => [...first.runs, ...runs].filter((run) => run.failed);
  if (remote?.noVerdict && refusal) return { reason: noVerdict({ failed: failed(), refusal, log }), ...withRemote };
  if (refusal) return { reason: noPlace({ failed: failed(), notRun, why, log }), ...withRemote };
  if (stopped) return { reason: `checks was stopped by a signal while ${stopped}, and started nothing more, so no record was written. The output is in ${log}. Run checks again.`, ...withRemote };
  const ended = new Map([...cheap.map((check, index) => [check, first.runs[index]]), ...heavy.map((check, index) => [check, runs[index]])]);
  return { runs: plan.map((check) => ended.get(check)), ...withRemote };
}

export async function checksStep(context, args) {
  const { word, rest: [number, ...rest] = [], error } = splitWord(args);
  if (error) return { ok: false, reason: error };
  if (!/^[1-9]\d*$/.test(number ?? '') || rest.length > 0) return { ok: false, reason: `Name the issue by its number: ${USAGE}.` };
  const issue = Number(number);
  const { task, unread } = taskOf(context, issue);
  if (unread) return { ok: false, reason: `Nothing was run: ${unread}. Call checks again.` };
  const refusal = taskRefusal(issue, task);
  if (refusal) return { ok: false, reason: refusal };
  const { branch, worktree } = task;
  const head = headOf(worktree);
  const log = logPath(worktree, `checks-${issue}-${shortHead(worktree)}.log`);
  const { reason, runs, ...remote } = await runAll(context, { issue, worktree, commit: head.commit, log, header: logHeader({ issue, worktree, ...head }), word });
  if (reason) return { ok: false, reason, ...remote };
  const moved = movedFrom(worktree, head);
  if (moved !== null) return { ok: false, reason: `The worktree ${worktree} changed while the checks ran${moved}, so no record was written. The output is in ${log}. Commit or drop the change and run checks again.`, ...remote };
  const checks = runs.map(({ row }) => ({ ...row, log }));
  writeRecord(context.root, { issue, worktree, branch, ...head, configHash: checksConfigHash(), log, logSha256: sha256(readFileSync(log, 'utf8')), checks, writtenAt: new Date().toISOString() });
  const failed = runs.filter((run) => run.failed);
  const failures = failed.map(({ row }) => row.name);
  const result = failures.length === 0 ? 'pass' : 'fail';
  logOwnerEvent(() => logEvent(context.root, 'checks', { issue, tree: head.tree, commit: head.commit, result, ...(failures.length > 0 ? { failed: failures } : {}), log, ...sessionData() }), `checks event of issue ${issue}`, 'The record of the run is kept all the same; the figures of the run miss it.');
  if (failures.length > 0) {
    return { ok: false, reason: `Failed on the worktree head: ${namesOf(failed)}. The output is in ${log}. Fix on the branch, commit and run checks again.`, timedOut: failed.filter(({ timedOut }) => timedOut).map(({ row }) => row.name), ...head, checks, ...remote };
  }
  return { ok: true, ...head, log, checks, ...remote };
}
