// What was done as a compact table per outcome: one row per task, the rows past the tenth behind a native show-all fold.

import { text } from '../../../../service/texts.mjs';
import { escape, issueLabel, ratioPercent } from '../../format.mjs';
import { doneView } from './groups.mjs';

const VISIBLE_ROWS = 10;
const OUTCOME_LABELS = { merged: 'reportOutcomeMerged', waiting: 'reportOutcomeWaiting', sent_back: 'reportOutcomeSentBack', in_progress: 'reportOutcomeProgress' };
const COLUMNS = ['reportColTask', 'reportColPr', 'reportColOutcome', 'reportColRounds', 'reportColQuestions', 'reportColShareRun'];

function rowOf({ key, task }, titles) {
  const pr = task.pr === null || task.pr === undefined ? text('reportNoPr') : `PR ${task.pr}`;
  const outcome = OUTCOME_LABELS[task.outcome] ? text(OUTCOME_LABELS[task.outcome]) : text('reportNone');
  const cells = [issueLabel(key, titles), pr, outcome, task.rounds, task.questions ?? 0, ratioPercent(task.runShare)];
  const tds = cells.map((cell, index) => `<td data-label="${escape(text(COLUMNS[index]))}">${escape(cell)}</td>`).join('');
  return `<tr id="t-${escape(key)}">${tds}</tr>`;
}

function tableOf(rows, titles) {
  const head = COLUMNS.map((key) => `<th>${escape(text(key))}</th>`).join('');
  return `<table class="done"><thead><tr>${head}</tr></thead><tbody>${rows.map((row) => rowOf(row, titles)).join('')}</tbody></table>`;
}

function groupBody(group, titles) {
  const shown = group.rows.slice(0, VISIBLE_ROWS);
  const rest = group.rows.slice(VISIBLE_ROWS);
  const more = rest.length > 0 ? `<details class="more"><summary>${escape(text('reportShowAll', { count: rest.length }))}</summary>${tableOf(rest, titles)}</details>` : '';
  return tableOf(shown, titles) + more;
}

function groupHtml(group, titles) {
  const heading = `${escape(text(group.label))} <span class="count">${group.count}</span>`;
  if (group.folded) return `<details class="group-done"><summary>${heading}</summary>${groupBody(group, titles)}</details>`;
  return `<div class="group-done"><h3>${heading}</h3>${groupBody(group, titles)}</div>`;
}

export function doneSection(metrics, titles) {
  const groups = doneView(metrics.tasks).map((group) => groupHtml(group, titles)).join('');
  return `<section><h2>${escape(text('reportDone'))}</h2>${groups || `<p class="muted">${escape(text('reportNoData'))}</p>`}</section>`;
}
