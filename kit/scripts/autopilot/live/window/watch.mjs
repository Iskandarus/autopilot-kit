// One probe session: its window opened, its tree, windows and transcript observed, its state recorded and its tree ended.

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openWindow } from '../../relay/window/launch.mjs';
import { bornAfter, brief, bySession, createdOf, endProcesses, snapshot, treeOf, windowsOf } from '../../process-tree/table/processes.mjs';
import { lastEntries, readEntries, transcriptPath } from './transcript.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
export const SPIKE = join(ROOT, '.scratch', 'spike');
const LIMITS = join(homedir(), '.claude', 'autopilot-limits.json');
const POLL_MS = 2000;
const GONE_WAIT_MS = 15000;
const TERMINAL = 'WindowsTerminal.exe';

const processKey = (p) => `${p.pid}@${p.created}`;
const identity = ({ pid, created }) => ({ pid, created });
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const seconds = (ms) => Math.round(ms / 100) / 10;

export function record(file, data) {
  mkdirSync(SPIKE, { recursive: true });
  const path = join(SPIKE, file);
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
  return path;
}

export function promptFile(slug, text) {
  record(`prompt-${slug}.json`, { text });
  writeFileSync(join(SPIKE, `prompt-${slug}.md`), `${text}\n`);
  return `Read the file .scratch/spike/prompt-${slug}.md and follow its steps exactly.`;
}

export function startSession({ name, prompt, cwd = ROOT, settings }) {
  const id = randomUUID();
  const baseline = snapshot();
  const window = openWindow({ title: name, name, id, prompt, cwd, settings });
  window.created = createdOf(snapshot(), window.pid, window.startedAt);
  const session = { id, name, cwd, baseline, window, root: { pid: window.pid, created: window.created }, transcript: transcriptPath(cwd, id), exit: null, limitWrites: [], seen: {}, known: new Set() };
  window.exited.then((exit) => { session.exit = { ...exit, sinceStart: seconds(exit.at - window.startedAt) }; });
  return session;
}

function noteLimits(session) {
  if (!existsSync(LIMITS)) return;
  const mtime = statSync(LIMITS).mtimeMs;
  if (session.limitWrites.at(-1)?.mtime === mtime) return;
  let saved = null;
  try {
    saved = JSON.parse(readFileSync(LIMITS, 'utf8'));
  } catch {
    saved = null;
  }
  session.limitWrites.push({ mtime, at: new Date(mtime).toISOString(), savedAt: saved?.at ?? null, windows: Object.keys(saved?.rateLimits ?? {}) });
}

export function observe(session) {
  const list = snapshot();
  const tree = treeOf(list, session.root);
  const terminals = bornAfter(list, session.baseline, session.window.startedAt - 1000, TERMINAL);
  const entries = readEntries(session.transcript);
  noteLimits(session);
  for (const p of tree) session.known.add(processKey(p));
  const claude = tree.find((p) => /^claude/i.test(p.name) && p.ppid === session.window.pid) ?? null;
  const since = seconds(Date.now() - session.window.startedAt);
  if (claude) session.seen.claude ??= since;
  if (entries.length > 0) session.seen.transcript ??= since;
  return {
    at: new Date().toISOString(), sinceStart: since, exit: session.exit, claudePid: claude?.pid ?? null,
    tree: brief(tree), terminals: brief(terminals), windows: windowsOf([...tree, ...terminals], session.name),
    survivors: brief(list.filter((p) => session.known.has(processKey(p)))), leftOver: brief(bySession(list, session.id)), entries,
  };
}

export const stateOf = ({ entries, ...state }) => ({ ...state, transcriptEntries: entries.length, lastEntries: lastEntries(entries) });

export async function waitFor(session, test, timeoutMs) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const state = observe(session);
    if (test(state) || Date.now() >= until) return { ...state, met: Boolean(test(state)) };
    await pause(POLL_MS);
  }
}

export async function exitOf(session, timeoutMs = 5000) {
  await Promise.race([session.window.exited, pause(timeoutMs)]);
  await pause(0);
  return session.exit;
}

export async function endSession(session) {
  const before = observe(session);
  const kills = [endProcesses([session.root])];
  const gone = (state) => state.survivors.length === 0 && state.leftOver.length === 0 && state.windows.length === 0;
  let after = await waitFor(session, gone, GONE_WAIT_MS);
  const orphans = [...after.survivors, ...after.leftOver.filter((p) => !after.survivors.some((s) => processKey(s) === processKey(p)))];
  if (orphans.length > 0) {
    kills.push(endProcesses(orphans.map(identity)));
    after = await waitFor(session, gone, GONE_WAIT_MS);
  }
  await exitOf(session);
  return { kills, before: stateOf(before), after: stateOf(after), gone: after.met };
}

export function claudeCommandLine(session) {
  return bySession(snapshot(), session.id).map((p) => ({ pid: p.pid, commandLine: p.commandLine }));
}

export const base = (session) => ({ id: session.id, name: session.name, cwd: session.cwd, transcript: session.transcript, line: session.window.line, cmdPid: session.window.pid, cmdCreated: session.window.created, startedAt: new Date(session.window.startedAt).toISOString() });
