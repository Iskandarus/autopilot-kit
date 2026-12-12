// The choice between a remote and a local run of the heavy checks of a gate: each heavy check goes to the remote runner while it gives a verdict, and the first that gives none, and every one after it, runs locally.

import { appendFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { config } from '../../config/active.mjs';
import { runRemote } from '../../checks/remote/remote.mjs';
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

function fallback(check, answer) {
  const { reason, taskMayHaveStarted, startedBy, taskLeft } = answer;
  return { check, reason, ...(taskMayHaveStarted ? { taskMayHaveStarted: true, startedBy } : {}), ...(taskLeft ? { taskLeft } : {}) };
}

const ended = (name, answer, summary) => ({ failures: [name], timedOut: answer.result === 'timedOut' ? [name] : [], remote: summary });

/**
 * Runs `checks` one after another into `log`, stopping at the first that fails.
 * With a `choice` that holds a commit each goes through the runner until one gives no verdict (`refused`), which `local(check)` then runs, and every one after it.
 * A refused run a signal stopped ends the gate as a failure with `stopped: true` and starts nothing more.
 * Answers `{ failures, timedOut, remote? }`, or what `local` answers when it refuses; `remote` is `{ ran, fellBack }`, or `{ skipped }` when the choice is one.
 */
export async function runHeavyChecks(checks, { choice, root, log, local, clock = {} }) {
  const summary = choice ? (choice.commit ? { ran: [], fellBack: [] } : { skipped: choice.skipped }) : undefined;
  const withSummary = (fields) => (summary ? { ...fields, remote: summary } : fields);
  let remotely = Boolean(choice?.commit);
  for (const check of checks) {
    if (remotely) {
      const answer = await runRemote({ check: forRunner(check, root), commit: choice.commit }, { root, log, ...clock });
      if (VERDICTS.includes(answer.result)) {
        summary.ran.push(check.name);
        if (answer.result === 'pass') continue;
        return ended(check.name, answer, summary);
      }
      if (answer.stopped === true) return { ...ended(check.name, answer, summary), stopped: true };
      summary.fellBack.push(fallback(check.name, answer));
      appendFileSync(log, `(the remote run of ${check.name} gave no verdict: ${answer.reason}; it runs here)\n\n`);
      remotely = false;
    }
    const ran = await local(check);
    if (ran.refusal) return withSummary(ran);
    if (ran.failed) return withSummary({ failures: [check.name], timedOut: ran.timedOut ? [check.name] : [] });
  }
  return withSummary({ failures: [], timedOut: [] });
}
