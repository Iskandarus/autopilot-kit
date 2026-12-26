// The live queue of the machine's shared resources: a place joins at the end of its resource's queue and waits, woken by a change of the state or a rare poll, until it is let in.

import { randomBytes } from 'node:crypto';
import { watch as watchFolder } from 'node:fs';
import { hostname } from 'node:os';
import { alive as pidAlive } from '../process-tree/end.mjs';
import { isCloud, sameMachine } from './cloud/rules.mjs';
import { endOf, exclusiveOn, isWhole } from './kinds.mjs';
import { ONE_ATTEMPT, OUTCOMES, admissible, heldBySession, holding, isStale, keyOf, oneAttemptPlace, outerPlace, retryOf, standings } from './rules.mjs';
import { PLACE_VARIABLE } from './run.mjs';
import { STATE_FILE, onWrite, openStore, resourcesDir } from './store.mjs';

export const POLL_MS = 30 * 1000;
export const DEFAULT_MINUTES = 30;
const WAITER_BEAT_MS = 5 * 60 * 1000;
const MINUTE = 60 * 1000;

export class PlaceGone extends Error {
  code = 'PLACE_GONE';
}

/** A whole place that would wait for a place of its own session for ever: refused before it joins. */
export class WholeRefused extends Error {}

function realSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
}

function watchState(dir, onChange) {
  try {
    const watcher = watchFolder(dir, { persistent: false }, (_, name) => {
      if (!name || String(name) === STATE_FILE) onChange();
    });
    watcher.on('error', () => {});
    return watcher;
  } catch {
    return null;
  }
}

export const goneMessage = (key) => `the place ${key} is no longer in the queue`;
const abortError = (signal) => signal.reason ?? new DOMException('This operation was aborted', 'AbortError');
const minutesOf = (value) => (Number.isFinite(value) && value > 0 ? value : DEFAULT_MINUTES);

/** The queue on the state and history files of `dir`, on the given clock and pid probe, on this computer by the name `machine`, on `store` when given, `wait(ms)` being the synchronous pause between reads of a broken state; `watch(dir, onChange)` returns a closable watch, or is null for none, and `inside` is the key of the place this process runs in. */
export function openQueue({ dir = resourcesDir(), now = Date.now, sleep = realSleep, alive = pidAlive, watch = watchState, pid = process.pid, pollMs = POLL_MS, machine = hostname(), oneAttempt = ONE_ATTEMPT, inside = process.env[PLACE_VARIABLE], wait: pauseBetweenReads, store = openStore(dir, pauseBetweenReads ? { now, wait: pauseBetweenReads } : {}) } = {}) {
  const iso = (ms) => new Date(ms).toISOString();

  const machineOf = (entry) => entry.machine ?? machine;

  const line = (event, entry, extra = {}) => {
    const { resource, holder, agent, project, what, exclusive, short, alone, whole, vcpu, since, until } = entry;
    return { at: iso(now()), event, key: keyOf(entry), resource, machine: machineOf(entry), vcpu, holder, agent, project, what, pid: entry.pid, exclusive, short, alone, whole, since, until, ...extra };
  };

  function admit(entry, at) {
    const { waiterPid, ...place } = entry;
    return { ...place, state: 'holding', since: iso(at), until: iso(endOf(entry, at, minutesOf(entry.minutes))), heartbeatAt: iso(at) };
  }

  function settle(entries, lines) {
    const at = now();
    const kept = entries.filter((entry) => {
      if (!isStale(entry, at, alive, oneAttempt)) return true;
      lines.push(line('ended', entry, { outcome: 'stale' }));
      return false;
    });
    const letIn = new Set(admissible(kept));
    const settled = kept.map((entry) => {
      if (!letIn.has(entry)) return entry;
      const admitted = admit(entry, at);
      lines.push(line('admitted', admitted));
      return admitted;
    });
    return { entries: settled, changed: kept.length !== entries.length || letIn.size > 0 };
  }

  /** Applies `change(entries, lines)`, which returns the new entries or null for none, then drops stale places and lets in whom it can; the entries after. */
  function transact(change = () => null) {
    let after = [];
    store.update((entries) => {
      const lines = [];
      const changed = change(entries, lines);
      const settled = settle(changed ?? entries, lines);
      after = settled.entries;
      return { entries: changed || settled.changed ? settled.entries : null, lines };
    });
    return after;
  }

  const find = (entries, key) => entries.find((entry) => entry.key === key) ?? null;

  /** The waiting place for `request`, with the key of the one among `entries` it runs inside. */
  function placeFrom(request, at, entries) {
    const joinedAt = iso(at);
    const minutes = minutesOf(request.minutes);
    const nonce = randomBytes(3).toString('hex');
    const within = outerPlace(entries, request, inside);
    return {
      ...request,
      machine: machineOf(request),
      exclusive: exclusiveOn(request.resource, request.exclusive),
      since: joinedAt,
      until: iso(at + minutes * MINUTE),
      state: 'waiting',
      joinedAt,
      heartbeatAt: joinedAt,
      minutes,
      waiterPid: pid,
      ...(within ? { within } : {}),
      key: [request.resource, request.holder, joinedAt, request.pid ?? '', nonce].join('|'),
    };
  }

  function joinedLine(place, at) {
    const retried = retryOf(store.history(), place, at);
    return line('joined', place, retried ? { retryOf: retried } : {});
  }

  /** Throws WholeRefused for a whole `place` whose session holds one of `entries` on that machine. */
  function refuseWhole(place, entries) {
    const own = isWhole(place) ? heldBySession(entries, place) : null;
    if (own) throw new WholeRefused(`a whole place would wait for ever for the place on ${own.resource} that ${own.holder} already holds: give that one back first`);
  }

  /** Joins with the request `pick(entries, at)` answers for the queues as they stand at `at`, the look and the join being one change; the place, or null when it answers none. */
  function enqueueChosen(pick) {
    let place = null;
    const after = transact((entries, lines) => {
      const at = now();
      const current = settle(entries, lines);
      const request = pick(current.entries, at);
      if (!request) return current.changed ? current.entries : null;
      place = placeFrom(request, at, current.entries);
      refuseWhole(place, current.entries);
      lines.push(joinedLine(place, at));
      return [...current.entries, place];
    });
    return place && (find(after, place.key) ?? place);
  }

  const enqueue = (request) => enqueueChosen(() => request);

  function heartbeat(key, { minutes } = {}) {
    const after = transact((entries) => {
      if (!find(entries, key)) return null;
      const at = now();
      const expectedEnd = (entry) => (minutes && (!isCloud(entry.resource) || isWhole(entry)) ? { until: iso(endOf(entry, at, minutes, holding(entry) && !Number.isNaN(Date.parse(entry.since)) ? Date.parse(entry.since) : at)) } : {});
      return entries.map((entry) => (entry.key === key ? { ...entry, heartbeatAt: iso(at), ...expectedEnd(entry) } : entry));
    });
    return find(after, key);
  }

  /** Writes `fields` over those of the place of `key`; the place after, or null when it is gone. */
  function mark(key, fields) {
    const after = transact((entries) => (find(entries, key) ? entries.map((entry) => (entry.key === key ? { ...entry, ...fields } : entry)) : null));
    return find(after, key);
  }

  function end(key, outcome) {
    if (!OUTCOMES.includes(outcome)) throw new Error(`the outcome ${outcome} is none of ${OUTCOMES.join(', ')}`);
    let found = false;
    transact((entries, lines) => {
      const place = find(entries, key);
      if (!place) return null;
      found = true;
      lines.push(line('ended', place, { outcome }));
      return entries.filter((entry) => entry !== place);
    });
    return found;
  }

  /** The entries after stale places are dropped and whom it can let in is; the lock is taken only when that changes something. */
  function evaluate() {
    const entries = store.read();
    const unchanged = settle(entries, []);
    return unchanged.changed ? transact() : unchanged.entries;
  }

  /** The place of `key` as it stands, put back at its old standing when it vanished and nothing ended it on purpose; throws PlaceGone when something did. */
  function rejoin(key, template) {
    const back = { ...template, heartbeatAt: iso(now()) };
    const after = transact((entries, lines) => {
      if (find(entries, key)) return null;
      const ended = store.history().findLast((row) => row.event === 'ended' && row.key === key);
      if (ended && ended.outcome !== 'stale') throw new PlaceGone(goneMessage(key));
      lines.push(line('rejoined', back));
      const next = entries.findIndex((entry) => sameMachine(entry, back) && !holding(entry) && entry.joinedAt > back.joinedAt);
      return next < 0 ? [...entries, back] : [...entries.slice(0, next), back, ...entries.slice(next)];
    });
    return find(after, key);
  }

  /** Ends the place of `key` as failed when the state allows it; the history line is written either way. */
  function failPlace(key) {
    try {
      end(key, 'failed');
      return;
    } catch {}
    const joined = store.history().findLast((row) => row.key === key && (row.event === 'joined' || row.event === 'rejoined'));
    if (!joined) return;
    try {
      store.log([line('ended', joined, { outcome: 'failed' })]);
    } catch {}
  }

  async function wait(key, { signal } = {}) {
    let seen = null;
    let wakeUp = null;
    const wake = () => wakeUp?.();
    const watcher = watch ? watch(dir, wake) : null;
    const stopListening = onWrite(dir, wake);
    const nap = () => new Promise((resolve) => {
      const cut = new AbortController();
      const done = () => {
        if (wakeUp !== done) return;
        wakeUp = null;
        cut.abort();
        signal?.removeEventListener('abort', done);
        resolve();
      };
      wakeUp = done;
      signal?.addEventListener('abort', done, { once: true });
      sleep(pollMs, cut.signal).then(done, done);
    });
    try {
      for (;;) {
        if (signal?.aborted) {
          end(key, 'stopped');
          throw abortError(signal);
        }
        const place = find(evaluate(), key) ?? (seen ? rejoin(key, seen) : null);
        if (!place) throw new PlaceGone(goneMessage(key));
        seen = place;
        if (holding(place)) return place;
        if (now() - Date.parse(place.heartbeatAt) >= WAITER_BEAT_MS) heartbeat(key, { minutes: place.minutes });
        await nap();
      }
    } catch (error) {
      if (!(error instanceof PlaceGone) && !signal?.aborted) failPlace(key);
      throw error;
    } finally {
      stopListening();
      watcher?.close();
    }
  }

  return {
    dir,
    now,
    oneAttempt: (request) => oneAttemptPlace({ resource: request.resource, exclusive: exclusiveOn(request.resource, request.exclusive) === true }, oneAttempt),
    sleep,
    machine,
    enqueue,
    enqueueChosen,
    /** The key of the place among `entries` a place asked for with `request` would run inside, as its join takes it. */
    within: (entries, request) => outerPlace(entries, request, inside),
    wait,
    join: (request, options) => wait(enqueue(request).key, options),
    heartbeat,
    mark,
    leave: (key) => end(key, 'stopped'),
    release: (key, outcome = 'done') => end(key, outcome),
    evaluate,
    /** The standing of every place, each with the name of its machine. */
    list: () => standings(evaluate(), now()).map((row) => ({ ...row, machine: machineOf(row) })),
  };
}
