// A stand-in for claude -p: logs its arguments and the prompt on its stdin, plays the next session of the plan in FAKE_CLAUDE_PLAN and prints a stream-json result.
// A plan is { log, sessions: [{ closing, exit, files, delayMs, holdPipesMs, rateLimit, apiErrorStatus, events, stderr, chunks }] }; "{session}" in a file path is the --session-id it was given;
// holdPipesMs leaves a process behind that keeps the output pipes open for that long and appends its pid to "<log>.held"; rateLimit is printed as a rate_limit_event, apiErrorStatus as a failed result;
// laterResults are the texts of further results printed after the first one (a second wake-up); terminalReason is added to the result; events are printed as stream lines after the first text, and chunks replace the whole stream with those raw writes.

import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const plan = JSON.parse(readFileSync(process.env.FAKE_CLAUDE_PLAN, 'utf8'));
const args = process.argv.slice(2);
const session = args[args.indexOf('--session-id') + 1];
const running = `${plan.log}.running`;
const index = existsSync(plan.log) ? readFileSync(plan.log, 'utf8').split('\n').filter(Boolean).length : 0;
const overlap = existsSync(running);
const prompt = await new Promise((resolve) => {
  let text = '';
  process.stdin.on('data', (chunk) => { text += chunk; });
  process.stdin.on('end', () => resolve(text));
});
writeFileSync(running, session);
appendFileSync(plan.log, `${JSON.stringify({ args, prompt, session, overlap, pid: process.pid, env: { AUTOPILOT_STALL_MINUTES: process.env.AUTOPILOT_STALL_MINUTES, AUTOPILOT_RELAY: process.env.AUTOPILOT_RELAY, CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: process.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS, GH_REPO: process.env.GH_REPO, AUTOPILOT_WORKTREES_ROOT: process.env.AUTOPILOT_WORKTREES_ROOT } })}\n`);

const step = plan.sessions[index] ?? { closing: null, exit: 1 };
for (const [path, content] of Object.entries(step.files ?? {})) {
  const file = path.replaceAll('{session}', session);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}
await new Promise((resolve) => { setTimeout(resolve, step.delayMs ?? 20); });

const print = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
for (const chunk of step.chunks ?? []) {
  process.stdout.write(chunk);
  await new Promise((resolve) => { setTimeout(resolve, 20); });
}
const plain = step.chunks === undefined;
if (plain) print({ type: 'system', subtype: 'init', session_id: session });
if (plain) print({ type: 'assistant', session_id: session, message: { content: [{ type: 'text', text: 'Working.' }] } });
for (const event of step.events ?? []) print(event);
if (step.stderr) process.stderr.write(step.stderr);
if (step.rateLimit) print({ type: 'rate_limit_event', rate_limit_info: step.rateLimit, session_id: session });
if (step.apiErrorStatus) print({ type: 'result', subtype: 'error_during_execution', is_error: true, api_error_status: step.apiErrorStatus, result: 'Limit reached.', session_id: session });
if (plain && step.closing !== undefined && (step.exit ?? 0) === 0) {
  const text = step.closing === null ? 'Done, without a closing line.' : `Batch over.\n${JSON.stringify(step.closing)}`;
  print({ type: 'result', subtype: 'success', is_error: false, result: text, ...(step.terminalReason ? { terminal_reason: step.terminalReason } : {}), session_id: session });
}
for (const text of step.laterResults ?? []) print({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: session });
if (step.holdPipesMs) {
  const held = spawn(process.execPath, ['-e', `setTimeout(() => {}, ${step.holdPipesMs})`], { stdio: ['ignore', 'inherit', 'inherit'], detached: true, windowsHide: true });
  appendFileSync(`${plan.log}.held`, `${held.pid}\n`);
  held.unref();
}
rmSync(running, { force: true });
process.exitCode = step.exit ?? 0;
