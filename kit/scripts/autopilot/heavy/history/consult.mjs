// What a run of a recorded kind does with its record: the one line it prints, the run here that goes on past the limit, and the run the record refuses until the model gives a reason.

import { kindsOf, recordLine, toCloudText, toHereText } from './kinds.mjs';
import { historyOf } from './store.mjs';

export const REFUSED_CODE = 2;

/** The record of the kind of `check` in the repository at `root`, null for a run with no kind or no run in the last 14 days. */
function recordFor({ root, check, queue, limitMs }) {
  if (typeof check.kind !== 'string' || !check.kind) return null;
  const lines = historyOf(root, { dir: queue.dir, now: queue.now }).repoRuns();
  return kindsOf(lines, { limitMs, now: queue.now() }).find((entry) => entry.kind === check.kind) ?? null;
}

/** Decides a run here under the limit `limitMs`, `waits()` telling how long each queue is now: `{ code }` when the record sends it to the cloud, `{ stay: true }` when it is here only, else `{}`; the line of the record goes to `err`. */
export function consultHere(run, err) {
  const entry = recordFor(run);
  if (!entry) return {};
  const now = run.queue.now();
  if (entry.propose === 'cloud') {
    err(`resources run: ${toCloudText(entry, run.waits())}`);
    return { code: REFUSED_CODE };
  }
  err(`resources run: ${recordLine(entry, { now })}`);
  return entry.hereOnly ? { stay: true } : {};
}

/** Decides a run in the cloud given `why` or not, `waits()` telling how long each queue is now: `{ code }` when the project has a limit here, the record has it here only and no reason is given, else `{}`; the line of the record goes to `err`. */
export function consultCloud(run, err) {
  if (run.limitMs === null || run.why !== undefined) return {};
  const entry = recordFor(run);
  if (!entry) return {};
  if (entry.hereOnly) {
    err(`resources run: ${toHereText(entry, run.queue.now(), run.waits())}`);
    return { code: REFUSED_CODE };
  }
  err(`resources run: ${recordLine(entry, { now: run.queue.now() })}`);
  return {};
}
