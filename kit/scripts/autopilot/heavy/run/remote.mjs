// The choice between a remote and a local run of the heavy checks of a gate: each heavy check goes to the remote runner while it gives a verdict, and the first that gives none, and every one after it, runs locally.

import { appendFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { config } from '../../config/active.mjs';
import { runRemote, watchSignals } from '../../checks/remote/remote.mjs';
import { commandLine } from '../../checks/run.mjs';
import { cleanHeadTree } from '../../checks/reuse.mjs';
import { git } from '../../shell.mjs';

const VERDICTS = ['pass', 'fail', 'timedOut'];

const forRunner = ({ name, command, args, cwd, timeoutMs }, root) => ({ name, run: [command, ...args], folder: relative(root, cwd).split(sep).join('/'), limitMs: timeoutMs });

/** The choice of a gate that checks the commit `sha` itself: `{ commit }` when the project names a runner, else null. */
export const commitChoice = (sha) => (config().remote ? { commit: sha } : null);

/** The choice of `ready` for `pull` in `folder`: null without a runner, `{ commit }` for a clean worktree at the pull request's tree, else `{ skipped }`. */
export function readyChoice(folder, pull) {
  if (!config().remote) return null;
  if (cleanHeadTree(folder, pull) === null) return { skipped: "the worktree is not clean, or its tree is not the pull request head's" };
  return { commit: git(['rev-parse', 'HEAD'], folder) };
}

const leftOf = ({ taskLeft, taskMayHaveStarted, startedBy }) => ({ ...(taskMayHaveStarted ? { taskMayHaveStarted: true, startedBy } : {}), ...(taskLeft ? { taskLeft } : {}) });

function noteLeft(summary, check, answer) {
  const left = leftOf(answer);
  if (Object.keys(left).length > 0) summary.left = [...(summary.left ?? []), { check, ...left }];
}

const remoteRun = (check, { result, exitCode, seconds }) => ({
  failed: result !== 'pass',
  timedOut: result === 'timedOut',
  row: { name: check.name, command: commandLine(check), exitCode, durationMs: seconds * 1000, ...(result === 'timedOut' ? { timedOut: true } : {}), remote: true },
});

const stoppedWhile = (stopped) => ({ failures: [], timedOut: [], runs: [], stopped });

async function runInOrder(checks, { commit, summary, root, log, local, clock, signal, toEnd }) {
  const ended = { failures: [], timedOut: [], runs: [] };
  let remotely = Boolean(commit);
  for (const check of checks) {
    const { name } = check;
    let ran = null;
    if (remotely) {
      const answer = await runRemote({ check: forRunner(check, root), commit }, { root, log, now: clock.now, sleep: clock.sleep, signal });
      const verdict = VERDICTS.includes(answer.result);
      if (verdict) summary.ran.push(name);
      if (verdict || signal.aborted) noteLeft(summary, name, answer);
      if (signal.aborted) return stoppedWhile(`${name} ran remotely`);
      if (verdict) {
        ran = remoteRun(check, answer);
      } else {
        summary.fellBack.push({ check: name, reason: answer.reason, ...leftOf(answer) });
        appendFileSync(log, `(the remote run of ${name} gave no verdict: ${answer.reason}; it runs here)\n\n`);
        remotely = false;
      }
    }
    if (!ran) {
      ran = await local(check, signal);
      if (signal?.aborted) return stoppedWhile(ran.refusal ? `${name} waited for a place` : `${name} ran locally`);
      if (ran.refusal) return { ...ran, runs: ended.runs };
    }
    ended.runs.push(ran);
    if (ran.failed) ended.failures.push(name);
    if (ran.timedOut) ended.timedOut.push(name);
    if (ran.failed && !toEnd) break;
  }
  return ended;
}

const turnOfLoop = () => new Promise((resolve) => setImmediate(resolve));

/** `result`, or a stop when a signal has come by now; two turns, as the first may end before the loop polls for a signal not yet delivered. */
async function lastLook(signal, result) {
  await turnOfLoop();
  await turnOfLoop();
  return signal.aborted && !result.stopped ? stoppedWhile('the heavy checks ended') : result;
}

/**
 * Runs `checks` one after another into `log`, stopping at the first that fails, or with `toEnd` running them all.
 * With a `choice` that holds a commit each goes through the runner until one gives no verdict (`refused`), which `local(check, signal)` then runs, and every one after it; a signal then ends the whole part, whatever the running check answers, and one that comes as the last check ends does too.
 * Answers `{ failures, timedOut, runs, stopped?, remote? }`, `runs` holding what each check answered in order and `stopped` saying what ran when the signal came, or what `local` answers when it refuses, with the `runs` before it; `remote` is `{ ran, fellBack, left? }`, or `{ skipped }` when the choice is one.
 */
export async function runHeavyChecks(checks, { choice, root, log, local, clock = {}, toEnd = false }) {
  const commit = choice?.commit;
  if (!commit) return { ...await runInOrder(checks, { local, toEnd }), ...(choice ? { remote: { skipped: choice.skipped } } : {}) };
  const summary = { ran: [], fellBack: [] };
  const watch = watchSignals(clock.signals);
  try {
    const result = await runInOrder(checks, { commit, summary, root, log, local, clock, signal: watch.signal, toEnd });
    return { ...await lastLook(watch.signal, result), remote: summary };
  } finally {
    watch.dispose();
  }
}
