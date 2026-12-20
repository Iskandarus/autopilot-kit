// The world the session-side steps run in: a fake service, a stand-in for git, an open run journal and the session folders of the sandbox.

import { HOME, TEMP, mainFolder } from '../sandbox.mjs';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { projectName } from '../../../analyze/read/folders.mjs';
import { replacePriority } from '../../../process-tree/priority.mjs';
import { fakeGitHub } from '../fake-github.mjs';
import { withService } from '../fake-service.mjs';

export const closing = (status, handedOver) => ({ status, handedOver, agentsRunning: 0 });

export function fakeClock(start = '2026-10-18T12:00:00.000Z') {
  let at = new Date(start).getTime();
  return { now: () => at, sleep: async (ms) => { at += ms; } };
}

export function snapshot(...folders) {
  const files = {};
  const walk = (folder) => {
    if (!existsSync(folder)) return;
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) walk(path);
      else files[path] = readFileSync(path, 'utf8');
    }
  };
  folders.forEach(walk);
  return files;
}

export const listed = (folder, files) => Object.keys(files).map((path) => relative(folder, path).replace(/\\/g, '/')).sort();

export const EMPTY_JOURNAL = 'Status: running\n# Autopilot run 2026-10-18 11:00\n\n## Tasks in flight\n\n## Handoff\n';

export async function sessionWorld({ worktrees = {}, journalText = EMPTY_JOURNAL } = {}) {
  replacePriority({ set: () => {} });
  const order = [];
  return withService({ journal: order }, (service) => worldOf(service, order, { worktrees, journalText }));
}

function worldOf(service, order, { worktrees, journalText }) {
  const github = fakeGitHub({ worktrees });
  const { root, stateDir } = mainFolder();
  const runs = join(github.commonDir, 'autopilot');
  mkdirSync(runs, { recursive: true });
  const journal = join(runs, 'run-2026-10-18-1100.md');
  writeFileSync(journal, journalText);
  const name = projectName(dirname(github.commonDir));
  const projects = join(HOME, '.claude', 'projects', name);
  const temp = join(TEMP, 'claude', name);
  process.env.AUTOPILOT_API_URL = service.url;
  process.env.AUTOPILOT_API_TOKEN = service.token;
  return { service, github, root, stateDir, runs, journal, projects, temp, order };
}

const AGENT_USAGE = JSON.stringify({ type: 'assistant', message: { id: 'm-a', model: 'claude-sonnet-5-5', usage: { input_tokens: 100, output_tokens: 50 } } });

export function sessionLayout({ projects, temp }, session) {
  return {
    [join(projects, `${session}.jsonl`)]: '{"type":"user","timestamp":"2026-10-18T11:00:00.000Z","message":{"content":"Lead"}}\n',
    [join(projects, session, 'subagents', 'agent-a.jsonl')]: `{"type":"user","message":{"content":"Agent"}}\n${AGENT_USAGE}\n`,
    [join(projects, session, 'subagents', 'agent-a.meta.json')]: '{"agentType":"flutter"}',
    [join(projects, session, 'tool-results', 'x.txt')]: 'tool output',
    [join(temp, session, 'tasks', 'b.output')]: 'task output',
    [join(temp, session, 'scratchpad', 'n.md')]: 'scratch',
  };
}

export function write(files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}
