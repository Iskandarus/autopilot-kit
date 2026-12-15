#!/usr/bin/env node
// The relay: runs the autopilot in fresh sessions, a batch of tasks each, reports and clears every finished session, and waits for the owner when nothing is left.
//   node scripts/autopilot/relay.mjs [--batch <n|all>] [--stall-minutes <m>] [--session-timeout <minutes>] [--resume] [--quiet] [--headless] [--lead-model <alias>]
//   Each session runs in a window of its own with Remote Control, and only its header and footer are printed; a session its owner ends by hand waits for the owner's word.
//   With --headless each session is a claude -p whose feed (header, the Lead's text, tool names with their descriptions, finished agents, footer) is printed beside the JSON event lines; --quiet prints the JSON lines only.
//   --lead-model <alias> starts every session with --model <alias>, so the Lead runs on that model; without it the account's default model is used.
//   Ctrl+C or Ctrl+Break ends the running session and holds the relay until --resume; closing its terminal ends the session without the hold.
// Run it from the main folder; like the steps, it reads autopilot.config.json and the service variables it names.

import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ANALYZER, REPORT_FAILED } from './relay/clear/cleanup.mjs';
import { masker } from './relay/feed/mask.mjs';
import { createFeed, silentFeed } from './relay/feed/printer.mjs';
import { stopNotice, waitOutLimits } from './relay/stop/limit-wait.mjs';
import { clearMarker, cutOf, heldByMarker, leaveMarker, pendingResume, readMarker } from './relay/stop/marker.mjs';
import { waitAfterHand } from './relay/ends/by-hand.mjs';
import { NOTHING_HANDED, limitFigures, stopReason, waitForOwner } from './relay/owner.mjs';
import { askAboutLimits, EXIT, START_NOW } from './relay/limits/question.mjs';
import { processTerminal } from './relay/limits/terminal.mjs';
import { leadModelOf } from './relay/session/model.mjs';
import { playSession } from './relay/session/play.mjs';
import { stopOnSignals, trackedHost } from './relay/stop/signals.mjs';
import { hostedWindows } from './relay/window/hosted.mjs';
import { closeLeftOvers, recordsFolder } from './relay/window/records.mjs';
import { config, openProject } from './config/active.mjs';
import { ConfigError } from './config/load.mjs';
import { connect, settingsFromEnvironment } from './service/api.mjs';
import { lowerPriority } from './process-tree/priority.mjs';
import { logEvent } from './run/events.mjs';
import { dropOldStops } from './service/events.mjs';
import { RELAY, lockText, releaseLock, takeLock } from './service/lock.mjs';
import { clearStops } from './service/state.mjs';
import { text } from './service/texts.mjs';
import { git } from './shell.mjs';
import { mainFolderRefusal } from './solo/guard.mjs';

const DEFAULTS = { batch: null, stallMinutes: 30, sessionTimeoutMinutes: 120, limitPollMs: 30 * 1000 };
const NOTHING_LEFT = 'nothing_left';
const WAITING = [NOTHING_LEFT, 'stopped'];
const STOPPED_WITHOUT_CAUSE = 'stopped_without_cause';

function logUnmarkedStop(context, reason) {
  try {
    if (!logEvent(context.root, 'run_stopped', { reason })) console.warn('The run_stopped event was not written: no run journal is open.');
  } catch (error) {
    console.warn(`The run_stopped event was not written: ${error.message}.`);
  }
}

async function stopWith(context, stop, previous = null) {
  const { reason, resumeAt } = stop;
  context.log({ event: 'stopped', reason });
  if (reason !== NOTHING_HANDED) {
    leaveMarker(context.stateDir, { reason, at: new Date(context.now()).toISOString(), told: false, cut: previous?.cut ? previous.why : null, ...(resumeAt ? { resumeAt } : {}) });
  } else {
    logUnmarkedStop(context, reason);
  }
  await context.service.notify(stopNotice(stop, context.now()));
}

async function stopAndWait(context, stop, previous) {
  await stopWith(context, stop, previous);
  return stop.resumeAt ? waitedOut(context, stop.resumeAt, previous) : false;
}

async function waitedOut(context, resumeAt, previous) {
  const { stop } = await waitOutLimits(context, resumeAt);
  if (!stop) return true;
  await stopWith(context, stop, previous);
  return false;
}

function notClearedNotice(session, { kind, reason }) {
  return text(kind === REPORT_FAILED ? 'notClearedReport' : 'notClearedCleanup', { session, reason });
}

async function notCleared(context, journal, session, cleared) {
  appendFileSync(journal, `\n- relay: session ${session} was not cleared: ${cleared.reason}\n`);
  context.log({ event: 'not_cleared', session, kind: cleared.kind, reason: cleared.reason });
  await context.service.notify(notClearedNotice(session, cleared));
  return 0;
}

export async function runRelay(options) {
  const context = {
    ...DEFAULTS,
    claude: ['claude'],
    analyzer: ANALYZER,
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
    newId: randomUUID,
    log: (entry) => console.log(JSON.stringify(entry)),
    out: process.stdout,
    terminal: processTerminal(),
    env: process.env,
    signals: process,
    processes: {},
    ...options,
  };
  context.stateDir ??= join(context.root, '.autopilot');
  const held = mainFolderRefusal(context.root, context.stateDir, context.stateLock);
  if (held) {
    context.log({ event: 'refused', reason: held });
    return 0;
  }
  const locked = takeLock(context.stateDir, RELAY, { now: context.now(), born: context.born ?? performance.timeOrigin, take: context.processes?.take });
  if (!locked.ok) {
    context.log({ event: 'locked', reason: lockText(locked.lock, context.now()) });
    return 0;
  }
  const records = recordsFolder(context.root);
  if (context.interactive) context.window = trackedHost(context.window ?? hostedWindows({ folder: records }), context);
  const signals = stopOnSignals(context);
  try {
    lowerPriority(config().checks.priority);
    closeLeftOvers({ folder: records, ...context.processes, log: context.log });
    const loop = relayLoop(context);
    loop.catch(() => {});
    return await Promise.race([loop, signals.stopped]);
  } finally {
    signals.dispose();
    releaseLock(context.stateDir, RELAY);
  }
}

async function askAtStart(context) {
  if (!context.terminal.isTTY) return null;
  const figures = limitFigures(context);
  return figures.low.length > 0 ? askAboutLimits(context, figures) : null;
}

async function relayLoop(context) {
  let previous = null;
  const marker = readMarker(context.stateDir);
  const resumeAt = context.resume ? null : pendingResume(marker);
  let choice = null;
  if (context.resume || !marker || marker.hold === false || resumeAt) choice = await askAtStart(context);
  if (choice === EXIT) return 0;
  let startNow = choice === START_NOW;
  if (context.resume || (startNow && resumeAt) || marker?.hold === false) {
    previous = cutOf(marker);
    clearMarker(context.stateDir);
    if (context.resume) {
      clearStops(context.stateDir);
      await dropOldStops(context).catch(() => 0);
    }
  } else if (resumeAt) {
    previous = cutOf(marker);
    if (!await waitedOut(context, resumeAt, previous)) return 0;
  } else if (await heldByMarker(context)) {
    return 0;
  }
  let emptyInARow = 0;
  let number = 0;
  const maskSecrets = masker(context.env);
  const feed = context.quiet ? silentFeed : createFeed({ out: context.out, env: context.env });
  for (;;) {
    if (context.halted) return 0;
    const reason = await stopReason(context, emptyInARow, null, { ignoreLow: startNow });
    startNow = false;
    if (reason) {
      if (!await stopAndWait(context, reason, previous)) return 0;
      continue;
    }
    number += 1;
    const played = await playSession(context, { number, previous, feed, maskSecrets });
    if (played.halted) return 0;
    const { journal, session, seen, handedOver, cleared } = played;
    const emptyBefore = emptyInARow;
    if (handedOver > 0) emptyInARow = 0;
    else if (!session.byHand) emptyInARow += 1;
    if (!cleared.ok) return notCleared(context, journal, session.id, cleared);
    context.log({ event: 'cleared', session: session.id, removed: cleared.removed, logsRemoved: cleared.logsRemoved, busy: cleared.busy });
    previous = session;
    const after = await stopReason(context, emptyInARow, session);
    if (after) {
      if (!await stopAndWait(context, after, session)) return 0;
      emptyInARow = emptyBefore;
      if (!session.byHand && session.closing?.status !== NOTHING_LEFT) continue;
    }
    if (session.byHand) await waitAfterHand(context, session);
    else if (!session.cut && WAITING.includes(session.closing.status)) {
      context.log(session.closing.status === 'stopped' ? { event: 'waiting', reason: STOPPED_WITHOUT_CAUSE, closing: session.closing } : { event: 'waiting' });
      await waitForOwner(context, seen);
    }
  }
}

function flag(argv, name, fallback, unbounded = []) {
  const index = argv.indexOf(name);
  if (index === -1) return fallback;
  if (unbounded.includes(argv[index + 1])) return null;
  const value = Number(argv[index + 1]);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} takes a whole number above 0.`);
  return value;
}

export function optionsOf(argv) {
  return {
    batch: flag(argv, '--batch', DEFAULTS.batch, ['0', 'all']),
    stallMinutes: flag(argv, '--stall-minutes', DEFAULTS.stallMinutes),
    sessionTimeoutMinutes: flag(argv, '--session-timeout', DEFAULTS.sessionTimeoutMinutes),
    resume: argv.includes('--resume'),
    interactive: !argv.includes('--headless'),
    quiet: argv.includes('--quiet'),
    leadModel: leadModelOf(argv),
  };
}

async function main(argv, overrides) {
  const options = optionsOf(argv);
  const root = overrides.root ?? dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir']));
  const project = openProject(root);
  const service = connect(settingsFromEnvironment());
  if (!service.configured) throw new Error(`${service.unset.join(' or ')} is not set.`);
  if (project.hooksPath) git(['config', 'core.hooksPath', project.hooksPath], root);
  return runRelay({ root, service, ...options, ...overrides });
}

export const processHost = {
  report: (message) => console.error(message),
  setExitCode: (code) => { process.exitCode = code; },
  exit: (code) => process.exit(code),
};

/** Runs the relay as its command line does; `overrides` replace what it would take from the machine, `host` takes the report and the end. */
export async function start(argv, overrides = {}, host = processHost) {
  let code;
  try {
    code = await main(argv, overrides);
  } catch (error) {
    host.report(error.message);
    host.setExitCode(error instanceof ConfigError ? 2 : 1);
    return;
  }
  host.exit(code);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await start(process.argv.slice(2));
}
