// Renders the metrics of a run as a Markdown report.

import { weekOnly } from './limits.mjs';

const COMPARISON = 'API-equivalent cost (comparison only, not the subscription price)';

const dollars = (cost) => (cost === null ? 'unpriced' : `$${cost.toFixed(4)}`);
const percent = (ratio) => (ratio === null ? 'n/a' : `${Math.round(ratio * 100)}%`);
const used = (value) => (value === null ? 'unknown' : `${value}%`);
const share = (value) => (value === null ? 'n/a' : `${value}%`);
const bySize = ([, a], [, b]) => (b.runShare ?? 0) - (a.runShare ?? 0);
const tokenCells = ({ tokens }) => [tokens.input, tokens.output, tokens.cacheWrite, tokens.cacheRead];
const limitsKnown = (metrics) => metrics.limit5h !== null || metrics.limit7d !== null;
const requests = (count) => (count ? `${count.only} of ${count.of}` : 'n/a');
const thousands = (tokens) => (Number.isFinite(tokens) ? (tokens / 1000).toFixed(1) : 'n/a');
const figure = (value) => (value === null ? 'n/a' : value);
const USAGE_UNKNOWN = 'Usage unknown: the runtime does not report it.';
const JOURNAL_ONLY = 'Lead requests spent only on the journal';
const FIVE_HOUR_COLUMNS = new Set(['Share of 5h limit', 'Lead share of 5h limit per task handed']);

function unassignedTable({ unassignedAgents }) {
  if (unassignedAgents.length === 0) return [];
  return [{ title: 'Unassigned agents', head: ['Agent', 'Role', 'Description'], rows: unassignedAgents.map(({ id, role, description }) => [id, role, description]) }];
}

function generalTable({ generalAgents = [] }) {
  if (generalAgents.length === 0) return [];
  const head = ['Agent', 'Task', 'Description', 'Share of 5h limit', 'Share of week limit', 'Share of run'];
  const rows = generalAgents.map((agent) => [agent.id, agent.task, agent.description, share(agent.share5h), share(agent.share7d), percent(agent.runShare)]);
  return [{ title: 'General-purpose agents', head, rows }];
}

function repeatTable({ repeatedQuestions = [] }) {
  if (repeatedQuestions.length === 0) return [];
  const rows = repeatedQuestions.map(({ task, question, decisions }) => [task, question, decisions.join('; ')]);
  return [{ title: 'Questions that may repeat a decision', head: ['Task', 'Question', 'Decisions sharing its words'], rows }];
}

function sessionTable({ sessions = [] }) {
  if (sessions.length === 0) return [];
  const context = [['start', 'at start'], ['peak', 'peak'], ['end', 'at end'], ['average', 'average']];
  const head = ['Session', 'Lead model', 'Handed', 'Lead share of 5h limit per task handed', 'Lead share of week limit per task handed', JOURNAL_ONLY, 'Rounds per task', 'Rejected by the Lead', 'Came back', ...context.map(([, label]) => `Lead context ${label}, k tokens`)];
  const rows = sessions.map((row) => [row.id, figure(row.leadModel), row.handed, share(row.leadShare5h), share(row.leadShare7d), requests(row.journalRequests), figure(row.rounds), row.rejected, row.cameBack, ...context.map(([key]) => thousands(row.leadContext?.[key]))]);
  return [{ title: 'Per session', head, rows }];
}

function agentTable({ agentContexts = [] }) {
  if (agentContexts.length === 0) return [];
  const head = ['Agent', 'Session', 'Task', 'Role', 'Requests', 'Peak context, k tokens', 'Context at last request, k tokens'];
  const rows = agentContexts.map((agent) => [agent.id, figure(agent.session), agent.task, agent.role, agent.requests, thousands(agent.peak), thousands(agent.last)]);
  return [{ title: 'Per agent', head, rows }];
}

function eventSessionTable({ sessions = [] }) {
  if (sessions.length === 0) return [];
  const head = ['Session', 'Handed', 'Rounds per task', 'Rejected by the Lead', 'Came back'];
  const rows = sessions.map((row) => [row.id, row.handed, figure(row.rounds), row.rejected, row.cameBack]);
  return [{ title: 'Per session', head, rows }];
}

function withoutFiveHour({ head, rows, ...table }) {
  const kept = head.flatMap((name, index) => (FIVE_HOUR_COLUMNS.has(name) ? [] : [index]));
  return { ...table, head: kept.map((index) => head[index]), rows: rows.map((row) => kept.map((index) => row[index])) };
}

export function tables(metrics) {
  if (metrics.usageUnknown) return [...eventSessionTable(metrics), ...repeatTable(metrics)];
  const head = (first, ...more) => [first, 'Share of 5h limit', 'Share of week limit', 'Share of run', 'Input', 'Output', 'Cache writes', 'Cache reads', COMPARISON, ...more];
  const row = (key, group, ...more) => [key, share(group.share5h), share(group.share7d), percent(group.runShare), ...tokenCells(group), dollars(group.cost), ...more];
  const rows = (record) => Object.entries(record).sort(bySize).map(([key, group]) => row(key, group));
  const all = [
    { title: 'Per task', head: head('Task', 'Questions', 'Rounds', 'Agents', 'Lead wake-ups'), rows: Object.entries(metrics.tasks).sort(bySize).map(([key, task]) => row(key, task, task.questions ?? 0, task.rounds, task.agents, task.wakeUps)) },
    { title: 'Per role', head: head('Role'), rows: rows(metrics.roles) },
    { title: 'Per model', head: head('Model'), rows: rows(metrics.models) },
    ...sessionTable(metrics),
    ...agentTable(metrics),
    ...unassignedTable(metrics),
    ...generalTable(metrics),
    ...repeatTable(metrics),
  ];
  return weekOnly(metrics.limit5h, metrics.limit7d) ? all.map(withoutFiveHour) : all;
}

function eventFacts(metrics) {
  return [
    ['Handed to the owner', metrics.handed],
    ['Merged', metrics.merged],
    ['Questions to the owner', metrics.questions ?? 0],
    ...(weekOnly(metrics.limit5h, metrics.limit7d) ? [] : [['5-hour limit used by the run', used(metrics.limit5h)]]),
    ['Weekly limit used by the run', used(metrics.limit7d)],
  ];
}

function facts(metrics) {
  if (metrics.usageUnknown) return [...eventFacts(metrics), ['Skipped lines', metrics.skippedLines]];
  return [
    ...eventFacts(metrics),
    ['Tokens: input, output, cache writes, cache reads', tokenCells(metrics).join(', ')],
    [COMPARISON, dollars(metrics.totalCost)],
    ['Lead share', percent(metrics.leadShare)],
    [JOURNAL_ONLY, requests(metrics.journalRequests)],
    ['Agents attributed by worktree, journal, prompt, none', Object.values(metrics.attribution).join(', ')],
    ['General-purpose agents', (metrics.generalAgents ?? []).length],
    ['Lead wake-ups by agents, by other background tasks', `${metrics.wakeUps.agents}, ${metrics.wakeUps.other}`],
    ['Interruptions', metrics.interruptions],
    ['Cache hits, Lead', percent(metrics.cacheHits.lead)],
    ['Cache hits, all', percent(metrics.cacheHits.all)],
    ['Unpriced models', metrics.unpriced.join(', ') || 'none'],
    ['Skipped lines', metrics.skippedLines],
  ];
}

function notes(metrics) {
  if (metrics.usageUnknown) return [USAGE_UNKNOWN];
  return [
    ...(limitsKnown(metrics) ? [] : ['Limits unknown: the shares are shares of the run.']),
    ...((metrics.sessions ?? []).length > 0 ? ['The per-session shares are estimates: the plan limit is account-wide, so the rise of a session is split by the share of the Lead in its cost.'] : []),
    ...(metrics.unpriced.length > 0 ? [`Unpriced models (${metrics.unpriced.join(', ')}): their cost and the shares of the groups holding them read low.`] : []),
  ];
}

export function markdownReport(metrics) {
  const list = facts(metrics).map(([name, value]) => `- ${name}: ${value}`).join('\n');
  const remarks = notes(metrics).map((note) => `${note}\n\n`).join('');
  const grids = tables(metrics).map(({ title, head, rows }) => {
    const line = (cells) => `| ${cells.join(' | ')} |`;
    return `## ${title}\n\n${line(head)}\n${line(head.map(() => '---'))}\n${rows.map(line).join('\n')}\n`;
  });
  return `# Autopilot run ${metrics.run}\n\n${list}\n\n${remarks}${grids.join('\n')}`;
}
