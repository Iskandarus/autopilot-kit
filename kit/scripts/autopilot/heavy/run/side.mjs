// The heavy checks of one gate side by side: up to `checks.cloudAtOnce` in the cloud at once with at most one place of the gate waiting in its queue, those that run here, by their mark, a choice or a fallback, one at a time beside them, each into a log of its own that the gate's log gets in configuration order at the end.

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

/** The log of the check at `index` of the gate whose log is `log`. */
const ownLogOf = (log, index, { name }) => `${log.replace(/\.log$/, '')}-${index + 1}-${name.split(/[^\w.]+/).filter(Boolean).join('-')}.log`;

const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** What ran when a signal came: the checks grouped by what each did, in configuration order. */
function whatRan(entries) {
  const groups = new Map();
  for (const { check, stopped } of entries) if (stopped) groups.set(stopped, [...(groups.get(stopped) ?? []), check.name]);
  return [...groups].map(([what, names]) => `${listed(names)} ${what}`).join('; ') || 'the heavy checks ended';
}

/** Puts the lists of `summary` in the order of `checks`, whatever order the checks ended in. */
function inOrder(summary, checks) {
  const at = (name) => checks.findIndex((check) => check.name === name);
  summary.ran.sort((one, other) => at(one) - at(other));
  for (const list of [summary.fellBack, summary.chosen, summary.left, summary.overLocalLimit]) list?.sort((one, other) => at(one.check) - at(other.check));
}

/** Why the others stop when `entry` ends a gate with no record. */
const noRecordWhy = ({ check, cloud }, { why }) => (cloud && why === undefined ? `the cloud gave no verdict on ${check.name}` : `the queue gave ${check.name} no place`);

/** Runs `checks` with `atOnce` of them in the cloud at once, each into its own log, and answers as `runInOrder` does, `runs` in configuration order and a refusal with `notRun`, the refused check first; a failure stops the others unless `toEnd`, and a refusal or `signal` stops them all. */
export async function runSideBySide(checks, { atOnce, log, signal, toEnd, gate, remoteStep, localStep }) {
  const entries = checks.map((check, index) => ({ check, log: ownLogOf(log, index, check), state: 'pending' }));
  const running = new Set();
  let fellBack = false;
  let halted = false;
  let ending = null;
  let failure = null;
  let waiting = null;
  let here = null;
  let pulse = Promise.withResolvers();
  const nudge = () => pulse.resolve();
  const toCloud = (entry) => !fellBack && !entry.check.local;

  const stopOthers = (why) => {
    halted = true;
    for (const entry of running) {
      entry.stoppedFor = why;
      entry.stop.abort('the gate');
    }
  };

  function settle(entry, step) {
    running.delete(entry);
    if (waiting === entry) waiting = null;
    if (here === entry) here = null;
    entry.state = 'stopped';
    if (step.error) {
      failure ??= step.error;
      stopOthers(`${entry.check.name} broke`);
    } else if (entry.stoppedFor) {
      appendFileSync(entry.log, `(${entry.check.name} was stopped, as ${entry.stoppedFor})\n\n`);
    } else if (step.stopped) {
      entry.stopped = step.stopped;
    } else if (step.fellBack) {
      entry.state = 'pending';
      fellBack = true;
    } else if (step.moves) {
      Object.assign(entry, { state: 'pending', moved: true });
    } else if (step.refused) {
      ending ??= { entry, refused: step.refused };
      stopOthers(noRecordWhy(entry, step.refused));
    } else {
      Object.assign(entry, { state: 'ended', ran: step.ran });
      if (step.ran.failed && !toEnd && !halted) stopOthers(`${entry.check.name} failed`);
    }
    nudge();
  }

  function begin(entry, cloud, goes = null) {
    Object.assign(entry, { state: 'running', cloud, stop: new AbortController() });
    if (!entry.made) writeFileSync(entry.log, '');
    entry.made = true;
    running.add(entry);
    const options = { log: entry.log, signal: AbortSignal.any([signal, entry.stop.signal]) };
    if (cloud) waiting = entry;
    else here = entry;
    const onPlace = () => {
      if (waiting !== entry) return;
      waiting = null;
      nudge();
    };
    const step = cloud ? remoteStep(entry.check, gate, { ...options, onPlace, goes }) : localStep(entry.check, gate, { ...options, fellBack, goes });
    step.then((answer) => settle(entry, answer), (error) => settle(entry, { error }));
  }

  function startWhatCan() {
    if (halted || signal.aborted) return;
    const pending = (cloud) => entries.filter((entry) => entry.state === 'pending' && toCloud(entry) === cloud);
    const [bound] = pending(false);
    if (!here && bound) begin(bound, false);
    for (const entry of pending(true)) {
      if (waiting || [...running].filter(({ cloud }) => cloud).length >= atOnce) break;
      const goes = entry.moved ? null : (gate.choose?.(entry.check, { hereTaken: here !== null }) ?? null);
      if (!goes?.later) begin(entry, goes?.to !== 'here', goes);
    }
  }

  for (;;) {
    pulse = Promise.withResolvers();
    startWhatCan();
    if (running.size === 0) break;
    await pulse.promise;
  }
  for (const entry of entries) if (entry.made) appendFileSync(log, readFileSync(entry.log));
  inOrder(gate.summary, checks);
  if (failure) throw failure;
  const ended = entries.filter((entry) => entry.state === 'ended');
  const runs = ended.map((entry) => entry.ran);
  if (signal.aborted) return { failures: [], timedOut: [], runs: [], stopped: whatRan(entries) };
  if (ending) return { ...ending.refused, runs, notRun: [ending.entry, ...entries.filter((entry) => entry !== ending.entry && entry.state !== 'ended')].map((entry) => entry.check) };
  const named = (property) => ended.filter((entry) => entry.ran[property]).map((entry) => entry.check.name);
  return { failures: named('failed'), timedOut: named('timedOut'), runs };
}
