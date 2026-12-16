// Appends the events of a run to the log beside the journal; the Lead's judgments and the steps that know a fact. run_finished also clears the run's logs.

import { appendFileSync } from 'node:fs';
import { clearLogs } from '../relay/clear/logs.mjs';
import { releaseChatLock } from '../service/lock.mjs';
import { currentJournal, eventsPathOf, markFinished } from './journal.mjs';
import { limitsData } from './limits.mjs';
import { markSession } from '../leftovers/marks.mjs';
import { noteLeftovers } from './handoff/leftovers.mjs';
import { unaskedGate } from './handoff/unasked.mjs';
import { questionsWaiting } from '../owner/questions/open.mjs';
import { rotateJournal } from './rotate.mjs';

export const JUDGMENT_EVENTS = [
  'session_start', 'baseline', 'test_design', 'review', 'triage', 'qa', 'test_take', 'final_gate', 'conflict', 'escalation', 'user_wait', 'ticket_stopped', 'compaction', 'handoff', 'run_finished',
];

const SAMPLE_LIMITS_AFTER = ['handoff', 'run_finished'];
const MARKS_SESSION = ['handoff', 'run_finished'];

function append(journal, event, data) {
  appendFileSync(eventsPathOf(journal), `${JSON.stringify({ ...data, ts: new Date().toISOString(), event })}\n`);
}

export function logLimits(root, journal = currentJournal(root)) {
  const data = journal ? limitsData() : null;
  if (data) append(journal, 'limits', data);
  return data !== null;
}

/** Writes an owner's event to the run's event log; a write that fails is one warning, and the press is acknowledged all the same. */
export function logOwnerEvent(write, subject, effect) {
  try {
    write();
  } catch (error) {
    console.warn(`The ${subject} was not written: ${error.message}. The ${effect} is acknowledged all the same; the figures of the run miss it.`);
  }
}

export function logEvent(root, event, data = {}, journal = currentJournal(root), ledgerLock) {
  if (!journal) return false;
  append(journal, event, data);
  if (event === 'handoff') {
    noteLeftovers(journal, process.env, ledgerLock);
    rotateJournal(journal);
  }
  if (SAMPLE_LIMITS_AFTER.includes(event)) logLimits(root, journal);
  if (event === 'run_finished') markFinished(journal);
  return true;
}

export function logStep({ root, stateDir, relay, ledgerLock, stateLock }, [name, text = '{}']) {
  if (!JUDGMENT_EVENTS.includes(name)) return { ok: false, reason: `"${name}" is not an event. Events: ${JUDGMENT_EVENTS.join(', ')}.` };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'The data is not valid JSON.' };
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return { ok: false, reason: 'The data must be a JSON object.' };
  const journal = currentJournal(root);
  const gate = journal ? unaskedGate(journal, name, data) : {};
  if (gate.refused) return gate.refused;
  const ledger = journal && MARKS_SESSION.includes(name) ? markSession({ lock: ledgerLock }) : null;
  if (!logEvent(root, name, data, journal, ledgerLock)) return { ok: false, reason: 'There is no run journal: run start first.' };
  if (name !== 'run_finished') return { ok: true, ...(ledger ? { ledger } : {}), ...(gate.unasked ? { unasked: gate.unasked } : {}), ...(name === 'handoff' ? questionsWaiting({ stateDir, stateLock }) : {}) };
  if (!relay && stateDir) releaseChatLock(stateDir);
  const logs = clearLogs(root, journal);
  return logs.ok ? { ok: true, ledger, logsRemoved: logs.removed.length, busy: logs.busy } : { ok: true, ledger, logsRefused: logs.reason };
}
