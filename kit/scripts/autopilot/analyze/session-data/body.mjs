// The data of one session in the service's format: when it started and ended, what its span handed over, merged and began, its limit rises and tasks, its figures, its row of the metrics, and the run's metrics beside them.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { limitSamples, limitUse } from '../limits.mjs';
import { PLAIN_ID } from '../read/folders.mjs';
import { spanOf } from '../sessions/span.mjs';
import { sessionTasks } from '../sessions/tasks.mjs';
import { shapedValue } from './shape.mjs';
import { sessionUsage } from './usage.mjs';

const END_REASON_LIMIT = 200;

const timeOf = (value) => (typeof value === 'string' ? Date.parse(value) : Number.NaN);
const times = (values) => values.map(timeOf).filter(Number.isFinite).sort((a, b) => a - b);
const earliest = (values) => times(values)[0];
const latest = (values) => times(values).at(-1);
const isoOrNull = (at) => (at === undefined ? null : new Date(at).toISOString());

function timestampOf(line) {
  try {
    return JSON.parse(line)?.timestamp;
  } catch {
    return undefined;
  }
}

function transcriptTimes(folder, session) {
  const file = join(folder, `${session}.jsonl`);
  if (!PLAIN_ID.test(session) || !existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').map(timestampOf);
}

/** The session's start: its session_start, else its earliest line in the events or its transcript; null when it has no line at all. */
export function startedAt(events, session, folder) {
  const own = events.filter((event) => event.session === session);
  const starts = own.filter((event) => event.event === 'session_start').map((event) => event.ts);
  const at = earliest(starts) ?? earliest([...own.map((event) => event.ts), ...transcriptTimes(folder, session)]);
  return isoOrNull(at);
}

/** The session's end: the latest line of its span, else of its own lines in the events or its transcript; null when it has no line at all. */
export function endedAt(events, session, folder) {
  const span = spanOf(events, session);
  if (span !== undefined) return isoOrNull(latest(span.map((event) => event.ts)));
  const own = events.filter((event) => event.session === session).map((event) => event.ts);
  return isoOrNull(latest([...own, ...transcriptTimes(folder, session)]));
}

const counted = (span) => span.reduce((counts, event) => ({ ...counts, [event.event]: (counts[event.event] ?? 0) + 1 }), {});
const cut = (reason) => (typeof reason === 'string' ? [...reason].slice(0, END_REASON_LIMIT).join('') : reason);

/** The session's figures under the analyzer's names, or undefined when it has no line at all and no start was passed. */
export function sessionSource({ metrics, events, work, folder }, { session, project, passedStart }) {
  const started = startedAt(events, session, folder) ?? (passedStart === undefined ? null : new Date(passedStart).toISOString());
  if (started === null) return undefined;
  const known = spanOf(events, session);
  const span = known ?? [];
  const distinct = (name) => new Set(span.filter((event) => event.event === name && event.issue !== undefined).map((event) => String(event.issue))).size;
  const rise = limitUse(span);
  const { run, ...runFigures } = metrics;
  const row = (metrics.sessions ?? []).find((entry) => entry.id === session) ?? {};
  return {
    ...row,
    endReason: cut(row.endReason),
    ...sessionUsage(events, session, work),
    sessionId: session,
    project,
    startedAt: started,
    endedAt: endedAt(events, session, folder),
    handed: distinct('ready'),
    merged: distinct('merged'),
    begun: distinct('begin'),
    rise5h: rise['5h'],
    rise7d: rise['7d'],
    ...(known === undefined ? {} : { events: counted(known), questions: span.filter((event) => event.event === 'ask').length, limitSamples: limitSamples(known) }),
    agents: (metrics.agentContexts ?? []).filter((agent) => agent.session === session),
    tasks: Object.fromEntries(sessionTasks(events, session, work)),
    run: { id: run, ...runFigures },
  };
}

export const sessionBody = ({ schema_version: version, schema }, source) => shapedValue({ schemaVersion: version, ...source }, schema);
