import { TEMP, denialReason, hookInput, project } from './support.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { frontmatter } from './frontmatter.mjs';

const KIT = fileURLToPath(new URL('../../../../', import.meta.url));
const SKILL = '.claude/skills/analyze-autopilot/SKILL.md';
const GUARD_FOLDER = 'scripts/autopilot/read-only';
const GUARDED_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell', 'Monitor'];

const root = project();
const install = (path) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  cpSync(join(KIT, path), join(root, path), { recursive: true });
};

const skill = frontmatter(readFileSync(join(KIT, SKILL), 'utf8'));
const agentFile = `.claude/agents/${skill?.agent}.md`;
for (const path of [SKILL, agentFile, GUARD_FOLDER]) if (existsSync(join(KIT, path))) install(path);
const agent = existsSync(join(root, agentFile)) ? frontmatter(readFileSync(join(root, agentFile), 'utf8')) : null;
const entries = agent?.hooks?.PreToolUse ?? [];
const guardEntry = entries.find((item) => item.hooks?.some((hook) => hook.command === 'node'));
const hook = guardEntry?.hooks.find((item) => item.command === 'node');

function runHook(tool, toolInput) {
  const args = hook.args.map((arg) => arg.replaceAll('${CLAUDE_PROJECT_DIR}', root));
  const result = spawnSync(hook.command, args, { cwd: TEMP, input: hookInput(root, tool, toolInput), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root }, windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test('TC-read-only-guard-05 the skill forks into the agent file it names', () => {
  assert.equal(skill.context, 'fork');
  assert.equal(skill.background, false);
  assert.match(skill.agent ?? '', /^[\w-]+$/);
  assert.ok(existsSync(join(root, agentFile)), `${agentFile} is not in the kit`);
  assert.equal(agent.name, skill.agent);
});

test('TC-read-only-guard-05 the agent file declares the guard on every writing tool, blocking on failure, with no open folder', () => {
  assert.ok(guardEntry, 'no PreToolUse hook runs node');
  const matcher = new RegExp(`^(?:${guardEntry.matcher})$`);
  for (const tool of GUARDED_TOOLS) assert.ok(matcher.test(tool), `the matcher ${guardEntry.matcher} misses ${tool}`);
  assert.equal(hook.type, 'command');
  assert.deepEqual(hook.args, ['${CLAUDE_PROJECT_DIR}/scripts/autopilot/read-only/guard.mjs']);
  assert.equal(hook.timeout, 10);
  assert.equal(hook.onFailure, 'block');
  assert.ok(!hook.args.includes('--allow'));
});

test('TC-read-only-guard-05 the installed hook run from another folder denies a Write to .scratch and allows the reader and git rev-parse', () => {
  assert.equal(denialReason(runHook('Write', { file_path: join(root, '.scratch', 'a'), content: 'x' })), 'Read-only: Write to .scratch/a is refused. No folder is open to writes.');
  assert.equal(runHook('Bash', { command: 'node scripts/autopilot/analyze/statistics/read.mjs --run 2026-01-01' }), '');
  assert.equal(runHook('Bash', { command: 'git rev-parse --git-common-dir' }), '');
});
