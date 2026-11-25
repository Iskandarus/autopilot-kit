// The four charts of the report: the limits over time, the weekly rise per session, the share of the run by role, and the top tasks.

import { text } from '../../../service/texts.mjs';
import { UNASSIGNED } from '../../attribute/attribute.mjs';
import { dateTimeOf, escape, issueLabel, percentOf, ratioPercent } from '../format.mjs';
import { chart } from './chart.mjs';
import { lineChart } from './line.mjs';

const TOP_TASKS = 8;
const PERCENT = 100;
const SHORT_ID = 8;

const weekKnown = (metrics) => metrics.limit7d !== null && metrics.limit7d !== undefined;
const bySizeDesc = (score) => ([, a], [, b]) => score(b) - score(a);

function weeklyChart(metrics) {
  const fallback = !weekKnown(metrics);
  const rows = (metrics.sessions ?? []).map((row) => ({
    label: row.startedAt ? dateTimeOf(row.startedAt) : row.id.slice(0, SHORT_ID),
    value: fallback ? (row.runShare ?? 0) * PERCENT : (row.used7d ?? 0),
    shown: fallback ? ratioPercent(row.runShare) : percentOf(row.used7d),
    href: `#s-${row.id.slice(0, SHORT_ID)}`,
  }));
  return chart({ id: 'week', title: text(fallback ? 'reportChartWeekRun' : 'reportChartWeek'), series: 1, rows });
}

function rolesChart(metrics) {
  const rows = Object.entries(metrics.roles).sort(bySizeDesc((group) => group.runShare ?? 0))
    .map(([role, group]) => ({ label: role, value: (group.runShare ?? 0) * PERCENT, shown: ratioPercent(group.runShare) }));
  return chart({ id: 'roles', title: text('reportChartRoles'), series: 2, rows });
}

function tasksChart(metrics, titles) {
  const fallback = !weekKnown(metrics);
  const score = (task) => (fallback ? (task.runShare ?? 0) * PERCENT : (task.share7d ?? 0));
  const rows = Object.entries(metrics.tasks).filter(([key, task]) => key !== UNASSIGNED && score(task) > 0).sort(bySizeDesc(score)).slice(0, TOP_TASKS)
    .map(([key, task]) => ({ label: issueLabel(key, titles), value: score(task), shown: fallback ? ratioPercent(task.runShare) : percentOf(task.share7d), href: `#t-${key}` }));
  return chart({ id: 'tasks', title: text(fallback ? 'reportChartTasksRun' : 'reportChartTasks'), series: 3, rows });
}

export function chartsSection(metrics, titles) {
  const cards = [lineChart(metrics), weeklyChart(metrics), rolesChart(metrics), tasksChart(metrics, titles)];
  return `<section><h2>${escape(text('reportCharts'))}</h2><div class="charts">${cards.join('')}</div></section>`;
}

