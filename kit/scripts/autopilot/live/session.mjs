// Runs one real claude -p session the way the relay starts it and records when each stdout line arrived.

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WAIT_CEILING_ENV, lastClosingLine, sessionArgs, sessionEnv, stopTree } from '../relay/session/run.mjs';
import { RELAY_ENV } from '../run/launch.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MINUTE = 60 * 1000;
const LOGS = join(ROOT, '.scratch');

export const minutes = (ms) => Math.round((ms / MINUTE) * 10) / 10;

const CHUNK_MINUTES = 5;
const BASH_TIMEOUT_MS = 600000;

export function agentChunks(agentMinutes) {
  const count = Math.ceil(agentMinutes / CHUNK_MINUTES);
  return { count, minutes: agentMinutes / count };
}

export function agentPrompt(agentMinutes) {
  const chunks = agentChunks(agentMinutes);
  const chunk = `node -e "setTimeout(() => {}, ${chunks.minutes * MINUTE})"`;
  return [
    'This is a timing check of a headless session. Follow the steps in order and do nothing else.',
    '1. Run this one command and print its output: node -e "console.log(\'SESSION=\' + process.env.CLAUDE_CODE_SESSION_ID)"',
    `2. Start exactly one background agent (the Agent tool with run_in_background true). Its only job: run the Bash tool exactly ${chunks.count} times, one after another, never at the same time and never in the background. Every call uses the command ${chunk} and the Bash tool's timeout parameter set to ${BASH_TIMEOUT_MS}. Do not shorten the command and do not change the number. When the last call has returned, the agent replies "done".`,
    '3. End your turn at once with the single word "waiting". Do not poll, sleep or wait yourself.',
    '4. When the agent finishes you are woken up. Then print as the last line of your answer exactly: {"status":"batch_done","handedOver":0,"agentsRunning":0}',
  ].join('\n');
}

export function liveSession({ ceilingMs, agentMinutes, timeoutMs = 30 * MINUTE, command = 'claude' }) {
  const id = randomUUID();
  const env = { ...sessionEnv({ AUTOPILOT_STALL_MINUTES: '30', [RELAY_ENV]: String(process.pid) }), ...(ceilingMs === 0 ? {} : { [WAIT_CEILING_ENV]: String(ceilingMs) }) };
  const started = Date.now();
  mkdirSync(LOGS, { recursive: true });
  const logPath = join(LOGS, `live-session-${id}.jsonl`);
  const lines = [];
  let stderr = '';
  let pending = '';
  return new Promise((resolve, reject) => {
    const child = spawn(command, sessionArgs(id), { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const stop = () => stopTree(child);
    const timer = setTimeout(stop, timeoutMs);
    process.once('exit', stop);
    child.on('error', (error) => {
      clearTimeout(timer);
      process.off('exit', stop);
      reject(error);
    });
    child.stdin.end(agentPrompt(agentMinutes));
    const record = (line) => {
      appendFileSync(logPath, `${line}\n`);
      lines.push({ at: Date.now() - started, entry: parsed(line) });
    };
    child.stdout.on('data', (chunk) => {
      const parts = `${pending}${chunk}`.split('\n');
      pending = parts.pop();
      for (const line of parts) {
        if (line.trim()) record(line);
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => {
      if (pending.trim()) record(pending);
      clearTimeout(timer);
      process.off('exit', stop);
      const results = lines.map(({ entry }) => entry).filter((entry) => entry?.type === 'result');
      const result = results.at(-1) ?? null;
      resolve({ id, logPath, code, stderr, lines, result, closing: lastClosingLine(results), endedAt: Date.now() - started });
    });
  });
}

function parsed(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function longestGap(lines) {
  let longest = { ms: 0, from: 0, to: 0 };
  for (let i = 1; i < lines.length; i += 1) {
    const ms = lines[i].at - lines[i - 1].at;
    if (ms > longest.ms) longest = { ms, from: lines[i - 1].at, to: lines[i].at };
  }
  return longest;
}

const textOf = (content) => (Array.isArray(content) ? content.map((part) => part?.text ?? '').join('\n') : String(content ?? ''));

const blocksOf = (entry) => (Array.isArray(entry?.message?.content) ? entry.message.content : []);

export function reportedSession(lines) {
  const entries = lines.map(({ entry }) => entry);
  const call = entries.flatMap(blocksOf).find((block) => block.type === 'tool_use' && block.name === 'Bash' && String(block.input?.command).includes('CLAUDE_CODE_SESSION_ID'));
  const result = entries.flatMap(blocksOf).find((block) => block.type === 'tool_result' && call && block.tool_use_id === call.id);
  return textOf(result?.content).match(/SESSION=([0-9a-f-]{36})/)?.[1] ?? null;
}

const lastLine = (text) => text.trim().split(/\r?\n/).at(-1) ?? '';

export function waitingAt(lines) {
  const waiting = lines.findLast(({ entry }) => entry?.type === 'assistant' && !entry.parent_tool_use_id && /^\W*waiting\W*$/i.test(lastLine(blocksOf(entry).filter((block) => block.type === 'text').map((block) => block.text).join('\n'))));
  return waiting?.at ?? null;
}
