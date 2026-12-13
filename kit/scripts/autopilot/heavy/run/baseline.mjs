// The checks of baseline on main: all in order and locally without a remote section, else the cheap ones first and then the heavy ones where `checks.runOn` and the mark of each send them, a local one in a cpu place of its own and those after a remote run with no verdict in one place.

import { runOneAsync } from '../../checks/run.mjs';
import { config, projectName } from '../../config/active.mjs';
import { baselineChecks, claimMinutes, runChecks, runGate } from '../../gates.mjs';
import { openQueue } from '../../resources/queue.mjs';
import { historyOf } from '../history/store.mjs';
import { heldByParent, runWithin, takePlace } from './places.mjs';
import { commitChoice, runHeavyChecks } from './remote.mjs';

const SHORT_SHA = 7;

function placeOf(sha, what, minutes) {
  return {
    resource: 'cpu',
    exclusive: true,
    holder: process.env.AUTOPILOT_RESOURCES_HOLDER || projectName(),
    agent: 'baseline',
    project: projectName(),
    what: `baseline ${sha.slice(0, SHORT_SHA)}: ${what}`,
    minutes,
    pid: process.pid,
  };
}

/** The local run of the heavy checks that need one, in a place of its own; after a fallback in one place claimed for all that are left, which `end(outcome)` gives back. No place is taken when a parent process holds one. */
function localRuns(context, sha, heavy, { log, history }) {
  let rest = null;
  const placeFor = async (checks, what, signal) => {
    try {
      const queue = context.queue ?? openQueue();
      const minutes = checks.reduce((sum, each) => sum + claimMinutes(each, { history }), 0);
      return { place: heldByParent(queue) ? null : await takePlace(queue, placeOf(sha, what, minutes), { signal }) };
    } catch (error) {
      return { refusal: `The processor queue gave baseline no place for ${checks[0].name}: ${error.message}. Call baseline again.` };
    }
  };
  const run = async (check, signal, { fellBack }) => {
    const runHere = () => runOneAsync(check, log, { history, signal });
    if (fellBack) {
      rest ??= await placeFor(heavy.slice(heavy.indexOf(check)), 'the checks the remote run gave no verdict on', signal);
      return rest.refusal ? rest : runHere();
    }
    const own = await placeFor([check], check.name, signal);
    return own.refusal ? own : runWithin(own.place, runHere, signal);
  };
  return { run, end: (outcome) => rest?.place?.end(outcome) };
}

/** Runs the baseline checks of the main folder into `log`; answers `{ failures, timedOut, remote? }`, those with `stopped` when a signal ended it, or `{ refusal }` when no place was given or the cloud alone was to run a check and gave no verdict. */
export async function runBaselineChecks(context, sha, log) {
  const { root } = context;
  const history = historyOf(root);
  const checks = baselineChecks(root);
  if (!config().remote) return runGate(checks, log, { history });
  const choice = commitChoice(sha);
  const withRemote = choice ? { remote: { ran: [], fellBack: [] } } : {};
  const cheap = runChecks(checks.filter(({ cheap: isCheap }) => isCheap), log, { history });
  const heavy = checks.filter(({ cheap: isCheap }) => !isCheap);
  if (cheap.failures.length > 0 || heavy.length === 0) return { failures: cheap.failures, timedOut: cheap.timedOut, ...withRemote };
  const local = localRuns(context, sha, heavy, { log, history });
  let outcome = 'failed';
  try {
    const result = await runHeavyChecks(heavy, { choice, root, log, local: local.run, clock: context.remoteClock });
    if (result.stopped) outcome = 'stopped';
    else if (!result.refusal && result.failures.length === 0) outcome = 'done';
    return result;
  } finally {
    await local.end(outcome);
  }
}
