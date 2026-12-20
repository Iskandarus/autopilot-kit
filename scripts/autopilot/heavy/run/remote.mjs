// The one choice between a remote and a local run of the heavy checks of a gate, by `checks.runOn`: `local` runs them all here, `cloud` all remotely and ends at the first with no verdict, and `hybrid` keeps those marked `local` here and chooses for each other one at its turn, until the cloud gives no verdict on one, which runs here with every one after it.

import { appendFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { config, projectName, runOn } from '../../config/active.mjs';
import { becauseOf, changedFiles, tellGate } from '../../checks/changes.mjs';
import { providerOf } from '../../checks/remote/providers.mjs';
import { runRemote, watchSignals } from '../../checks/remote/remote.mjs';
import { withoutEntrypointMark } from '../../checks/remote/verdict.mjs';
import { commandLine } from '../../checks/run.mjs';
import { cleanHeadTree } from '../../checks/reuse.mjs';
import { cloudOf, joinSooner, noRoomText, standingRefusal } from '../../resources/cloud/choice.mjs';
import { cloudRequest } from '../../resources/cloud/place.mjs';
import { finishedRuns } from '../../resources/history/runs.mjs';
import { openQueue } from '../../resources/queue.mjs';
import { git } from '../../shell.mjs';
import { timesOf } from '../history/kinds.mjs';
import { cpuRequest, noPlaceFor, parentAmong } from './places.mjs';
import { runSideBySide } from './side.mjs';

const SKIPPED = "the worktree is not clean, or its tree is not the pull request head's";
const MINUTE_MS = 60 * 1000;
const VERDICTS = ['pass', 'fail', 'timedOut'];

const forRunner = ({ name, command, args, ownTemp, cwd, timeoutMs }, root) => ({ name, run: [command, ...args], ownTemp, folder: relative(root, cwd).split(sep).join('/'), limitMs: timeoutMs });

/** The choice of a gate that checks the commit `sha` itself: null in the mode `local`, else `{ commit, fallsBack, word }`, `fallsBack` saying whether a check may run here, by a choice or with no verdict, and `word` the `{ to, why }` of the model or null. */
export const commitChoice = (sha, word = null) => (runOn() === 'local' ? null : { commit: sha, fallsBack: runOn() === 'hybrid', word });

/** The choice of `ready` for `pull` in `folder`: that of its commit for a clean worktree at the pull request's tree, else with `skipped`, the reason, in place of the commit. */
export function readyChoice(folder, pull, word = null) {
  if (runOn() === 'local') return null;
  if (cleanHeadTree(folder, pull) === null) return { skipped: SKIPPED, because: becauseOf(changedFiles(folder)), fallsBack: runOn() === 'hybrid' };
  return commitChoice(git(['rev-parse', 'HEAD'], folder), word);
}

/** Tells the gate's log and standard error that nothing goes to the cloud, unless every one of `checks` was to run here anyway. */
function tellSkipped(checks, { because, fallsBack }, log) {
  if (checks.every((check) => check.local)) return;
  const consequence = fallsBack ? 'every heavy check runs on this machine' : 'checks.runOn is "cloud", so no heavy check runs';
  tellGate(log, `(nothing goes to the cloud, as ${because}; ${consequence})`);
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

function mayStillRun({ taskLeft, taskMayHaveStarted, startedBy }) {
  const named = [taskLeft, taskMayHaveStarted ? providerOf(config().remote).lostStart(startedBy) : null].filter(Boolean);
  return named.length > 0 ? ` A task may still run in the cloud: ${named.join(', ')}.` : '';
}

/** Ends the heavy part on `check`, which the cloud alone was to run and gave no verdict on: noted in `summary` and `log`, and answered as a refusal. */
function noVerdictOn(check, answer, { summary, log }) {
  const reason = String(answer.reason);
  summary.noVerdict = { check, reason, ...leftOf(answer) };
  appendFileSync(log, `(the remote run of ${check} gave no verdict: ${reason}; checks.runOn is "cloud", so it does not run here)\n\n`);
  return `The cloud gave no verdict on ${check}: ${withoutEntrypointMark(reason).replace(/\.$/, '')}. checks.runOn is "cloud", so nothing ran on this machine.${mayStillRun(answer)}`;
}

const stoppedWhile = (stopped) => ({ failures: [], timedOut: [], runs: [], stopped });

/** Notes in `summary` a check marked local that passed here, as `ran` says, in more than the project's limit of a run here. */
function noteOverLimit(summary, check, ran) {
  const limit = config().checks.localLimitMinutes;
  const ms = ran.row?.durationMs;
  if (!limit || ran.failed || !(ms > limit * MINUTE_MS)) return;
  summary.overLocalLimit = [...(summary.overLocalLimit ?? []), { check: check.name, minutes: Math.round(ms / MINUTE_MS) }];
}

const localLimitMs = () => (config().checks.localLimitMinutes ? config().checks.localLimitMinutes * MINUTE_MS : null);

/**
 * The chooser of a gate in `hybrid`: called with a check at its turn it joins the queue the check goes to and answers `{ to, why?, limit, place?, joined?, leave() }` for its step, or `{ later: true }` for one that is to go here while the gate already runs one here (`hereTaken`).
 * `why` is the reason of the model's `word`; `limit` is the one of a run here the gate chose itself, at which it ends when there is a cloud to go to then. A choice there was is told in `summary.chosen`.
 */
function chooserOf({ word, summary, history, cloud, joinsParent }) {
  return (check, { hereTaken = false } = {}) => {
    const { queue = openQueue(), ...fields } = cloud(check);
    const { size = null, hideNames } = cloudOf(config().remote, projectName()) ?? {};
    const shown = (text) => (hideNames ? hideNames(text) : text);
    const tell = ({ to, reason }) => {
      summary.chosen = [...(summary.chosen ?? []), { check: check.name, machine: to === 'here' ? queue.machine : shown(size?.machine ?? 'the cloud'), reason: shown(reason) }];
    };
    const goes = (to, joined, extra = {}) => ({ to, why: word?.why, limit: null, joined, place: { queue, ...fields, joined }, leave() {}, ...extra });
    if (!size && word?.to !== 'here') {
      if (word) tell({ to: 'cloud', reason: word.why });
      return goes('cloud', null);
    }
    const limitMs = localLimitMs();
    const limited = Boolean(limitMs) && !word;
    const minutesHere = limited ? Math.min(fields.minutes, limitMs / MINUTE_MS) : fields.minutes;
    const refusalIn = (lines, now) => standingRefusal(lines, size.machine, now);
    let choice;
    try {
      const now = queue.now();
      const lines = finishedRuns(queue.dir, queue.now);
      const refusal = size && refusalIn(lines, now);
      const times = timesOf(history?.runsOf(check, lines) ?? [], { machine: size?.machine, limitMs, now });
      choice = joinSooner(queue, { size, word, refusal, times, limitMs }, { requests: { cloud: size && cloudRequest(size, fields), here: cpuRequest({ ...fields, minutes: minutesHere }) }, parentIn: parentAmong, joinsParent, hereTaken });
    } catch (error) {
      if (word) tell({ to: word.to, reason: word.why });
      return goes(word?.to ?? 'cloud', () => Promise.reject(error));
    }
    if (choice.later) return { later: true };
    if (choice.told) tell(choice);
    const { place } = choice;
    return goes(choice.to, place && (({ signal }) => queue.wait(place.key, { signal })), {
      limit: limited ? {
        ms: limitMs,
        minutes: fields.minutes,
        sleep: queue.sleep,
        staysAs() {
          const [fallen] = summary.fellBack;
          if (fallen) return `the cloud gave no verdict on ${fallen.check}`;
          const refused = refusalIn(finishedRuns(queue.dir, queue.now), queue.now());
          return refused && shown(noRoomText(size.machine, refused));
        },
      } : null,
      leave() {
        if (place) queue.leave(place.key);
      },
    });
  };
}

/** Sends `check` to the cloud into `log`, in the place `goes` chose for it when given, telling `onPlace` once its place is held: `{ ran }`, `{ fellBack: true }` when it is to run here, `{ stopped }` saying what it did when `signal` ended it, or `{ refused }`. */
export async function remoteStep(check, { commit, fallsBack, summary, root, history, cloud, clock }, { log, signal, onPlace = null, goes = null }) {
  const { name } = check;
  const place = goes?.place ?? cloud(check);
  let left = true;
  const held = () => {
    left = false;
    onPlace?.();
  };
  const answer = await runRemote({ check: forRunner(check, root), commit }, { root, log, place, onPlace: held, history, now: clock.now, sleep: clock.sleep, signal, why: goes?.why });
  if (left) goes?.leave();
  const verdict = VERDICTS.includes(answer.result);
  if (verdict) summary.ran.push(name);
  if (verdict || signal.aborted) noteLeft(summary, name, answer);
  if (signal.aborted) return { stopped: answer.waiting ? 'waited for a place in the cloud' : 'ran remotely' };
  if (answer.waiting) return { refused: { refusal: noPlaceFor(place.agent, name, answer.reason), why: answer.reason } };
  if (verdict) return { ran: remoteRun(check, answer) };
  if (!fallsBack) return { refused: { refusal: noVerdictOn(name, answer, { summary, log }) } };
  summary.fellBack.push({ check: name, reason: answer.reason, ...leftOf(answer) });
  appendFileSync(log, `(the remote run of ${name} gave no verdict: ${answer.reason}; it runs here)\n\n`);
  return { fellBack: true };
}

/** Runs `check` here through `local`, into `log`, in the place and under the limit `goes` chose for it when given: `{ ran }`, `{ stopped }` saying what it did when `signal` ended it, `{ moves: true }` when it was ended at that limit and is to go to the cloud, or `{ refused }` when the queue gave it no place. */
export async function localStep(check, { local, summary }, { signal, fellBack, log, goes = null }) {
  const ran = await local(check, signal, { fellBack, log, goes });
  if (ran.refusal) goes?.leave();
  if (signal?.aborted) return { stopped: ran.refusal ? 'waited for a place' : 'ran locally' };
  if (ran.refusal) return { refused: ran };
  if (ran.overrun) {
    appendFileSync(log, `(${check.name} outlived the limit of a run on this computer; it goes to the cloud)\n\n`);
    return { moves: true };
  }
  if (summary && check.local) noteOverLimit(summary, check, ran);
  return { ran };
}

async function runInOrder(checks, { log, signal, toEnd, ...gate }) {
  const ended = { failures: [], timedOut: [], runs: [] };
  let fellBack = false;
  for (const check of checks) {
    const { name } = check;
    let step = null;
    if (gate.commit && !fellBack && !check.local) {
      const goes = gate.choose?.(check) ?? null;
      if (goes?.to === 'here') step = await localStep(check, gate, { log, signal, fellBack, goes });
      if (!step || step.moves) step = await remoteStep(check, gate, { log, signal, goes: step ? null : goes });
      fellBack ||= step.fellBack === true;
    }
    if (!step || step.fellBack) step = await localStep(check, gate, { log, signal, fellBack });
    if (step.stopped) return stoppedWhile(`${name} ${step.stopped}`);
    if (step.refused) return { ...step.refused, runs: ended.runs };
    const { ran } = step;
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
 * Runs `checks` one after another into `log`, stopping at the first that fails, or with `toEnd` running them all; with a commit and `checks.cloudAtOnce` above 1 side by side as `runSideBySide` says.
 * With a `choice` that holds a commit each but those marked `local` goes through the runner, in the queue place `cloud(check)` names, or when the choice `fallsBack` where `chooserOf` sends it, until one gives no verdict (`refused`): when the choice `fallsBack`, `local(check, signal, { fellBack, log, goes })` then runs it and every one after it, else the part ends there with nothing run here; a signal ends the whole part, whatever the running check answers, and one that comes as the last check ends does too.
 * A remote run writes its run lines in `history`. Answers `{ failures, timedOut, runs, stopped?, remote?, overLocalLimit? }`, the last naming as `{ check, minutes }` each check marked local that passed here past the project's limit of a run here, `runs` holding what each check answered in order and `stopped` saying what ran when the signal came, or `{ refusal, why?, runs }` when `local` refuses, the place in the cloud was given up while it waited, or there is no verdict to fall back from; `remote` is `{ ran, fellBack, chosen?, left?, noVerdict? }`, `chosen` naming as `{ check, machine, reason }` where each check went that had a choice, or `{ skipped }` when a choice that falls back is one.
 */
export async function runHeavyChecks(checks, { choice, root, log, history = null, local, cloud, joinsParent = false, clock = {}, toEnd = false }) {
  if (!choice) return runInOrder(checks, { log, local, toEnd });
  const { commit, skipped, fallsBack, word = null } = choice;
  if (skipped) tellSkipped(checks, choice, log);
  if (skipped && fallsBack) {
    const here = { summary: {} };
    const ended = await runInOrder(checks, { log, local, toEnd, ...here });
    return { ...ended, remote: { skipped }, ...(here.summary.overLocalLimit ? { overLocalLimit: here.summary.overLocalLimit } : {}) };
  }
  const summary = { ran: [], fellBack: [] };
  if (skipped) return { refusal: noVerdictOn(checks[0].name, { reason: skipped }, { summary, log }), runs: [], remote: summary };
  const watch = watchSignals(clock.signals);
  try {
    const choose = fallsBack ? chooserOf({ word, summary, history, cloud, joinsParent }) : null;
    const gate = { commit, fallsBack, summary, root, history, local, cloud, clock, choose };
    const atOnce = config().checks.cloudAtOnce ?? 1;
    const along = { log, signal: watch.signal, toEnd };
    const result = await (atOnce > 1 ? runSideBySide(checks, { ...along, atOnce, gate, remoteStep, localStep }) : runInOrder(checks, { ...gate, ...along }));
    const { overLocalLimit, ...remote } = summary;
    return { ...await lastLook(watch.signal, result), remote, ...(overLocalLimit ? { overLocalLimit } : {}) };
  } finally {
    watch.dispose();
  }
}
