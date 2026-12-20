// The checks of baseline on main: all in order and locally without a remote section, else the cheap ones first and then the heavy ones where `checks.runOn` and the mark of each send them, a local one in a cpu place of its own, exclusive, short or shared as it is marked, and those after a remote run with no verdict in one place.

import { runOneAsync } from '../../checks/run.mjs';
import { config } from '../../config/active.mjs';
import { baselineChecks, claimMinutes, runChecks, runGate } from '../../gates.mjs';
import { openQueue } from '../../resources/queue.mjs';
import { historyOf } from '../history/store.mjs';
import { cpuPlace, noPlaceFor, parentPlace, placeFields, runFields, runWithin, sharedPlace, takePlace } from './places.mjs';
import { commitChoice, runHeavyChecks } from './remote.mjs';
import { runShort } from './short.mjs';

const SHORT_SHA = 7;

const named = (sha, what, minutes) => ({ step: 'baseline', what: `baseline ${sha.slice(0, SHORT_SHA)}: ${what}`, minutes });

/** The local run of the heavy checks that need one, in a place of its own; after a fallback in one place claimed for all that are left, which `end(outcome)` gives back. No place is taken when a parent process holds one. */
function localRuns(context, sha, heavy, { log, history }) {
  let rest = null;
  const placeFor = async (checks, what, signal, kind = cpuPlace, joined = null) => {
    try {
      const queue = context.queue ?? openQueue();
      const minutes = checks.reduce((sum, each) => sum + claimMinutes(each, { history }), 0);
      const parent = joined ? null : parentPlace(queue);
      return parent ? { place: null, parent } : { place: await takePlace(queue, kind(named(sha, what, minutes)), { signal, joined }) };
    } catch (error) {
      return { refusal: noPlaceFor('baseline', checks[0].name, error.message) };
    }
  };
  const shortQueue = (check) => {
    try {
      const queue = context.queue ?? openQueue();
      return { queue: parentPlace(queue) ? null : queue };
    } catch (error) {
      return { refusal: noPlaceFor('baseline', check.name, error.message) };
    }
  };
  const run = async (check, signal, { fellBack, log: own = log, goes = null }) => {
    const runHere = (place) => runOneAsync(check, own, { history, signal, place, capMs: goes?.capMs, why: goes?.why });
    if (fellBack) {
      rest ??= await placeFor(heavy.slice(heavy.indexOf(check)), 'the checks the remote run gave no verdict on', signal);
      return rest.refusal ? rest : runHere(rest.place ?? rest.parent);
    }
    const inPlace = async (kind) => {
      const own = await placeFor([check], check.name, signal, kind, goes?.joined);
      return own.refusal ? own : runWithin(own.place, () => runHere(own.place ?? own.parent), signal);
    };
    const exclusive = () => inPlace(cpuPlace);
    if (check.shared) return inPlace(sharedPlace);
    const short = check.short ? shortQueue(check) : { queue: null };
    if (short.refusal || !short.queue) return short.refusal ? short : exclusive();
    const minutes = claimMinutes(check, { history });
    return runShort(short.queue, named(sha, check.name, minutes), check, { log: own, history, signal, exclusive });
  };
  return { run, end: (outcome) => rest?.place?.end(outcome) };
}

/** Runs the baseline checks of the main folder into `log`, the heavy ones where the `word` of the model sends them when it gave one; answers `{ failures, timedOut, remote? }`, those with `stopped` when a signal ended it, or `{ refusal }` when no place was given or the cloud alone was to run a check and gave no verdict. */
export async function runBaselineChecks(context, sha, log, word = null) {
  const { root } = context;
  const history = historyOf(root, { dir: context.queue?.dir, commit: sha, fields: runFields('baseline') });
  const checks = baselineChecks(root);
  if (!config().remote) return runGate(checks, log, { history });
  const choice = commitChoice(sha, word);
  const withRemote = choice ? { remote: { ran: [], fellBack: [] } } : {};
  const cheap = runChecks(checks.filter(({ cheap: isCheap }) => isCheap), log, { history });
  const heavy = checks.filter(({ cheap: isCheap }) => !isCheap);
  if (cheap.failures.length > 0 || heavy.length === 0) return { failures: cheap.failures, timedOut: cheap.timedOut, ...withRemote };
  const local = localRuns(context, sha, heavy, { log, history });
  const cloud = (check) => ({ queue: context.queue, ...placeFields(named(sha, check.name, claimMinutes(check, { history }))) });
  let outcome = 'failed';
  try {
    const result = await runHeavyChecks(heavy, { choice, root, log, history, local: local.run, cloud, joinsParent: true, clock: context.remoteClock });
    if (result.stopped) outcome = 'stopped';
    else if (!result.refusal && result.failures.length === 0) outcome = 'done';
    return result;
  } finally {
    await local.end(outcome);
  }
}
