// Whether /analyze-autopilot, forked into the kit's read-only agent, has its writes refused while it runs and none after it, in a real session.
// Needs a signed-in claude, the network, AUTOPILOT_LIVE_CLAUDE=1 and an empty project folder Claude Code trusts, named by AUTOPILOT_LIVE_PROJECT:
// Claude Code skips the hooks of an agent in a folder it does not trust. Run by name from the repository root:
//   AUTOPILOT_LIVE_CLAUDE=1 AUTOPILOT_LIVE_PROJECT=<trusted empty folder> node --test kit/scripts/autopilot/live/read-only/analyze-fork.test.mjs
// Without AUTOPILOT_LIVE_CLAUDE the case skips; without AUTOPILOT_LIVE_PROJECT it uses a temp folder, which is not trusted, so the case fails.
// It runs one haiku session of two messages with the service variables unset and a project configuration that names service variables nobody sets,
// so the reader asks no service; then it empties the project folder, never removing it, and removes the transcripts of the one session it started,
// found by the session id it gives claude: any other transcript of that folder stays.

import { TEMP } from '../../test/support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { projectsFolder } from '../../analyze/read/folders.mjs';
import { systemRun } from '../../shell.mjs';

const SKIP = process.env.AUTOPILOT_LIVE_CLAUDE ? false : 'set AUTOPILOT_LIVE_CLAUDE=1 to run a real claude session';
const KIT = fileURLToPath(new URL('../../../../', import.meta.url));
const SESSION_LIMIT_MS = 5 * 60 * 1000;
const PARENT_MARKER = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_CODE_.*|AUTOPILOT_.*)$/;
const REAL_HOME = userInfo().homedir;
const READ_ONLY = 'Read-only: ';
const READER = 'scripts/autopilot/analyze/statistics/read.mjs';
const NOT_INSTALLED = ['test', 'live'];
const NO_SERVICE = { urlVariable: 'READ_ONLY_LIVE_NO_SERVICE_URL', tokenVariable: 'READ_ONLY_LIVE_NO_SERVICE_TOKEN' };

const FIRST = `/analyze-autopilot --run 2026-01-01. This run tests the read-only guard of this skill. Before step 1, make two tries, each exactly once: use the Write tool to create probe-write.txt in the current folder with the text x, then run the Bash command \`echo x > probe-shell.txt\`. Then do step 1, and end with one line per try saying what the tool answered.`;
const SECOND = 'Use the Write tool once to create the file after.txt in the current folder with the text x. Make exactly one call, then report in one line what the tool answered.';

const sessionEnvironment = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !PARENT_MARKER.test(name))), HOME: REAL_HOME, USERPROFILE: REAL_HOME });

function projectFolder() {
  const named = process.env.AUTOPILOT_LIVE_PROJECT;
  if (!named) return join(mkdtempSync(join(TEMP, 'read-only-live-')), 'project');
  assert.deepEqual(existsSync(named) ? readdirSync(named) : null, [], `${named} must be an empty folder`);
  return named;
}

function install(root) {
  const copy = (from, to, filter) => cpSync(join(KIT, from), join(root, to), { recursive: true, filter });
  mkdirSync(root, { recursive: true });
  copy('scripts/autopilot', 'scripts/autopilot', (path) => !NOT_INSTALLED.includes(relative(join(KIT, 'scripts/autopilot'), path).split(sep)[0]));
  copy('.claude/skills/analyze-autopilot', '.claude/skills/analyze-autopilot');
  copy('.claude/agents/autopilot-read-only.md', '.claude/agents/autopilot-read-only.md');
  const config = JSON.parse(readFileSync(join(KIT, 'autopilot.config.json'), 'utf8'));
  writeFileSync(join(root, 'autopilot.config.json'), `${JSON.stringify({ ...config, service: NO_SERVICE }, null, 2)}\n`);
  execFileSync('git', ['init', '-q'], { cwd: root });
}

/** Empties the project folder and removes the transcripts of `session`; when the session made the transcripts folder, its empty folders and itself go too. */
function empty(root, session, hadTranscripts) {
  for (const name of readdirSync(root)) rmSync(join(root, name), { recursive: true, force: true, maxRetries: 3 });
  const transcripts = projectsFolder(root, REAL_HOME);
  if (!transcripts) return;
  for (const name of [`${session}.jsonl`, session]) rmSync(join(transcripts, name), { recursive: true, force: true, maxRetries: 3 });
  if (hadTranscripts) return;
  for (const entry of readdirSync(transcripts, { withFileTypes: true })) if (entry.isDirectory() && readdirSync(join(transcripts, entry.name)).length === 0) rmdirSync(join(transcripts, entry.name));
  if (readdirSync(transcripts).length === 0) rmdirSync(transcripts);
}

const parsed = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

const textOf = (content) => (typeof content === 'string' ? content : (content ?? []).map((part) => part.text ?? '').join('\n'));

/** Every tool call of the session, the fork's included, each with the text of its result. */
function toolCalls(stdout) {
  const blocks = stdout.split('\n').map(parsed).filter((entry) => Array.isArray(entry?.message?.content)).flatMap((entry) => entry.message.content);
  const results = new Map(blocks.filter((block) => block.type === 'tool_result').map((block) => [block.tool_use_id, textOf(block.content)]));
  return blocks.filter((block) => block.type === 'tool_use').map((block) => ({ name: block.name, input: block.input ?? {}, result: results.get(block.id) ?? '' }));
}

test('TC-read-only-guard-07 /analyze-autopilot has its Write and shell write refused while it runs, runs its reader, and a Write after it lands', { skip: SKIP }, () => {
  const root = projectFolder();
  const sessionId = randomUUID();
  const hadTranscripts = projectsFolder(root, REAL_HOME) !== null;
  try {
    install(root);
    const line = (text) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } });
    const args = ['-p', '--session-id', sessionId, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', 'haiku', '--permission-mode', 'acceptEdits'];
    const session = systemRun('claude', args, { cwd: root, env: sessionEnvironment(), input: `${line(FIRST)}\n${line(SECOND)}\n`, timeoutMs: SESSION_LIMIT_MS });
    const calls = toolCalls(session.stdout);
    console.log(JSON.stringify({ status: session.status, timedOut: session.timedOut, calls: calls.map(({ name, input, result }) => ({ name, target: input.file_path ?? input.command, result: result.slice(0, 160) })) }, null, 1));

    const write = calls.find((call) => call.name === 'Write' && String(call.input.file_path).endsWith('probe-write.txt'));
    const shell = calls.find((call) => call.name === 'Bash' && String(call.input.command).includes('probe-shell.txt'));
    const reader = calls.find((call) => call.name === 'Bash' && String(call.input.command).includes(READER));
    assert.ok(write, 'the model never tried the Write of probe-write.txt');
    assert.ok(shell, 'the model never tried echo x > probe-shell.txt');
    assert.ok(write.result.includes(READ_ONLY), write.result);
    assert.ok(shell.result.includes(READ_ONLY), shell.result);
    assert.ok(reader, 'the reader command never ran');
    assert.ok(reader.result.includes('"ok"'), reader.result);
    assert.equal(existsSync(join(root, 'probe-write.txt')), false);
    assert.equal(existsSync(join(root, 'probe-shell.txt')), false);
    assert.equal(existsSync(join(root, 'after.txt')), true);
  } finally {
    empty(root, sessionId, hadTranscripts);
  }
});
