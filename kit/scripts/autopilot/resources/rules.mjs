// The rules of the queue of a shared resource: which places are stale, which are let in, and where each waiter stands.

import { admissibleInCloud, isCloud } from './cloud/rules.mjs';
import { isAlone, isExclusive, isShort, shortOverdue } from './kinds.mjs';

const MINUTE = 60 * 1000;

export const STALE_MS = 15 * MINUTE;
export const ONE_ATTEMPT = ['cpu'];
export const RETRY_WINDOW_MS = 60 * MINUTE;
export const OUTCOMES = ['done', 'failed', 'stopped', 'stale'];

/** Whether `entry` is an exclusive place on a resource of `oneAttempt`: it covers one run of one command. */
export const oneAttemptPlace = (entry, oneAttempt = ONE_ATTEMPT) => oneAttempt.includes(entry.resource) && isExclusive(entry);

/** An entry with no `state`, written by hand, counts as holding. */
export const holding = (entry) => entry.state !== 'waiting';

/** The key of a use in the history: a place's own key, else the key the logon watcher gives an entry. */
export const keyOf = (entry) => entry.key ?? [entry.resource, entry.holder, entry.since ?? '', entry.pid ?? '', entry.since ? '' : entry.what ?? ''].join('|');

const livePid = (pid) => Number.isInteger(pid) && pid > 0;
const time = (iso) => {
  const parsed = Date.parse(iso ?? '');
  return Number.isFinite(parsed) ? parsed : null;
};

/** A place is stale when a pid it names is gone, or its expected end passed more than 15 min ago and its last heartbeat is older than that; a holding one-attempt place made by the command has no such grace, and a holding short one is stale 4 min after it was let in. A cloud place whose task may run is stale once its `until` passed, whoever is gone. */
export function isStale(entry, now, alive, oneAttempt = ONE_ATTEMPT) {
  const until = time(entry.until);
  if (isCloud(entry.resource) && entry.cloudTask) return until !== null && now > until;
  const pids = [entry.pid, entry.runnerPid, ...(holding(entry) ? [] : [entry.waiterPid])];
  if (pids.some((pid) => livePid(pid) && !alive(pid))) return true;
  const since = time(entry.since);
  if (holding(entry) && isShort(entry) && since !== null) return shortOverdue(since, now);
  if (until === null) return false;
  if (holding(entry) && entry.key && oneAttemptPlace(entry, oneAttempt)) return now > until;
  if (now - until <= STALE_MS) return false;
  const beat = time(entry.heartbeatAt);
  return beat === null || now - beat > STALE_MS;
}

/** The key of the failed place that a join of `holder` on `resource` for `what` at `now` retries, from the history `lines`, or null. */
export function retryOf(lines, { resource, holder, what }, now) {
  const last = lines.findLast((line) => line.event === 'ended' && line.resource === resource && line.holder === holder && line.what === what);
  if (!last || last.outcome !== 'failed') return null;
  const at = time(last.at);
  return at !== null && now - at < RETRY_WINDOW_MS ? last.key : null;
}

const marked = (marks, entry) => ({
  heavy: marks.heavy || !isShort(entry),
  exclusive: marks.exclusive || isExclusive(entry),
  alone: marks.alone || isAlone(entry),
  short: marks.short || isShort(entry),
});

const letIn = (entry, held, before) => {
  if (isShort(entry)) return !held.short && !held.alone && (!before.alone || held.heavy);
  if (!isExclusive(entry)) return !held.exclusive && !before.exclusive;
  return !held.heavy && !before.heavy && !(isAlone(entry) && held.short);
};

/** The waiting places to let in, in order; a short place holds back only an alone one. */
export function admissible(entries) {
  const admitted = [];
  for (const resource of new Set(entries.map((entry) => entry.resource))) {
    const list = entries.filter((entry) => entry.resource === resource);
    if (isCloud(resource)) {
      admitted.push(...admissibleInCloud(list.filter(holding), list.filter((entry) => !holding(entry))));
      continue;
    }
    let held = list.filter(holding).reduce(marked, {});
    let before = {};
    for (const entry of list.filter((item) => !holding(item))) {
      if (letIn(entry, held, before)) {
        admitted.push(entry);
        held = marked(held, entry);
      } else before = marked(before, entry);
    }
  }
  return admitted;
}

/** The expected end of a holding place: its `until`, or for a cloud run what it is expected to take from its start, its `until` being the last moment its task may run. */
function expectedEnd(entry) {
  const since = isCloud(entry.resource) && !entry.left ? time(entry.since) : null;
  return since === null ? time(entry.until) : since + (entry.minutes ?? 0) * MINUTE;
}

/** When each waiting place of one resource is let in if every place ends at its expected end. */
function expectedStarts(list, now) {
  const starts = new Map();
  let places = list.map((entry) => ({ ...entry, entry, end: holding(entry) ? Math.max(now, expectedEnd(entry) ?? now) : null }));
  let at = now;
  while (places.some((place) => !holding(place))) {
    const ends = places.filter(holding).map((place) => place.end);
    if (ends.length > 0) at = Math.max(at, Math.min(...ends));
    places = places.filter((place) => !holding(place) || place.end > at);
    for (const place of admissible(places)) {
      starts.set(place.entry, at);
      Object.assign(place, { state: 'holding', end: at + (place.minutes ?? 0) * MINUTE });
    }
  }
  return starts;
}

/** Every entry with its 1-based position on its resource, holders first, and for a waiter the estimated wait from the expected ends before it. */
export function standings(entries, now) {
  return [...new Set(entries.map((entry) => entry.resource))].flatMap((resource) => {
    const list = entries.filter((entry) => entry.resource === resource);
    const starts = expectedStarts(list, now);
    const holders = list.filter(holding).map((entry) => ({ ...entry, exclusive: isExclusive(entry), state: 'holding', waitMs: null }));
    const waiters = list.filter((entry) => !holding(entry)).map((entry) => ({ ...entry, waitMs: starts.get(entry) - now }));
    return [...holders, ...waiters].map((row, index) => ({ ...row, position: index + 1 }));
  });
}
