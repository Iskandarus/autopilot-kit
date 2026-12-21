// The read-only guard's test world: a temporary project whose path holds a space, with .git/, kit/ and .scratch/, and the guard asked about one tool call.

import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decide } from '../../read-only/judge.mjs';

export { TEMP };

export const GUARD = fileURLToPath(new URL('../../read-only/guard.mjs', import.meta.url));
export const INPUT_UNREADABLE = 'Read-only: the hook input could not be read, so the call is refused.';
export const COMMAND_UNREADABLE = 'Read-only: the command could not be read, so it is refused.';
export const OPEN_TAIL = 'Writes are open only under .scratch/.';

export function project() {
  const root = join(mkdtempSync(join(TEMP, 'read-only-')), 'pro ject');
  for (const folder of ['.git', 'kit', '.scratch']) mkdirSync(join(root, folder), { recursive: true });
  return root;
}

export const hookInput = (cwd, tool, toolInput) => JSON.stringify({ session_id: 'session', transcript_path: join(cwd, 'transcript.jsonl'), cwd, hook_event_name: 'PreToolUse', tool_name: tool, tool_input: toolInput });

/** The guard's stdout for one tool call in `root`, with `.scratch` open unless `allow` says otherwise. */
export function ask(root, tool, toolInput, { allow = ['.scratch'], platform = process.platform, cwd = root, env = {} } = {}) {
  const args = allow.flatMap((folder) => ['--allow', folder]);
  return decide(hookInput(cwd, tool, toolInput), { args, env: { CLAUDE_PROJECT_DIR: root, ...env }, platform });
}

/** The reason of a denial, after checking that `stdout` is one in the shape Claude Code reads. */
export function denialReason(stdout) {
  assert.notEqual(stdout, '', 'the call was allowed');
  const answer = JSON.parse(stdout);
  assert.deepEqual(Object.keys(answer), ['hookSpecificOutput']);
  const { hookEventName, permissionDecision, permissionDecisionReason } = answer.hookSpecificOutput;
  assert.deepEqual([hookEventName, permissionDecision], ['PreToolUse', 'deny']);
  assert.match(permissionDecisionReason, /^Read-only: /);
  return permissionDecisionReason;
}

export const bash = (root, command, options) => ask(root, 'Bash', { command }, options);

export const powershell = (root, command, options) => ask(root, 'PowerShell', { command }, options);

/** Runs the guard as Claude Code does: a node process fed the hook input on stdin. */
export function runGuard(stdin, { args = ['--allow', '.scratch'], cwd = TEMP, env = {}, script = GUARD } = {}) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, input: stdin, encoding: 'utf8', env: { ...process.env, ...env }, windowsHide: true });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}
