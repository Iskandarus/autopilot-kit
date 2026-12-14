// Clears the Agent of a card and sets it back through REST, for the live check of the card moves; it never leaves the Agent empty without saying so.

import { AGENT_FIELD, NO_AGENT, trySetAgent } from '../../parallel/agent.mjs';
import { openCard } from '../../parallel/card/open.mjs';
import { readSelect } from '../../parallel/fields/select.mjs';
import { readCardOrThrow } from '../../parallel/project.mjs';
import { replacePause, replaceRunner } from '../../shell.mjs';

export const RESTORE_TRIES = 4;
export const RESTORE_PAUSE_MS = 5000;

export const realPause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function restoreAgent(root, issue, value, opened, pause) {
  let last;
  for (let attempt = 1; attempt <= RESTORE_TRIES; attempt += 1) {
    replacePause(pause);
    last = trySetAgent(root, issue, value, opened);
    if (last.ok) return last;
    if (attempt < RESTORE_TRIES) pause(RESTORE_PAUSE_MS);
  }
  return last;
}

function failedRestore(issue, value, restore, error) {
  const earlier = error ? ` The step before it failed too: ${error.message}` : '';
  return new Error(`The Agent of card ${issue} is left empty after ${RESTORE_TRIES} tries: set it to "${value}" by hand. Last reason: ${restore.reason}.${earlier}`);
}

function clearAndRestore(root, issue, pause, seen) {
  seen.statusBefore = readCardOrThrow(root, issue).status;
  const opened = openCard(root, issue);
  seen.node = opened.card?.itemId;
  seen.byRest = Boolean(opened.card?.rest);
  seen.openError = opened.error?.message ?? null;
  if (!seen.byRest) return;
  seen.agentBefore = readSelect(root, issue, AGENT_FIELD, opened);
  if (!seen.agentBefore) return;
  console.log(`The Agent of card ${issue} is "${seen.agentBefore}": it is cleared and set back.`);
  let failure = null;
  try {
    seen.clear = trySetAgent(root, issue, NO_AGENT, opened);
    seen.empty = readSelect(root, issue, AGENT_FIELD, opened);
  } catch (error) {
    failure = error;
  }
  seen.restore = restoreAgent(root, issue, seen.agentBefore, opened, pause);
  if (!seen.restore.ok) throw failedRestore(issue, seen.agentBefore, seen.restore, failure);
  if (failure) throw failure;
  seen.agentAfter = readSelect(root, issue, AGENT_FIELD, opened);
  seen.statusAfter = readCardOrThrow(root, issue).status;
}

/** Answers `{seen, sent}`: what the round trip saw and every command it sent; throws when the Agent could not be set back, naming the value. */
export function agentRoundTrip(root, issue, pause = realPause) {
  const sent = [];
  const replacedRunner = replaceRunner((command, args, options) => {
    sent.push([command, ...args].join(' '));
    return replacedRunner(command, args, options);
  });
  const replacedPause = replacePause(pause);
  const seen = {};
  try {
    clearAndRestore(root, issue, pause, seen);
    return { seen, sent };
  } finally {
    replacePause(replacedPause);
    replaceRunner(replacedRunner);
  }
}
