// Builds a run folder of several sessions from plain data: events, a Lead transcript per session, its subagents and a kept record, and runs the analyzer on it.

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyze } from '../../../analyze/analyze.mjs';
import { PRICES } from '../support.mjs';

export const OPUS = 'claude-opus-5-5';
export const SONNET = 'claude-sonnet-5-5';
const STEM = 'run-2026-10-20-0900';

const line = (value) => `${JSON.stringify(value)}\n`;

const messages = (prefix, list) => list.map((entry, index) => line({
  type: 'assistant',
  ...(entry.sidechain ? { isSidechain: true } : {}),
  message: {
    id: entry.id ?? `${prefix}-${index}`,
    model: entry.model,
    content: entry.content ?? [],
    usage: { input_tokens: entry.input ?? 0, output_tokens: entry.output ?? 0, cache_creation_input_tokens: entry.cacheWrite ?? 0, cache_read_input_tokens: entry.cacheRead ?? 0 },
  },
})).join('');

export const at = (minute, second = 0) => `2026-10-20T${String(9 + Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:${String(second).padStart(2, '0')}.000Z`;

export const start = (session, minute) => ({ ts: at(minute), event: 'session_start', session });
export const ready = (issue, minute, extra = {}) => ({ ts: at(minute, 1), event: 'ready', issue, ...extra });
export const limits = (minute, five, week, reset = 1760630400) => ({ ts: at(minute, 2), event: 'limits', used: { '5h': five, '7d': week }, resets: { '5h': reset, '7d': 1761120000 } });
export const at3 = (event, minute, extra = {}) => ({ ts: at(minute, 3), event, ...extra });

const notification = (id) => line({ type: 'user', origin: { kind: 'task-notification' }, message: { role: 'user', content: `<task-notification>
<task-id>${id}</task-id>
<status>completed</status>
</task-notification>` } });

export function sessionRun({ sessions = [], events = [], journal = '', kept }) {
  const folder = mkdtempSync(join(tmpdir(), 'autopilot-sessions-'));
  const projects = join(folder, 'project');
  mkdirSync(projects, { recursive: true });
  for (const { id, lead, notices = [], agents = [] } of sessions) {
    if (lead) writeFileSync(join(projects, `${id}.jsonl`), line({ type: 'user', message: { role: 'user', content: 'Run.' } }) + notices.map(notification).join('') + messages(`lead-${id}`, lead));
    if (agents.length > 0) mkdirSync(join(projects, id, 'subagents'), { recursive: true });
    for (const agent of agents) {
      writeFileSync(join(projects, id, 'subagents', `agent-${agent.id}.jsonl`), line({ type: 'user', message: { role: 'user', content: 'Work.' } }) + messages(`agent-${agent.id}`, agent.messages));
      writeFileSync(join(projects, id, 'subagents', `agent-${agent.id}.meta.json`), JSON.stringify({ agentType: agent.role ?? 'ops' }));
    }
  }
  writeFileSync(join(folder, `${STEM}.md`), `Status: finished\n# Autopilot run\n\n${journal}`);
  writeFileSync(join(folder, `${STEM}.events.jsonl`), events.map(line).join(''));
  if (kept) writeFileSync(join(folder, `${STEM}.subagents.json`), JSON.stringify(kept));
  return { journal: join(folder, `${STEM}.md`), projects };
}

export function analyzeSessions(spec) {
  const run = sessionRun(spec);
  const result = analyze(run.journal, { prices: PRICES, projects: run.projects });
  return { ...result, md: readFileSync(result.files.md, 'utf8') };
}

export const taskJournal = (tasks) => `## State\n\n${tasks.map(({ issue, agents }) => `### ${issue} Task\n${agents.map((agent) => `- agent: ${agent} | ops | sonnet | 2026-10-20T09:00:00Z | 1\n`).join('')}`).join('\n')}`;
