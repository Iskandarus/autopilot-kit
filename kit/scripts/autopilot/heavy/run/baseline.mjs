// The checks of baseline on main: all in order and locally without a remote section, else the cheap ones locally first and the heavy ones remotely, those that get no verdict locally in one cpu place.

import { runOneAsync } from '../../checks/run.mjs';
import { config, projectName } from '../../config/active.mjs';
import { baselineChecks, claimMinutes, runChecks, runGate } from '../../gates.mjs';
import { openQueue } from '../../resources/queue.mjs';
import { historyOf } from '../history/store.mjs';
import { heldByParent, takePlace } from './places.mjs';
import { baselineChoice, runHeavyChecks } from './remote.mjs';

const SHORT_SHA = 7;

function placeOf(sha, minutes) {
  return {
    resource: 'cpu',
    exclusive: true,
    holder: process.env.AUTOPILOT_RESOURCES_HOLDER || projectName(),
    agent: 'baseline',
    project: projectName(),
    what: `baseline ${sha.slice(0, SHORT_SHA)}: the checks the remote run gave no verdict on`,
    minutes,
    pid: process.pid,
  };
}

/** The local run of the heavy checks that need one: its place is taken at the first, claimed for all that are left, and not taken when a parent process holds one. */
function localRuns(context, sha, heavy, { log, history }) {
  let taken = null;
  const run = async (check, signal) => {
    if (!taken) {
      try {
        const queue = context.queue ?? openQueue();
        const minutes = heavy.slice(heavy.indexOf(check)).reduce((sum, each) => sum + claimMinutes(each, { history }), 0);
        taken = { place: heldByParent(queue) ? null : await takePlace(queue, placeOf(sha, minutes), { signal }) };
      } catch (error) {
        taken = { refusal: `The processor queue gave baseline no place for ${check.name}: ${error.message}. Call baseline again.` };
      }
    }
    return taken.refusal ? taken : runOneAsync(check, log, { history, signal });
  };
  return { run, end: (outcome) => taken?.place?.end(outcome) };
}

/** Runs the baseline checks of the main folder into `log`; answers `{ failures, timedOut, remote? }`, those with `stopped` when a signal ended it, or `{ refusal }` when no place was given. */
export async function runBaselineChecks(context, sha, log) {
  const { root } = context;
  const history = historyOf(root);
  const checks = baselineChecks(root);
  if (!config().remote) return runGate(checks, log, { history });
  const remote = { ran: [], fellBack: [] };
  const cheap = runChecks(checks.filter(({ cheap: isCheap }) => isCheap), log, { history });
  const heavy = checks.filter(({ cheap: isCheap }) => !isCheap);
  if (cheap.failures.length > 0 || heavy.length === 0) return { failures: cheap.failures, timedOut: cheap.timedOut, remote };
  const local = localRuns(context, sha, heavy, { log, history });
  let outcome = 'failed';
  try {
    const result = await runHeavyChecks(heavy, { choice: baselineChoice(sha), root, log, local: local.run, clock: context.remoteClock });
    if (result.stopped) outcome = 'stopped';
    else if (!result.refusal && result.failures.length === 0) outcome = 'done';
    return result;
  } finally {
    await local.end(outcome);
  }
}
