// The record of the kinds of free runs of a repository: where the last ones ran, how long they took, which the limit here stopped, and where the next one should go; all of it worked out from the finished lines.

import { isCloud } from '../../resources/cloud/rules.mjs';
import { soonerPlace } from './sooner.mjs';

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
  if (counted.length === 0) return null;
  const middle = median(counted.map((line) => line.ms));
  return { medianMs: middle, runs: counted.length, medianMinutes: roundedMinutes(middle) };
}

const withoutMs = ({ medianMs, ...shown }) => shown;

/** The median times of the finished `lines` of one check in the last 14 days, here and on the cloud `machine` alone, in ms; null where no run counts. */
export function timesOf(lines, { machine, limitMs = null, now = Date.now() }) {
  const recent = lines.filter((line) => now - timeOf(line) <= WINDOW_MS);
  return {
    hereMs: hereOf(recent.filter((line) => !inCloud(line)), limitMs)?.medianMs ?? null,
    cloudMs: cloudOf(recent.filter((line) => line.machine === machine))?.medianMs ?? null,
  };
}

function hereOnlyOf(here, cloud, now) {
  const why = here.filter((line) => line.why).at(-1);
  if (!why || now - timeOf(why) > WINDOW_MS) return null;
  const answered = cloud.some((line) => VERDICTS.includes(line.result) && timeOf(line) > timeOf(why));
  return answered ? null : { why: why.why, at: why.at };
}

/** One kind as `{ entry, times, unsent }`: what is shown of it, its median times here and in the cloud in ms, null where no run counts, and whether its newest run here is one the cloud cannot take. */
function recordOf(kind, lines, { limitMs, now }) {
  const here = lines.filter((line) => !inCloud(line));
  const cloud = lines.filter(inCloud);
  const counted = hereOf(here, limitMs);
  const there = cloudOf(cloud);
  return {
    entry: { kind, here: counted && withoutMs(counted), cloud: there && withoutMs(there), hereOnly: hereOnlyOf(here, cloud, now) },
    times: { hereMs: counted?.medianMs ?? null, cloudMs: there?.medianMs ?? null },
    unsent: here.at(-1)?.unsent === true,
  };
}

/** Every kind of the finished `lines` of one repository in the last 14 days, by kind, as records. */
export function recordsOf(lines, { limitMs = null, now = Date.now() } = {}) {
  const recent = lines.filter((line) => typeof line.kind === 'string' && Number.isFinite(timeOf(line)) && now - timeOf(line) <= WINDOW_MS);
  const kinds = [...new Set(recent.map((line) => line.kind))].sort();
  return kinds.map((kind) => recordOf(kind, recent.filter((line) => line.kind === kind), { limitMs, now }));
}

/** Where the next run of the record goes as `{ to, by, aheadMs }` under `limitMs` and the standings `queues` `{ here, cloud }`; with no `queues` the limit alone sends it to the cloud. */
export function choiceOf({ entry, times }, { limitMs = null, queues = null }) {
  const stays = { to: 'here', by: null, aheadMs: 0 };
  if (entry.hereOnly || limitMs === null) return stays;
  if (queues) return soonerPlace({ ...queues, times, limitMs });
  return times.hereMs !== null && times.hereMs >= limitMs ? { to: 'cloud', by: 'limit', aheadMs: Infinity } : stays;
}

/** Every kind of the finished `lines` of one repository in the last 14 days, by kind, as `{ kind, here, cloud, hereOnly, propose }`; `limitMs` is today's limit here, null when there is none, and `queues` the standings of now, null when they are not weighed. */
export function kindsOf(lines, { limitMs = null, now = Date.now(), queues = null } = {}) {
  return recordsOf(lines, { limitMs, now }).map((record) => ({ ...record.entry, propose: record.unsent ? 'here' : choiceOf(record, { limitMs, queues }).to }));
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

const hereWords = (entry) => {
  const { here } = entry;
  const stopped = here.overLimit > 0 ? ` (${here.overLimit} stopped at the limit)` : '';
  return `${runsWord(here.runs)} of "${entry.kind}" here took ${here.medianMinutes} min${stopped}`;
};

const cloudWords = (entry) => (entry.cloud ? `in the cloud the last ${entry.cloud.runs === 1 ? 'one' : entry.cloud.runs} took ${entry.cloud.medianMinutes} min` : 'in the cloud it has no run yet');

/** The one line of a record that meets no conflict, for `stderr`. */
export function recordLine(entry, { now }) {
  if (entry.hereOnly) return `"${entry.kind}" is recorded as here only: ${entry.hereOnly.why} (${ageOf(entry.hereOnly.at, now)} ago); it runs here to its own end`;
  if (!entry.here) return `"${entry.kind}" has no counted run here yet${entry.cloud ? `; ${cloudWords(entry)}` : ''}`;
  return `${hereWords(entry)}${entry.cloud ? `; ${cloudWords(entry)}` : ''}`;
}

/** The `waits` of one more run in each queue now, `{ here, cloud }` in minutes, `cloud` null when its section cannot be read and absent for a project with no cloud; `waits` is null when the queues could not be read. */
function waitWords(waits) {
  if (!waits) return 'the queues of now could not be read';
  const { here, cloud } = waits;
  const there = cloud === null ? ', in the cloud it is not known' : ` and in ${cloud} min in the cloud`;
  return `now a place is expected in ${here} min here${cloud === undefined ? '' : there}`;
}

const startWords = (entry) => (entry.here ? hereWords(entry) : `"${entry.kind}" has no counted run here yet`);

/** When a run that joins now is expected to end in each place, empty unless both queues were weighed and both times are known. */
function endWords({ times: { hereMs, cloudMs } }, queues) {
  if (!queues || hereMs === null || cloudMs === null) return '';
  return `; an end is expected in ${roundedMinutes(queues.here.waitMs + hereMs)} min here and in ${roundedMinutes(queues.cloud.waitMs + cloudMs)} min in the cloud`;
}

const weighed = (record, { waits, queues }) => `${startWords(record.entry)}; ${cloudWords(record.entry)}; ${waitWords(waits)}${endWords(record, queues)}`;

/** Why the run is refused when the limit decided, whatever the sooner end or start points at. */
const limitWords = ({ choice }, limitMs) => (choice.by === 'limit' ? `; the run usually takes the limit of this computer (${roundedMinutes(limitMs)} min) or more` : '');

/** The refusal of a run here that the record sends to the cloud, with what the `look` at both queues saw and both ways on. */
export const toCloudText = (record, look, limitMs) => `${weighed(record, look)}${limitWords(record, limitMs)}. Run it in the cloud with run cloud, or keep it here with --why "<reason>", which keeps the kind here for 14 days`;

/** The refusal of a run in the cloud that is expected to end sooner here, with what the `look` at both queues saw and both ways on. */
export const soonerHereText = (record, look) => `${weighed(record, look)}. Run it here with run cpu, or send it to the cloud with --why "<reason>"`;

/** The refusal of a run in the cloud of a kind recorded as here only, with the `waits` in both queues and both ways on. */
export const toHereText = (entry, now, waits) => `"${entry.kind}" is recorded as here only: ${entry.hereOnly.why} (${ageOf(entry.hereOnly.at, now)} ago); ${waitWords(waits)}. Run it here with run cpu, or send it to the cloud with --why "<reason>"`;

/** The line `resources kinds` prints for `entry`, with the `waits` in both queues. */
export function kindLine(entry, now, waits) {
  const here = entry.here ? `here ${entry.here.runs} ${entry.here.runs === 1 ? 'run' : 'runs'}, median ${entry.here.medianMinutes} min${entry.here.overLimit > 0 ? `, ${entry.here.overLimit} stopped at the limit` : ''}` : 'here no counted run';
  const cloud = entry.cloud ? `cloud ${entry.cloud.runs} ${entry.cloud.runs === 1 ? 'run' : 'runs'}, median ${entry.cloud.medianMinutes} min` : 'cloud no run';
  const only = entry.hereOnly ? `; here only: ${entry.hereOnly.why} (${ageOf(entry.hereOnly.at, now)} ago)` : '';
  return `${entry.kind}: ${here}; ${cloud}${only}; ${waitWords(waits)}; proposal: ${entry.propose}`;
}
