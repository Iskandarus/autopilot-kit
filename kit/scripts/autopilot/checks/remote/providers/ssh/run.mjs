// The run of one check on a server over SSH: its folder sent, its container started and looked at until it ends or passes its limit, and the end of both.

import { entrypointLine } from '../../verdict.mjs';
import { CLEAN_UP_MS, START_MS, serverCaller } from './calls.mjs';
import { folderOf, makeFolder, nameOf, wordsFault } from './folder.mjs';

const CAPACITY = 'ssh';
const LOOK_MS = 10 * 1000;
const FAILED_LOOKS = 6;
const LIMIT_CODE = 124;
const NOT_FOUND_CODE = 127;
const NO_NODE = /^\[FATAL tini \(\d+\)\] exec node failed: /;
const LIMIT_LINE = 'autopilot-entrypoint: the limit of ';
const STOPPED = { refused: 'The run was stopped.' };
const NEVER_THERE = /^ssh: |^Unable to negotiate |Host key verification failed|Permission denied \(|^Bad owner or permissions on |: terminating, \d+ bad configuration options$/;

const isWhole = ({ lines, unread }) => !unread && lines.some((line) => line.trim());

/** The answer for a container that ended by itself: no verdict for one that never started or whose image holds no node, and past the limit for one its own entrypoint ended there. */
function endOf(state, { told, run }) {
  const { exitCode, outOfMemory, startedAt, finishedAt, lines, unread } = state;
  if (startedAt === null) return { refused: `The container ended with ${exitCode} and no moment of its start, so the check never ran.`, lines, unread };
  if (exitCode === NOT_FOUND_CODE && lines.length === 1 && NO_NODE.test(lines[0])) return { refused: `The image holds no node to run the check with: ${lines[0]}`, lines, unread };
  const ranMs = finishedAt >= startedAt ? finishedAt - startedAt : undefined;
  told.containerMs = ranMs;
  if (exitCode === LIMIT_CODE && entrypointLine(state)?.startsWith(LIMIT_LINE)) return { timedOut: true, ranMs: ranMs ?? run.limitMs, lines, unread };
  const reasons = outOfMemory ? [`(the container ran out of its memory of ${run.remote.memory} MiB)`] : [];
  return { exitCode, lines, unread, readable: isWhole(state), reasons };
}

/** Stops the container once past the limit, at `ranMs`, and answers with the log it left. */
async function pastLimit(held, ranMs) {
  const { ok, state, reason } = await held.server.ask('stop');
  if (!ok || !state?.ended) return { timedOut: true, ranMs, lines: [], unread: reason ?? 'the container did not stop' };
  held.mayRun = false;
  return { timedOut: true, ranMs, lines: state.lines, unread: state.unread };
}

/** Marks the place of the run for `livesMs` the container may go on and the longest clean-up after it. */
function markPlace({ run, name }, livesMs) {
  run.starting(livesMs + CLEAN_UP_MS);
  run.started(name);
}

/** Looks at the container until it ends, passes its limit counted from `startedAt`, is gone or was not seen in FAILED_LOOKS looks; `lost` is why the answer to its start was lost, when it was. */
async function watched(held, startedAt, lost) {
  let unanswered = lost;
  const { run: { now, sleep, signal, limitMs, limit }, server, name, told } = held;
  for (let failed = 0; failed < FAILED_LOOKS;) {
    try {
      await sleep(LOOK_MS, signal);
    } catch {
      return STOPPED;
    }
    const { state, reason } = await server.ask('look', signal);
    if (state?.status === 'none' && unanswered) return { refused: `The answer to the start of the container was lost, and it is not there: ${unanswered}` };
    if (state?.status === 'none') {
      held.mayRun = false;
      return { refused: `The container ${name} is no longer on the server.` };
    }
    if (state) {
      told.capacity = CAPACITY;
      unanswered = null;
      held.mayStart = false;
    }
    if (state?.ended) {
      held.mayRun = false;
      return endOf(state, held);
    }
    if (signal.aborted) return STOPPED;
    failed = state ? 0 : failed + 1;
    held.unseen = reason ?? 'the server answered with no state of it';
    const ranMs = now() - startedAt;
    if (!state && ranMs >= limitMs) markPlace(held, lost ? START_MS : 0);
    if (!state || ranMs < limitMs) continue;
    if (state.startedAt === null) return { refused: `The container had not started by the limit of ${limit}, so the check never ran.` };
    return pastLimit(held, ranMs);
  }
  return { refused: `The container ${name} could not be seen in ${FAILED_LOOKS} looks in a row: ${held.unseen}` };
}

async function attempt(held) {
  const { run, server, name, told } = held;
  const { signal } = run;
  const archive = await run.archive();
  if (signal.aborted) return STOPPED;
  makeFolder(run, name, archive);
  held.folder = 'sending';
  const copied = await server.copy(signal);
  held.folder = copied.ok ? 'sent' : NEVER_THERE.test(copied.reason) ? null : 'part';
  if (!copied.ok) return { refused: copied.reason };
  if (signal.aborted) return STOPPED;
  markPlace(held, START_MS + run.limitMs);
  Object.assign(held, { mayRun: true, mayStart: true });
  const begun = await server.ask('start', signal);
  held.mayStart = Boolean(begun.lost);
  markPlace(held, (begun.lost ? START_MS : 0) + run.limitMs);
  if (!begun.ok && !begun.lost) {
    held.mayRun = !begun.none;
    return { refused: begun.reason };
  }
  if (begun.state) told.capacity = CAPACITY;
  if (signal.aborted) return STOPPED;
  return watched(held, run.now(), begun.reason);
}

/** Removes the container with the folder, or the folder alone when no more than a part of it was sent; answers the name of a container that may still run, or may still start from a folder that stays. */
async function endAll({ run, server, name, folder, mayRun, mayStart }) {
  if (!folder) return [];
  const ended = folder === 'sent' ? await server.ask('end') : await server.removeFolder();
  if (ended.ok) return [];
  const isGone = ended.none && !mayStart;
  const what = folder === 'sent' && !isGone ? `the container ${name} with its folder` : `the folder ${folderOf(name)}`;
  try {
    run.write(`(${what} could not be removed from the server: ${ended.reason})\n`);
  } catch {}
  return mayRun && !isGone ? [name] : [];
}

/** The calls of the contract for `run`; nothing reaches the server before `run()`. */
export function openRun(run) {
  const name = nameOf(run.id);
  const held = { run, name, server: serverCaller(run, name), folder: null, mayRun: false, mayStart: false, told: {} };
  return {
    fault: () => wordsFault(run),
    run: async () => ({ ...await attempt(held), ...held.told }),
    end: () => endAll(held),
  };
}
