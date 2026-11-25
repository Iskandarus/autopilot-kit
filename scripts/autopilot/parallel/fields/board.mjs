// What start makes sure of on the board: the statuses, the Agent field with its options and, with testers, the Test on field. A cut stops the rest, and next finishes the values it left without rewriting anything.

import { AGENT_FIELD, ensureAgentField } from '../agent.mjs';
import { STATUS_FIELD, ensureStatuses } from '../project.mjs';
import { heldFile, isHeld, readHeld } from './held-values.mjs';
import { finishHeld } from './options.mjs';
import { findField } from './select.mjs';
import { TEST_ON_FIELD, ensureTestOnField, ensureTestOnOptions, hasTesters } from './test-on.mjs';

const REWRITTEN = [STATUS_FIELD, AGENT_FIELD, TEST_ON_FIELD];

function heldNow(root) {
  return REWRITTEN.filter((field) => isHeld(root, field));
}

function heldCount(root, field) {
  try {
    return Object.keys(readHeld(root, field)).length;
  } catch {
    return null;
  }
}

function waitingValues(root) {
  return heldNow(root).map((field) => ({ field, left: heldCount(root, field), file: heldFile(root, field) }));
}

function waitingWarning({ left, field, file, reason }) {
  return `${left} values of ${field} wait in ${file} (${reason}): next finishes them when the API is back.`;
}

function firstReason(error) {
  return error.message.trim().split('\n').at(-1);
}

function failureWarning(root, error) {
  if (heldNow(root).length > 0) return `The project board stopped answering while card values wait on disk: ${firstReason(error)}`;
  return `The project board is not writable (run gh auth refresh -s project): ${firstReason(error)}`;
}

function stopped({ waiting, refused }, field, warnings) {
  if (waiting) warnings.push(waitingWarning(waiting));
  if (refused) warnings.push(`The project field ${field} is left as it is: ${refused}.`);
  return Boolean(waiting || refused);
}

function ensureFields(root, warnings) {
  const statuses = ensureStatuses(root);
  if (statuses.added.length > 0) warnings.push(`Added project statuses: ${statuses.added.join(', ')}.`);
  if (stopped(statuses, STATUS_FIELD, warnings)) return;
  const agent = ensureAgentField(root);
  if (agent.created) warnings.push(`Added the project field ${AGENT_FIELD}.`);
  if (agent.added.length > 0) warnings.push(`Added options of the project field ${AGENT_FIELD}: ${agent.added.join(', ')}.`);
  if (stopped(agent, AGENT_FIELD, warnings) || !hasTesters()) return;
  if (ensureTestOnField(root)) {
    warnings.push(`Added the project field ${TEST_ON_FIELD}: turn it on in the Fields menu of the board's view, the API cannot show it there.`);
    return;
  }
  const testOn = ensureTestOnOptions(root);
  if (testOn.added.length > 0) warnings.push(`Added options of the project field ${TEST_ON_FIELD}: ${testOn.added.join(', ')}.`);
  stopped(testOn, TEST_ON_FIELD, warnings);
}

/** Answers with the warnings for start, and the values still waiting on disk for their cards. */
export function ensureBoard(root) {
  const warnings = [];
  try {
    ensureFields(root, warnings);
  } catch (error) {
    warnings.push(failureWarning(root, error));
  }
  return { warnings, valuesLeft: waitingValues(root) };
}

function finishField(root, name) {
  const field = findField(root, name);
  if (!field) throw new Error(`The board has no ${name} field for the values in ${heldFile(root, name)}.`);
  return finishHeld(root, field);
}

/** Tries the values on disk again and rewrites nothing, so a cut needs no second start; answers as ensureBoard does. */
export function finishWaiting(root) {
  const warnings = [];
  for (const name of heldNow(root)) {
    try {
      const waiting = finishField(root, name);
      if (waiting) warnings.push(waitingWarning(waiting));
    } catch (error) {
      warnings.push(failureWarning(root, error));
    }
  }
  return { warnings, valuesLeft: waitingValues(root) };
}
