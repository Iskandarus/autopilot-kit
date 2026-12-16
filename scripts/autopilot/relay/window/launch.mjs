// Opens an interactive claude session with Remote Control in a window of its own through a hidden cmd start line, for the relay and the probe.

import { spawn } from 'node:child_process';
import { modelArgs } from '../session/model.mjs';
import { SETTINGS } from '../session/run.mjs';

const DROPPED = /^(AUTOPILOT_|CLAUDE_CODE_|CLAUDECODE$|CLAUDE_PID$|CLAUDE_EFFORT$)/;
const UNSAFE_FOR_CMD = /["%^&|<>!\r\n]/;

export function windowEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !DROPPED.test(name.toUpperCase())));
}

export function claudeArgs({ name, id, prompt, settings = SETTINGS, model = null, mcp = [] }) {
  return ['--remote-control', name, '--session-id', id, ...mcp, '--permission-mode', 'auto', '--settings', settings, ...modelArgs(model), prompt];
}

function quoted(arg) {
  if (UNSAFE_FOR_CMD.test(arg)) throw new Error(`cannot pass through cmd start: ${JSON.stringify(arg)}`);
  return /[\s()]/.test(arg) || arg === '' ? `"${arg}"` : arg;
}

export function startLine({ title, command = 'claude', args, minimized = false }) {
  return `start ${quoted(title)}${minimized ? ' /MIN' : ''} /WAIT ${[command, ...args].map(quoted).join(' ')} & exit !errorlevel!`;
}

export function exitOf(child) {
  return new Promise((resolve) => {
    child.on('error', (error) => resolve({ code: null, error: error.message, at: Date.now() }));
    child.on('exit', (code, signal) => resolve({ code, signal, at: Date.now() }));
  });
}

export function spawnWindow({ line, cwd, env }) {
  const startedAt = Date.now();
  const child = spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/v:on', '/s', '/c', `"${line}"`], {
    cwd, env, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true,
  });
  return { pid: child.pid, line, startedAt, exited: exitOf(child) };
}

export function openWindow({ title, name, id, prompt, cwd, settings, command, model = null, env = process.env }) {
  const line = startLine({ title, command, args: claudeArgs({ name, id, prompt, settings, model }) });
  return spawnWindow({ line, cwd, env: windowEnv(env) });
}
