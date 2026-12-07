// The rules of the queue of a shared resource: which places are stale, which are let in, and where each waiter stands.

export const SHAREABLE = ['cpu'];
export const STALE_MS = 15 * 60 * 1000;
export const ONE_ATTEMPT = ['cpu'];
export const RETRY_WINDOW_MS = 60 * 60 * 1000;
export const OUTCOMES = ['done', 'failed', 'stopped', 'stale'];

/** Whether a place on `resource` is exclusive whatever it asked: every resource but the processor is. */
export const exclusiveOn = (resource, asked) => !SHAREABLE.includes(resource) || asked !== false;

const exclusive = (entry) => exclusiveOn(entry.resource, entry.exclusive === true);

/** Whether `entry` is an exclusive place on a resource of `oneAttempt`: it covers one run of one command. */
export const oneAttemptPlace = (entry, oneAttempt = ONE_ATTEMPT) => oneAttempt.includes(entry.resource) && exclusive(entry);

/** An entry with no `state`, written by hand, counts as holding. */
export const holding = (entry) => entry.state !== 'waiting';

/** The key of a use in the history: a place's own key, else the key the logon watcher gives an entry. */
export const keyOf = (entry) => entry.key ?? [entry.resource, entry.holder, entry.since ?? '', entry.pid ?? '', entry.since ? '' : entry.what ?? ''].join('|');

const livePid = (pid) => Number.isInteger(pid) && pid > 0;
const time = (iso) => {
  const parsed = Date.parse(iso ?? '');
  return Number.isFinite(parsed) ? parsed : null;
};

/** A place is stale when a pid it names is gone, or its expected end passed more than 15 min ago and its last heartbeat is older than that; a holding one-attempt place made by the command has no such grace. */
export function isStale(entry, now, alive, oneAttempt = ONE_ATTEMPT) {
  const pids = holding(entry) ? [entry.pid] : [entry.pid, entry.waiterPid];
  if (pids.some((pid) => livePid(pid) && !alive(pid))) return true;
  const until = time(entry.until);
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

/** The waiting places to let in, in order: a shared one while no exclusive one holds or waits before it, an exclusive one when nothing holds or waits before it. */
export function admissible(entries) {
  const admitted = [];
  const byResource = new Map();
  for (const entry of entries) {
    if (!byResource.has(entry.resource)) byResource.set(entry.resource, []);
    byResource.get(entry.resource).push(entry);
  }
  for (const list of byResource.values()) {
    const holders = list.filter(holding);
    let anyHeld = holders.length > 0;
    let exclusiveHeld = holders.some(exclusive);
    let anyBefore = false;
    let exclusiveBefore = false;
    for (const entry of list.filter((item) => !holding(item))) {
      const letIn = exclusive(entry) ? !anyHeld && !anyBefore : !exclusiveHeld && !exclusiveBefore;
      if (letIn) {
        admitted.push(entry);
        anyHeld = true;
        exclusiveHeld ||= exclusive(entry);
      } else {
        anyBefore = true;
        exclusiveBefore ||= exclusive(entry);
      }
    }
  }
  return admitted;
}

/** Every entry with its 1-based position on its resource, holders first, and for a waiter the estimated wait from the expected ends before it. */
export function standings(entries, now) {
  const rows = [];
  const resources = [...new Set(entries.map((entry) => entry.resource))];
  for (const resource of resources) {
    const list = entries.filter((entry) => entry.resource === resource);
    const holders = list.filter(holding);
    const ends = holders.map((entry) => Math.max(now, time(entry.until) ?? now));
    let allEnd = Math.max(now, ...ends);
    let exclusiveEnd = Math.max(now, ...holders.filter(exclusive).map((entry) => Math.max(now, time(entry.until) ?? now)));
    holders.forEach((entry) => rows.push({ ...entry, exclusive: exclusive(entry), state: 'holding', position: rows.filter((row) => row.resource === resource).length + 1, waitMs: null }));
    for (const entry of list.filter((item) => !holding(item))) {
      const start = exclusive(entry) ? allEnd : exclusiveEnd;
      const end = start + (entry.minutes ?? 0) * 60 * 1000;
      allEnd = Math.max(allEnd, end);
      if (exclusive(entry)) exclusiveEnd = end;
      rows.push({ ...entry, position: rows.filter((row) => row.resource === resource).length + 1, waitMs: start - now });
    }
  }
  return rows;
}
