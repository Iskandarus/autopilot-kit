// Marks the in-use entries of the ledger left when the work that made them ends; a failed mark never fails the step that asks.

import { projectName } from '../config/active.mjs';
import { currentSession } from '../runtime/active.mjs';
import { LedgerError, ledgerPath, updateLedger } from './ledger.mjs';
import { leftEntry } from './state.mjs';

export const SESSION_CUT = 'session cut';

function markWhere(matches, why, { env = process.env, now = () => new Date(), lock } = {}) {
  const file = ledgerPath(env);
  try {
    const marked = updateLedger(
      file,
      (entries) => {
        const leftAt = now().toISOString();
        let count = 0;
        const changed = entries.map((entry) => {
          if (entry?.state !== 'in use' || !matches(entry)) return entry;
          count += 1;
          return leftEntry(entry, leftAt, why);
        });
        return { entries: count > 0 ? changed : undefined, result: count };
      },
      lock,
    );
    return { ok: true, marked };
  } catch (error) {
    return { ok: false, reason: error instanceof LedgerError ? error.message : `${file}: ${error.message}` };
  }
}

/** Marks the in-use entries of one session left; with no session id nothing is marked. `deps` may carry `env`, `now` and the ledger `lock` options. */
export function markSession(deps = {}) {
  const session = currentSession(deps.env);
  if (!session) return { ok: true, marked: 0 };
  return markWhere((entry) => entry.session === session, null, deps);
}

/** Marks the in-use entries of one task of this project left. */
export function markTask(task, deps = {}) {
  const number = Number(task);
  if (!Number.isInteger(number)) return { ok: true, marked: 0 };
  const project = projectName();
  return markWhere((entry) => entry.task === number && entry.project === project, null, deps);
}

/** Marks the in-use entries of sessions that were cut left, never those of the current session. */
export function markCutSessions(sessions, deps = {}) {
  const current = currentSession(deps.env);
  const cut = sessions.filter((session) => session && session !== current);
  if (cut.length === 0) return { ok: true, marked: 0 };
  return markWhere((entry) => cut.includes(entry.session), SESSION_CUT, deps);
}
