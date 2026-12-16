// The world of the hook cases: a sandbox project in a repository of its own, the machine's history in a folder of its own, the hook called in this process on a fixed clock or as the process Claude Code starts.

import { TEMP } from '../../support/temp.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { plainFolder } from '../../../heavy/catalogue/folder.mjs';
import { recordPast } from '../../../resources/past/record.mjs';
import { sandboxConfig, writeConfig } from '../../config/support.mjs';

export const HOOK = fileURLToPath(new URL('../../../resources/past/hook.mjs', import.meta.url));
export const NOW = '2026-12-16T09:30:00.000Z';
export const SESSION = '3f2a9c1e-0b5d-4c2a-9e61-7d8f0a1b2c3d';
const HOOK_WAIT_MS = 30000;

/** The sandbox configuration with `ruff check .` marked cheap, so `pytest -q` is its one heavy check. */
export function pastConfig() {
  const raw = sandboxConfig();
  raw.checks.areas[0].checks[0].cheap = true;
  return raw;
}

/** A project folder in a repository of its own with `config` as its configuration (none with null), and the machine's folder its history goes to. */
export function world({ config = pastConfig() } = {}) {
  const root = mkdtempSync(join(TEMP, 'past-project-'));
  execFileSync('git', ['init', '-q'], { cwd: root, stdio: 'ignore' });
  if (config !== null) writeConfig(root, config);
  const dir = mkdtempSync(join(TEMP, 'past-machine-'));
  return { root, dir, repo: plainFolder(root), env: { CLAUDE_PROJECT_DIR: root, AUTOPILOT_RESOURCES_DIR: dir } };
}

/** The JSON Claude Code gives a PreToolUse hook for `command` of `tool`. */
export const inputOf = (command, tool = 'Bash') => JSON.stringify({
  session_id: SESSION,
  transcript_path: 'transcript.jsonl',
  cwd: 'api',
  permission_mode: 'auto',
  hook_event_name: 'PreToolUse',
  tool_name: tool,
  tool_input: { command, description: 'a command' },
});

/** The hook called in this process on `world` at `NOW`. */
export const recordAt = (one, text) => recordPast(text, { env: one.env, now: () => Date.parse(NOW) });

/** The hook started as Claude Code starts it, with `text` on stdin: its exit code, stdout and stderr. */
export function runHook(one, text) {
  const ended = spawnSync(process.execPath, [HOOK], { input: text, env: { ...process.env, ...one.env }, encoding: 'utf8', timeout: HOOK_WAIT_MS, windowsHide: true });
  return { code: ended.status, stdout: ended.stdout, stderr: ended.stderr };
}

/** The month file of `month` in the machine folder `dir`. */
export const monthFile = (dir, month) => join(dir, 'resources-history', `${month}.jsonl`);

/** Every line the month files of `dir` hold, parsed; a month that is no file holds none. */
export function historyLines(dir) {
  const folder = join(dir, 'resources-history');
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.endsWith('.jsonl') && statSync(join(folder, name)).isFile())
    .flatMap((name) => readFileSync(join(folder, name), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)));
}

/** Makes the month file of `month` a folder, so it cannot be opened for writing. */
export const blockMonth = (dir, month) => mkdirSync(monthFile(dir, month), { recursive: true });
