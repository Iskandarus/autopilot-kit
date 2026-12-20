#!/usr/bin/env node
// A live probe of an interactive relay session with Remote Control in a window of its own; usage in docs/workflow/autopilot/relay.md.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { projectName } from '../config/active.mjs';
import { SETTINGS } from '../relay/session/run.mjs';
import { agentPrompt } from './session.mjs';
import { endProcesses, hostOf, pseudoConsoles } from '../process-tree/table/processes.mjs';
import { agentTranscripts, closingEntry, longestGap, readEntries, repliedWith, shapesByKind } from './window/transcript.mjs';
import { ROOT, SPIKE, base, claudeCommandLine, endSession, observe, promptFile, record, startSession, stateOf, waitFor } from './window/watch.mjs';

const MINUTE = 60 * 1000;
const READY_TIMEOUT_MS = 4 * MINUTE;
const SETTLE_MS = 10000;
const PROJECT_MCP_SERVERS = Object.keys(JSON.parse(readFileSync(join(ROOT, '.mcp.json'), 'utf8')).mcpServers ?? {});
const BUSY_PROMPT = 'Run this one command with the Bash tool in the foreground, its timeout parameter set to 300000, and print its output: node -e "setTimeout(() => console.log(1), 240000)"';
export const READY_PROMPT = 'Reply with the single word READY and nothing else, then wait for the next message.';

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function hostIn(state) {
  try {
    return hostOf(pseudoConsoles(), state.tree, state.terminals);
  } catch (error) {
    return { terminal: null, reason: `the pseudo console windows could not be read: ${error.message.split('\n')[0]}`, consoles: [] };
  }
}

async function ready(session) {
  const state = await waitFor(session, (s) => repliedWith(s.entries, 'READY'), READY_TIMEOUT_MS);
  return { readyAfter: state.met ? state.sinceStart : null, readyState: stateOf(state), host: hostIn(state), commandLines: claudeCommandLine(session), seen: { ...session.seen } };
}

const inTree = (found, why) => ({ target: found ?? null, why: found ? why : 'not found in the tree' });

async function killOne(session, pick, label) {
  const opened = await ready(session);
  const { target, why } = pick(observe(session));
  const kill = target ? endProcesses([target], { tree: false }) : null;
  await pause(SETTLE_MS);
  const settled = stateOf(observe(session));
  const end = await endSession(session);
  const exitAfterKillMs = kill?.ended.length > 0 && session.exit ? session.exit.at - kill.at : null;
  return { ...opened, label, target, why, kill, exitAfterKillMs, settled, end };
}

function hostingTerminal(state) {
  const { terminal, reason } = hostIn(state);
  return { target: terminal, why: terminal ? reason : `not killed: ${reason}` };
}

const SCENARIOS = {
  async ping(session) {
    const opened = await ready(session);
    return { ...opened, end: await endSession(session) };
  },
  async agent(session) {
    const closing = await waitFor(session, (s) => closingEntry(s.entries), 30 * MINUTE);
    const entries = readEntries(session.transcript);
    const agents = agentTranscripts(session.cwd, session.id).map((path) => ({ path, gap: longestGap(readEntries(path)), shapes: shapesByKind(readEntries(path)) }));
    const result = { closingAfter: closing.met ? closing.sinceStart : null, seen: { ...session.seen }, mainGap: longestGap(entries), agents, shapes: shapesByKind(entries), commandLines: claudeCommandLine(session) };
    return { ...result, end: await endSession(session) };
  },
  async busy(session) {
    const working = await waitFor(session, (s) => s.tree.some((p) => /^node/i.test(p.name)), READY_TIMEOUT_MS);
    return { workingAfter: working.met ? working.sinceStart : null, seen: { ...session.seen }, commandLines: claudeCommandLine(session), end: await endSession(session) };
  },
  'kill-claude': (session) => killOne(session, (s) => inTree(s.tree.find((p) => p.pid === s.claudePid), 'the claude child of the root'), 'taskkill /F of the claude process only'),
  'kill-conhost': (session) => killOne(session, (s) => inTree(s.tree.find((p) => /^conhost/i.test(p.name) && p.ppid === s.claudePid), 'the console host child of claude'), 'taskkill /F of the console host in the tree only'),
  'kill-terminal': (session) => killOne(session, hostingTerminal, 'taskkill /F of the Windows Terminal process that hosts this session only'),
  async statusline(session) {
    const opened = await ready(session);
    await pause(MINUTE);
    return { ...opened, statusLine: statusLineLog(session.id), end: await endSession(session) };
  },
};

const STATUS_LOG = join(SPIKE, 'statusline.jsonl');

function statusLineLog(id) {
  try {
    return readFileSync(STATUS_LOG, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((entry) => entry.session === id);
  } catch {
    return [];
  }
}

function statusLine() {
  const logger = join(SPIKE, 'statusline-log.mjs');
  writeFileSync(logger, [
    "import { appendFileSync } from 'node:fs';",
    "let data = '';",
    "process.stdin.on('data', (chunk) => { data += chunk; }).on('end', () => {",
    '  let input = {};',
    '  try { input = JSON.parse(data); } catch {}',
    `  appendFileSync(${JSON.stringify(STATUS_LOG)}, JSON.stringify({ at: new Date().toISOString(), session: input.session_id, rateLimits: input.rate_limits ?? null }) + '\\n');`,
    "  console.log('spike status line');",
    '});',
  ].join('\n'));
  return { type: 'command', command: `node ${logger.replaceAll('\\', '/')}` };
}

export function probeSettings(scenario) {
  const settings = { ...JSON.parse(readFileSync(SETTINGS, 'utf8')), disabledMcpjsonServers: PROJECT_MCP_SERVERS, ...(scenario === 'statusline' ? { statusLine: statusLine() } : {}) };
  return record(`settings-${scenario}.json`, settings);
}

export async function runProbe(scenario, { minutes = 15, exact = false } = {}) {
  const run = SCENARIOS[scenario];
  if (!run) throw new Error(`unknown scenario ${scenario}; one of ${Object.keys(SCENARIOS).join(', ')}`);
  const prompts = { agent: () => promptFile(`agent-${minutes}`, agentPrompt(minutes)), busy: () => promptFile('busy', BUSY_PROMPT) };
  const prompt = prompts[scenario]?.() ?? READY_PROMPT;
  const settings = exact ? SETTINGS : probeSettings(scenario);
  const session = startSession({ name: `${projectName()} spike ${scenario}`, prompt, settings });
  const result = await run(session);
  const data = { ...base(session), scenario, finishedAt: new Date().toISOString(), exit: session.exit, limitWrites: session.limitWrites, ...result };
  return { path: record(`${scenario}-${session.id}.json`, data), data };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [scenario, ...rest] = process.argv.slice(2);
  const minutesAt = rest.indexOf('--minutes');
  const { path, data } = await runProbe(scenario, { minutes: minutesAt >= 0 ? Number(rest[minutesAt + 1]) : 15, exact: rest.includes('--exact-settings') });
  console.log(JSON.stringify({ path, exit: data.exit, readyAfter: data.readyAfter ?? null, closingAfter: data.closingAfter ?? null, gone: data.end?.gone ?? null }));
}
