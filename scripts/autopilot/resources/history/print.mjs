// The rows `resources history` prints: one per run, and one per place that no run names, read from the machine's history.

import { isCloud } from '../cloud/rules.mjs';
import { isWhole, kindName } from '../kinds.mjs';
import { PAST_EVENT } from '../past/record.mjs';

const PLACE_EVENTS = ['joined', 'admitted', 'rejoined', 'ended'];
const HOUR = 60 * 60 * 1000;
const EMPTY = 'No run in that window.';
const PAST_RESULT = 'past the queue';

const time = (at) => {
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? ms : null;
};
const between = (from, to) => (from !== null && to !== null && to >= from ? to - from : null);

/** The places of the history by key, each with its `joined`, `admitted` and `ended` lines. */
function placesOf(lines) {
  const places = new Map();
  for (const line of lines.filter((row) => PLACE_EVENTS.includes(row.event) && typeof row.key === 'string')) {
    const place = places.get(line.key) ?? {};
    if (line.event === 'ended') place.ended = line;
    else if (line.event === 'admitted') place.admitted = line;
    else place.joined ??= line;
    places.set(line.key, place);
  }
  return places;
}

function runsOf(lines) {
  const runs = new Map();
  for (const line of lines.filter((row) => (row.event === 'started' || row.event === 'finished') && typeof row.key === 'string')) {
    const run = runs.get(line.key) ?? {};
    run[line.event] = line;
    runs.set(line.key, run);
  }
  return runs;
}

function placeFields(place) {
  const entry = place?.joined ?? place?.admitted;
  if (!entry) return {};
  return { resource: entry.resource, placeKind: isCloud(entry.resource) && !isWhole(entry) ? null : kindName(entry) };
}

function row({ key, from, to, ms, waitMs, resource, placeKind, source, result, outcome, extras, what }) {
  const { holder, agent, project, kind, command } = source;
  return {
    key,
    from: from === null ? null : new Date(from).toISOString(),
    to: to === null ? null : new Date(to).toISOString(),
    ms: ms ?? null,
    waitMs: waitMs ?? null,
    resource: resource ?? null,
    placeKind: placeKind ?? null,
    holder: holder ?? null,
    agent: agent ?? null,
    project: project ?? null,
    kind: kind ?? null,
    what: what ?? null,
    command: command ?? null,
    result: result ?? null,
    outcome: outcome ?? null,
    ...extras,
  };
}

function runRow(key, { started, finished }, places) {
  const merged = { ...started, ...finished };
  const place = places.get(merged.place);
  const fields = placeFields(place);
  const end = finished ? time(finished.at) : null;
  const ms = Number.isFinite(finished?.ms) ? finished.ms : null;
  const from = time(started?.at) ?? (end !== null && ms !== null ? end - ms : null);
  const holds = !finished && place !== undefined && !place.ended;
  return row({
    key,
    from,
    to: end,
    ms: ms ?? between(from, end),
    waitMs: between(time(place?.joined?.at), time(place?.admitted?.at)),
    resource: merged.resource ?? fields.resource,
    placeKind: fields.placeKind,
    source: merged,
    result: finished?.result,
    outcome: place?.ended?.outcome,
    what: place?.joined?.what,
    extras: { exitCode: merged.exitCode ?? null, limitMs: merged.limitMs ?? null, capacity: merged.capacity ?? null, containerMs: merged.containerMs ?? null, holds },
  });
}

function placeRow(key, place) {
  const entry = place.joined ?? place.admitted;
  const from = time(entry.at);
  const admitted = time(place.admitted?.at);
  const to = time(place.ended?.at);
  return row({
    key,
    from,
    to,
    ms: between(admitted ?? from, to),
    waitMs: between(from, admitted),
    ...placeFields(place),
    source: entry,
    result: place.ended?.outcome,
    outcome: place.ended?.outcome,
    what: entry.what,
    extras: { holds: !place.ended },
  });
}

/** The row of a heavy check started past the queue: a time, who and the kind, with no place, length or end. */
const pastRow = (line) => row({ key: null, from: time(line.at), to: null, source: line, result: PAST_EVENT, extras: { holds: false } });

/** The rows of the history `lines` in the order of their start. */
export function rowsOf(lines) {
  const places = placesOf(lines);
  const runs = runsOf(lines);
  const named = new Set([...runs.values()].map((run) => (run.finished ?? run.started).place));
  const own = [...places].filter(([key, place]) => !named.has(key) && (place.joined ?? place.admitted)).map(([key, place]) => placeRow(key, place));
  const past = lines.filter((line) => line.event === PAST_EVENT).map(pastRow);
  const all = [...[...runs].map(([key, run]) => runRow(key, run, places)), ...own, ...past];
  return all.sort((a, b) => (Date.parse(a.from) || 0) - (Date.parse(b.from) || 0));
}

const has = (value, part) => String(value ?? '').toLowerCase().includes(String(part).toLowerCase());

/** The `rows` that the filters keep: `hours` back from `now` (none for all), `resource` and `project` as named, `holder` and `kind` as parts of the text. */
export function filtered(rows, { now, hours, resource, holder, project, kind }) {
  const since = hours === undefined ? -Infinity : now - hours * HOUR;
  return rows.filter((one) => (Date.parse(one.from) || 0) >= since
    && (resource === undefined || one.resource === resource)
    && (project === undefined || one.project === project)
    && (holder === undefined || has(one.holder, holder))
    && (kind === undefined || has(one.kind ?? one.what, kind)));
}

const pad = (value) => String(value).padStart(2, '0');

const clock = (iso) => {
  const date = new Date(iso);
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

const length = (ms) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}m${pad(seconds % 60)}s`;
};

/** The minutes of `ms`, to two decimals at most. */
const minutes = (ms) => Math.round(ms / 600) / 100;

function brackets(one) {
  const added = [];
  if (one.result === 'overLimit') added.push(`ended at ${minutes(one.limitMs ?? 3 * 60000)} min`);
  if (one.result === 'timedOut' && one.limitMs) added.push(`limit ${length(one.limitMs)}`);
  if (one.result === 'failed' && one.exitCode) added.push(`exit ${one.exitCode}`);
  if (one.capacity) added.push(one.capacity);
  if (Number.isFinite(one.containerMs)) added.push(`container ${length(one.containerMs)}`);
  return added.length ? ` [${added.join(', ')}]` : '';
}

function text(one) {
  const past = one.result === PAST_EVENT;
  const end = one.to ? clock(one.to) : past ? '-' : one.holds ? 'now' : 'no end';
  const place = one.resource ? `${one.resource}${one.placeKind ? ` ${one.placeKind}` : ''}` : 'no place';
  const who = `${one.holder ?? 'unnamed'}${one.agent ? ` / ${one.agent}` : ''}${one.project ? ` (${one.project})` : ''}`;
  const wait = one.waitMs === null ? '-' : `waited ${length(one.waitMs)}`;
  const own = one.ms === null ? '-' : length(one.ms);
  return `${one.from ? clock(one.from) : '?'} -> ${end}  ${own}  ${wait}  ${place}  ${who}  ${one.kind ?? one.what ?? '-'}  ${past ? PAST_RESULT : (one.result ?? '-')}${brackets(one)}`;
}

/** The lines `resources history` prints for `rows`, or the text for an empty window. */
export const printed = (rows, json) => (json ? JSON.stringify(rows) : rows.length === 0 ? EMPTY : rows.map(text).join('\n'));
