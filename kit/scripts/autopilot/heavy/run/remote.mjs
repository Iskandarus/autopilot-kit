// The choice between a remote and a local run of the heavy checks of a gate: each heavy check goes to the remote runner while it gives a verdict, and the first that gives none, and every one after it, runs locally.

import { appendFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { config } from '../../config/active.mjs';
import { runRemote, watchSignals } from '../../checks/remote/remote.mjs';
import { cleanHeadTree } from '../../checks/reuse.mjs';
import { git } from '../../shell.mjs';

const VERDICTS = ['pass', 'fail', 'timedOut'];

const forRunner = ({ name, command, args, cwd, timeoutMs }, root) => ({ name, run: [command, ...args], folder: relative(root, cwd).split(sep).join('/'), limitMs: timeoutMs });

/** The commit `baseline` sends to the remote runner: `{ commit }` when the project names a runner, else null. */
export const baselineChoice = (sha) => (config().remote ? { commit: sha } : null);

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

async function runInOrder(checks, { commit, summary, root, log, local, clock, signal }) {
  let remotely = Boolean(commit);
  for (const check of checks) {
    const { name } = check;
    if (remotely) {
      const answer = await runRemote({ check: forRunner(check, root), commit }, { root, log, now: clock.now, sleep: clock.sleep, signal });
      const verdict = VERDICTS.includes(answer.result);
      if (verdict) summary.ran.push(name);
      if (verdict || signal.aborted) noteLeft(summary, name, answer);
      if (signal.aborted) return { failures: [], timedOut: [], stopped: `${name} ran remotely` };
      if (answer.result === 'pass') continue;
      if (verdict) return { failures: [name], timedOut: answer.result === 'timedOut' ? [name] : [] };
      summary.fellBack.push({ check: name, reason: answer.reason, ...leftOf(answer) });
      appendFileSync(log, `(the remote run of ${name} gave no verdict: ${answer.reason}; it runs here)\n\n`);
      remotely = false;
    }
    const ran = await local(check, signal);
    if (signal?.aborted) return { failures: [], timedOut: [], stopped: ran.refusal ? `${name} waited for a place` : `${name} ran locally` };
    if (ran.refusal) return ran;
    if (ran.failed) return { failures: [name], timedOut: ran.timedOut ? [name] : [] };
  }
  return { failures: [], timedOut: [] };
}

/**
 * Runs `checks` one after another into `log`, stopping at the first that fails.
 * With a `choice` that holds a commit each goes through the runner until one gives no verdict (`refused`), which `local(check, signal)` then runs, and every one after it; a signal then ends the whole part, whatever the running check answers.
 * Answers `{ failures, timedOut, stopped?, remote? }`, `stopped` saying what ran when the signal came, or what `local` answers when it refuses; `remote` is `{ ran, fellBack, left? }`, or `{ skipped }` when the choice is one.
 */
export async function runHeavyChecks(checks, { choice, root, log, local, clock = {} }) {
  const commit = choice?.commit;
  if (!commit) return { ...await runInOrder(checks, { local }), ...(choice ? { remote: { skipped: choice.skipped } } : {}) };
  const summary = { ran: [], fellBack: [] };
  const watch = watchSignals(clock.signals);
  try {
    return { ...await runInOrder(checks, { commit, summary, root, log, local, clock, signal: watch.signal }), remote: summary };
  } finally {
    watch.dispose();
  }
}
