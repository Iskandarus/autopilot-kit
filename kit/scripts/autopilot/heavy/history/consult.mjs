// What a run of a recorded kind does with its record: the one line it prints, the run here that goes on past the limit, and the run the record refuses until the model gives a reason.

import { choiceOf, recordLine, recordsOf, soonerHereText, toCloudText, toHereText } from './kinds.mjs';
import { historyOf } from './store.mjs';

export const REFUSED_CODE = 2;
const SLACK_MS = 2 * 60 * 1000;

/** The record of the kind of `check` in the repository at `root` with what `look()` sees of the queues and the choice by them; null for a run with no kind or no run in the last 14 days, which looks at nothing. */
function recordFor({ root, check, queue, limitMs, look }) {
  if (typeof check.kind !== 'string' || !check.kind) return null;
  const lines = historyOf(root, { dir: queue.dir, now: queue.now }).repoRuns();
  const record = recordsOf(lines, { limitMs, now: queue.now() }).find(({ entry }) => entry.kind === check.kind);
  if (!record) return null;
  const seen = look();
  return { ...record, seen, choice: choiceOf(record, { limitMs, queues: seen.queues }) };
}

/** Decides a run here under the limit `limitMs`, `look()` answering `{ waits, queues }` of now: `{ code }` when the record sends it to the cloud by the limit or more than 2 minutes sooner, `{ stay: true }` when it is here only, else `{}`; the line of the record goes to `err`. */
export function consultHere(run, err) {
  const record = recordFor(run);
  if (!record) return {};
  const { entry, choice, seen } = record;
  if (choice.to === 'cloud' && choice.aheadMs > SLACK_MS) {
    err(`resources run: ${toCloudText(record, seen, run.limitMs)}`);
    return { code: REFUSED_CODE };
  }
  err(`resources run: ${recordLine(entry, { now: run.queue.now() })}`);
  return entry.hereOnly ? { stay: true } : {};
}

/** Decides a run in the cloud given `why` or not, `look()` answering `{ waits, queues }` of now: `{ code }` when the project has a limit here, no reason is given and the record has it here only or it ends more than 2 minutes sooner here, else `{}`; the line of the record goes to `err`. */
export function consultCloud(run, err) {
  if (run.limitMs === null || run.why !== undefined) return {};
  const record = recordFor(run);
  if (!record) return {};
  const { entry, choice, seen } = record;
  if (entry.hereOnly) {
    err(`resources run: ${toHereText(entry, run.queue.now(), seen.waits)}`);
    return { code: REFUSED_CODE };
  }
  if (choice.to === 'here' && choice.aheadMs > SLACK_MS) {
    err(`resources run: ${soonerHereText(record, seen)}`);
    return { code: REFUSED_CODE };
  }
  err(`resources run: ${recordLine(entry, { now: run.queue.now() })}`);
  return {};
}
