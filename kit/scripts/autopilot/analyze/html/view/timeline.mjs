// The timeline: the filter controls and one folded block per session, latest first, then the agents that belong to no session.

import { text } from '../../../service/texts.mjs';
import { escape } from '../format.mjs';
import { looseDetails, sessionDetails } from './session.mjs';

const SORTS = [['share', 'reportSortShare'], ['tokens', 'reportSortTokens'], ['requests', 'reportSortRequests']];

function controls(timeline) {
  const roles = [...new Set(timeline.flatMap((entry) => entry.agents.map((agent) => agent.role)))].sort();
  const chip = (filter, value, label) => `<button type="button" class="chip" data-filter="${filter}" data-value="${escape(value)}" aria-pressed="false">${escape(label)}</button>`;
  const roleChips = roles.map((role) => chip('role', role, role)).join('');
  const sortChips = SORTS.map(([key, label]) => chip('sort', key, text(label))).join('');
  const search = `<input type="search" aria-label="${escape(text('reportSearch'))}" placeholder="${escape(text('reportSearch'))}">`;
  const toggles = `<button type="button" class="chip" data-filter="handed" aria-pressed="false">${escape(text('reportOnlyHanded'))}</button><button type="button" class="chip" data-filter="expand">${escape(text('reportExpandAll'))}</button>`;
  return `<div class="controls" hidden>${search}<div class="chips">${roleChips}</div><div class="chips">${sortChips}${toggles}</div></div>`;
}

export function timelineSection(timeline, { metrics, titles }) {
  const sessions = timeline.filter((entry) => entry.id !== null);
  const loose = timeline.find((entry) => entry.id === null);
  const longest = Math.max(0, ...sessions.map((entry) => entry.durationMin ?? 0));
  const blocks = sessions.map((entry) => sessionDetails(entry, { longest, metrics, titles }));
  const empty = sessions.length === 0 ? [`<p class="muted">${escape(text('reportNoData'))}</p>`] : [];
  const list = [...empty, ...blocks, ...(loose ? [looseDetails(loose)] : [])].join('');
  return `<section><h2>${escape(text('reportSessions'))}</h2>${controls(timeline)}<div class="timeline">${list}</div></section>`;
}
