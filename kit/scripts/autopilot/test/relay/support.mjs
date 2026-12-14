// The relay under test: a fake service, a stand-in for git, a planned stand-in for claude or for the window host, fake clocks and the session folders of the sandbox.

import { HOME, TEMP, mainFolder } from '../support/sandbox.mjs';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectName } from '../../analyze/read/folders.mjs';
import { replacePriority } from '../../process-tree/priority.mjs';
import { runRelay } from '../../relay.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { withService } from '../support/fake-service.mjs';
import { idleClock } from './idle/clock.mjs';
import { fakeWindowHost } from './interactive/fake-window.mjs';
import { folderProgress, until, watching } from './wait/wait.mjs';

export const FAKE_CLAUDE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'relay-drivers', 'fake-claude.mjs');

export const closing = (status, handedOver) => ({ status, handedOver, agentsRunning: 0 });

export { until };

export function fakeClock(start = '2026-10-18T12:00:00.000Z') {
  let at = new Date(start).getTime();
  return { now: () => at, sleep: async (ms) => { at += ms; } };
}

/** A fake clock whose sleep never returns once the service is closed, so a relay left retrying after its test parks instead of spinning. */
const parkedOnceClosed = (service, clock) => ({ ...clock, sleep: (ms) => (service.state.closed ? new Promise(() => {}) : clock.sleep(ms)) });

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

export async function relayHarness({ sessions, worktrees = {}, ids, journalText = EMPTY_JOURNAL, windows } = {}) {
  replacePriority({ set: () => {} });
  const order = [];
  return withService({ journal: order }, (service) => relayWorld(service, order, { sessions, worktrees, ids, journalText, windows }));
}

function relayWorld(service, order, { sessions, worktrees, ids, journalText, windows }) {
  const github = fakeGitHub({ worktrees });
  const { root, stateDir } = mainFolder();
  const runs = join(github.commonDir, 'autopilot');
  mkdirSync(runs, { recursive: true });
  const journal = join(runs, 'run-2026-10-18-1100.md');
  writeFileSync(journal, journalText);
  const name = projectName(dirname(github.commonDir));
  const projects = join(HOME, '.claude', 'projects', name);
  const temp = join(TEMP, 'claude', name);
  const log = join(dirname(github.commonDir), 'claude-calls.jsonl');
  const planFile = join(dirname(github.commonDir), 'claude-plan.json');
  const plan = (planned) => writeFileSync(planFile, JSON.stringify({ log, sessions: planned }));
  plan(sessions);
  process.env.FAKE_CLAUDE_PLAN = planFile;
  process.env.AUTOPILOT_API_URL = service.url;
  process.env.AUTOPILOT_API_TOKEN = service.token;
  watching(() => `${service.state.requests.length}|${folderProgress(HOME, dirname(github.commonDir), dirname(root))}`);
  const client = service.client();
  const counter = { polls: 0 };
  const pollWaiters = [];
  const polled = (count) => (counter.polls >= count ? Promise.resolve() : new Promise((resolve) => { pollWaiters.push({ count, resolve }); }));
  const watched = {
    ...client,
    events: (query = {}) => {
      if ((query.wait ?? 0) > 0) {
        counter.polls += 1;
        pollWaiters.filter((waiter) => waiter.count <= counter.polls).forEach((waiter) => waiter.resolve());
        order.push('poll');
      }
      return client.events(query);
    },
  };
  let latest = new Promise(() => {});
  const pollOrEnd = (finished = latest, count = 1) => Promise.race([polled(count), finished.then(() => { throw new Error('The relay ended before its owner poll.'); })]);
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  const queue = [...(ids ?? [])];
  const sessionClock = idleClock();
  const host = fakeWindowHost({ clock: sessionClock, projects, plans: windows ?? [], order });
  const interactive = windows ? { interactive: true, window: host, sessionClock } : {};
  const start = (options = {}) => (latest = runRelay(withoutUndefined({
    root,
    stateDir,
    service: watched,
    claude: [process.execPath, FAKE_CLAUDE],
    batch: 3,
    ...parkedOnceClosed(service, fakeClock()),
    terminal: { isTTY: false, ask: async () => { throw new Error('The relay asked on a standard input that is not a terminal.'); } },
    limitPollMs: 60 * 60 * 1000,
    log: (entry) => order.push(entry.session ? `${entry.event} ${entry.session}` : entry.event),
    ...(ids ? { newId: () => queue.shift() } : {}),
    ...interactive,
    ...options,
  })));
  return { service, github, root, stateDir, runs, journal, projects, temp, order, counter, polled, pollOrEnd, calls, plan, start, host, sessionClock };
}

const AGENT_USAGE = JSON.stringify({ type: 'assistant', message: { id: 'm-a', model: 'claude-sonnet-5-5', usage: { input_tokens: 100, output_tokens: 50 } } });

const withoutUndefined = (options) => Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));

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
