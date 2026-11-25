// One session of the timeline: a summary line and, opened, its figures, the tasks it handed and its agents.

import { text } from '../../../service/texts.mjs';
import { weekOnly } from '../../limits.mjs';
import { escape, issueLabel, minutesOf, percentOf, unknown } from '../format.mjs';
import { agentRow } from './agent.mjs';
import { endText } from './head.mjs';
import { taskMeta } from './tasks.mjs';

const PERCENT = 100;
const TONES = { batch: 'ok', nothing_left: 'ok', stopped: 'warn' };

const toneOf = (end) => (end === null ? 'idle' : (TONES[end] ?? 'bad'));
const riseOf = (value) => (value === null || value === undefined ? unknown() : `+${Math.round(value * 10) / 10}%`);

export function agentsBlock(agents) {
  const rows = agents.map(agentRow).join('');
  const empty = `<p class="agents-empty"${agents.length > 0 ? ' hidden' : ''}>${escape(text('reportNoData'))}</p>`;
  return `<h3>${escape(text('reportAgents'))}</h3><ul class="agents">${rows}</ul>${empty}`;
}

function handedBlock(session, metrics, titles) {
  const item = (key) => {
    const task = metrics.tasks[key];
    const meta = task && task.outcome ? `<div class="meta">${escape(taskMeta(task))}</div>` : '';
    return `<li class="card"><b>${escape(issueLabel(key, titles))}</b>${meta}</li>`;
  };
  const items = session.handedTasks.length > 0 ? session.handedTasks.map(item).join('') : `<li class="muted">${escape(text('reportNoData'))}</li>`;
  return `<h3>${escape(text('reportHandedTasks'))}</h3><ul class="rows">${items}</ul>`;
}

function summaryOf(session, longest) {
  const when = session.date === null ? unknown() : text('reportWhen', { when: `${session.date} ${session.time}` });
  const width = longest > 0 && session.durationMin !== null ? Math.max(Math.round((session.durationMin / longest) * PERCENT), 2) : 0;
  const end = `<span class="end ${toneOf(session.end)}"><i class="dot"></i>${escape(endText(session.end))}</span>`;
  return [
    `<span class="when">${escape(when)}</span>`,
    `<span class="dur">${escape(minutesOf(session.durationMin))}</span>`,
    end,
    `<span class="span"><i style="width:${width}%"></i></span>`,
    `<span class="rise">${escape(text('reportRise', { rise: riseOf(session.used7d) }))}</span>`,
  ].join('');
}

export function sessionDetails(session, { longest, metrics, titles }) {
  const figures = { model: session.leadModel ?? unknown(), handed: session.handed, week: percentOf(session.used7d) };
  const meta = weekOnly(session.used5h, session.used7d) ? text('reportSessionMetaWeek', figures) : text('reportSessionMeta', { ...figures, five: percentOf(session.used5h) });
  const body = `<p class="meta">${escape(meta)}</p>${handedBlock(session, metrics, titles)}${agentsBlock(session.agents)}<p class="muted uuid">${escape(session.id)}</p>`;
  return `<details class="session" id="s-${escape(session.short)}" data-handed="${session.handed}"><summary>${summaryOf(session, longest)}</summary><div class="body">${body}</div></details>`;
}

export function looseDetails(group) {
  const summary = `<span class="when">${escape(text('reportNoSession'))}</span><span class="dur">${escape(text('reportAgentCount', { count: group.agents.length }))}</span>`;
  return `<details class="group" id="s-none" data-handed="0"><summary>${summary}</summary><div class="body">${agentsBlock(group.agents)}</div></details>`;
}
