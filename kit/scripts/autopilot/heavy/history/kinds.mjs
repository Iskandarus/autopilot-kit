// The record of the kinds of free runs of a repository: where the last ones ran, how long they took, which the limit here stopped, and where the next one should go; all of it worked out from the finished lines.

import { isCloud } from '../../resources/cloud/rules.mjs';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WINDOW_MS = 14 * DAY_MS;
const LAST_RUNS = 5;
const VERDICTS = ['passed', 'failed', 'timedOut'];
const HERE_RESULTS = ['passed', 'failed', 'overLimit'];

const timeOf = (line) => Date.parse(line.at);
const inCloud = (line) => isCloud(line.resource ?? '') || String(line.machine ?? '').includes('/');
const roundedMinutes = (ms) => Math.round((ms / MINUTE_MS) * 10) / 10;

function median(values) {
  const sorted = [...values].sort((one, other) => one - other);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The time a counted run of `line` took: its own, or the limit that stopped it while that is not below `limitMs`; null when it does not count. */
function hereMs(line, limitMs) {
  if (!HERE_RESULTS.includes(line.result)) return null;
  if (line.result === 'overLimit') return limitMs !== null && Number.isFinite(line.limitMs) && line.limitMs >= limitMs ? line.limitMs : null;
  return Number.isFinite(line.ms) ? line.ms : null;
}

const lastOf = (items) => items.slice(-LAST_RUNS);

function hereOf(lines, limitMs) {
  const counted = lastOf(lines.flatMap((line) => { const ms = hereMs(line, limitMs); return ms === null ? [] : [{ ms, over: line.result === 'overLimit' }]; }));
  if (counted.length === 0) return null;
  const middle = median(counted.map(({ ms }) => ms));
  return { medianMs: middle, runs: counted.length, medianMinutes: roundedMinutes(middle), overLimit: counted.filter(({ over }) => over).length };
}

function cloudOf(lines) {
  const counted = lastOf(lines.filter((line) => VERDICTS.includes(line.result) && Number.isFinite(line.ms)));
  return counted.length === 0 ? null : { runs: counted.length, medianMinutes: roundedMinutes(median(counted.map((line) => line.ms))) };
}

function hereOnlyOf(here, cloud, now) {
  const why = here.filter((line) => line.why).at(-1);
  if (!why || now - timeOf(why) > WINDOW_MS) return null;
  const answered = cloud.some((line) => VERDICTS.includes(line.result) && timeOf(line) > timeOf(why));
  return answered ? null : { why: why.why, at: why.at };
}

function entryOf(kind, lines, { limitMs, now }) {
  const here = lines.filter((line) => !inCloud(line));
  const cloud = lines.filter(inCloud);
  const counted = hereOf(here, limitMs);
  const hereOnly = hereOnlyOf(here, cloud, now);
  const { medianMs, ...shown } = counted ?? {};
  const propose = !hereOnly && counted && limitMs !== null && medianMs >= limitMs ? 'cloud' : 'here';
  return { kind, here: counted ? shown : null, cloud: cloudOf(cloud), hereOnly, propose };
}

/** Every kind of the finished `lines` of one repository in the last 14 days, by kind, as `{ kind, here, cloud, hereOnly, propose }`; `limitMs` is today's limit here, null when there is none. */
export function kindsOf(lines, { limitMs = null, now = Date.now() } = {}) {
  const recent = lines.filter((line) => typeof line.kind === 'string' && Number.isFinite(timeOf(line)) && now - timeOf(line) <= WINDOW_MS);
  const kinds = [...new Set(recent.map((line) => line.kind))].sort();
  return kinds.map((kind) => entryOf(kind, recent.filter((line) => line.kind === kind), { limitMs, now }));
}

/** The age of the time `at` at `now` in words. */
export function ageOf(at, now) {
  const ms = Math.max(0, now - Date.parse(at));
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)} min`;
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)} h`;
  const days = Math.floor(ms / DAY_MS);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

const runsWord = (count) => (count === 1 ? 'the last run' : `the last ${count} runs`);

const hereWords = (entry, limitMs) => {
  const { here } = entry;
  const stopped = here.overLimit > 0 ? ` (${here.overLimit} stopped at the limit of ${limitMs / MINUTE_MS} min)` : '';
  return `${runsWord(here.runs)} of "${entry.kind}" here took ${here.medianMinutes} min${stopped}`;
};

const cloudWords = (entry) => (entry.cloud ? `in the cloud the last ${entry.cloud.runs === 1 ? 'one' : entry.cloud.runs} took ${entry.cloud.medianMinutes} min` : 'in the cloud it has no run yet');

/** The one line of a record that meets no conflict, for `stderr`. */
export function recordLine(entry, { now, limitMs }) {
  if (entry.hereOnly) return `"${entry.kind}" is recorded as here only: ${entry.hereOnly.why} (${ageOf(entry.hereOnly.at, now)} ago); it runs here to its own end`;
  if (!entry.here) return `"${entry.kind}" has no counted run here yet${entry.cloud ? `; ${cloudWords(entry)}` : ''}`;
  return `${hereWords(entry, limitMs)}${entry.cloud ? `; ${cloudWords(entry)}` : ''}`;
}

/** The refusal of a run here that the record sends to the cloud, with both ways on. */
export const toCloudText = (entry, limitMs) => `${hereWords(entry, limitMs)}; ${cloudWords(entry)}. Run it in the cloud with run cloud, or keep it here with --why "<reason>"`;

/** The refusal of a run in the cloud of a kind recorded as here only, with both ways on. */
export const toHereText = (entry, now) => `"${entry.kind}" is recorded as here only: ${entry.hereOnly.why} (${ageOf(entry.hereOnly.at, now)} ago). Run it here with run cpu, or send it to the cloud with --why "<reason>"`;

/** The line `resources kinds` prints for `entry`. */
export function kindLine(entry, now) {
  const here = entry.here ? `here ${entry.here.runs} runs, median ${entry.here.medianMinutes} min${entry.here.overLimit > 0 ? `, ${entry.here.overLimit} stopped at the limit` : ''}` : 'here no counted run';
  const cloud = entry.cloud ? `cloud ${entry.cloud.runs} runs, median ${entry.cloud.medianMinutes} min` : 'cloud no run';
  const only = entry.hereOnly ? `; here only: ${entry.hereOnly.why} (${ageOf(entry.hereOnly.at, now)} ago)` : '';
  return `${entry.kind}: ${here}; ${cloud}${only}; proposal: ${entry.propose}`;
}
