// Builds a run folder from plain data: a journal, a history file, events, session transcripts with their subagents and a kept record.

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyze } from '../../analyze/analyze.mjs';
import { PRICES } from './support.mjs';

export const SESSION = '22222222-aaaa-bbbb-cccc-000000000002';
const STEM = 'run-2026-10-20-0900';
const USAGE = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

const line = (value) => `${JSON.stringify(value)}\n`;

export function transcript({ prompt = 'Do the work.', folders = {} }) {
  let count = 0;
  const lines = Object.entries(folders).flatMap(([cwd, lines]) => Array.from({ length: lines }, () => {
    count += 1;
    return line({ type: 'assistant', cwd, message: { id: `msg-${count}`, model: 'claude-sonnet-5-5', usage: USAGE } });
  }));
  return line({ type: 'user', message: { role: 'user', content: prompt } }) + lines.join('');
}

export function buildRun({ journal = '', history = '', events = [], agents = [], kept, lead }) {
  const folder = mkdtempSync(join(tmpdir(), 'autopilot-attribution-'));
  const subagents = join(folder, 'project', SESSION, 'subagents');
  if (agents.length > 0) mkdirSync(subagents, { recursive: true });
  for (const agent of agents) {
    writeFileSync(join(subagents, `agent-${agent.id}.jsonl`), transcript(agent));
    writeFileSync(join(subagents, `agent-${agent.id}.meta.json`), JSON.stringify({ agentType: agent.role ?? 'ops', description: agent.description }));
  }
  mkdirSync(join(folder, 'project'), { recursive: true });
  if (lead) writeFileSync(join(folder, 'project', `${SESSION}.jsonl`), lead.map(line).join(''));
  writeFileSync(join(folder, `${STEM}.md`), `Status: finished\n# Autopilot run\n\n${journal}`);
  writeFileSync(join(folder, `${STEM}.history.md`), history);
  const all = [{ event: 'session_start', session: SESSION }, ...events];
  writeFileSync(join(folder, `${STEM}.events.jsonl`), all.map(line).join(''));
  if (kept) writeFileSync(join(folder, `${STEM}.subagents.json`), JSON.stringify(kept));
  return { folder, journal: join(folder, `${STEM}.md`), projects: join(folder, 'project'), keptFile: join(folder, `${STEM}.subagents.json`) };
}

export function analyzeBuilt(run) {
  const result = analyze(run.journal, { prices: PRICES, projects: run.projects });
  return { ...result, html: readFileSync(result.files.html, 'utf8'), md: readFileSync(result.files.md, 'utf8') };
}

export const taskOfAgents = (metrics) => Object.fromEntries(Object.entries(metrics.tasks).map(([key, task]) => [key, task.agents]));
