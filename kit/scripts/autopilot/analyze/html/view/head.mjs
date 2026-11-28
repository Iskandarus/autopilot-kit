// The head of the report: the run, its period, the latest session, and the tiles of the key figures.

import { text } from '../../../service/texts.mjs';
import { dateOf, dateTimeOf, escape, minutesOf, ratioPercent, unknown } from '../format.mjs';

const SHORT_ID = 8;
const END_REASONS = { batch: 'captionReasonBatch', nothing_left: 'captionReasonNothingLeft', stopped: 'captionReasonStopped' };

const weekKnown = (metrics) => metrics.limit7d !== null && metrics.limit7d !== undefined;
const startOf = (row) => (row.startedAt ? Date.parse(row.startedAt) : 0);
export function endText(end) {
  if (end === null || end === undefined) return text('reportEndUnknown');
  return END_REASONS[end] ? text(END_REASONS[end]) : text('captionReasonOther', { reason: end });
}

function periodOf(metrics) {
  const dates = (metrics.sessions ?? []).filter((row) => row.startedAt).map((row) => dateOf(row.startedAt)).sort();
  return { from: dates[0] ?? metrics.run, to: dates.at(-1) ?? metrics.run };
}

function latestBlock(metrics) {
  const latest = [...(metrics.sessions ?? [])].sort((a, b) => startOf(a) - startOf(b)).at(-1);
  if (latest === undefined) return '';
  const when = latest.startedAt ? text('reportWhen', { when: dateTimeOf(latest.startedAt) }) : unknown();
  const line = text('reportLatestLine', { when, duration: minutesOf(latest.durationMin), end: endText(latest.endReason), handed: latest.handed });
  return `<p class="card"><b>${escape(text('reportLatest'))}</b><br><a href="#s-${escape(latest.id.slice(0, SHORT_ID))}">${escape(line)}</a></p>`;
}

export function head(metrics) {
  const { from, to } = periodOf(metrics);
  const period = text('reportPeriod', { from, to, count: (metrics.sessions ?? []).length });
  return `<header><h1>${escape(text('reportTitle', { run: metrics.run }))}</h1><p class="muted">${escape(period)}</p>${latestBlock(metrics)}</header>`;
}

const journalOf = (metrics) => (metrics.journalRequests ? text('reportJournalCount', { only: metrics.journalRequests.only, of: metrics.journalRequests.of }) : 'n/a');

export function tiles(metrics) {
  const cost = metrics.totalCost === null ? text('reportUnpriced') : `$${metrics.totalCost.toFixed(2)}`;
  const items = [
    [metrics.merged, 'reportTileMerged'],
    [metrics.handed, 'reportTileHanded'],
    [metrics.questions ?? 0, 'reportTileQuestions'],
    [weekKnown(metrics) ? `${metrics.limit7d}%` : unknown(), 'reportTileWeek'],
    [cost, 'reportTileCost'],
    [ratioPercent(metrics.leadShare), 'reportTileLead'],
    [journalOf(metrics), 'reportTileJournal'],
  ];
  const tile = ([value, key]) => `<div class="tile"><b>${escape(value)}</b><span>${escape(text(key))}</span></div>`;
  return `<section class="tiles">${items.map(tile).join('')}</section>`;
}
