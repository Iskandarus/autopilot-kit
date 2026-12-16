import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KIT_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const settings = JSON.parse(readFileSync(new URL('../../../settings.json', import.meta.url), 'utf8'));
const PROJECT_DIR = '${CLAUDE_PROJECT_DIR}/';

test('the settings run the past hook before every Bash and PowerShell call, in the background and with no shell', () => {
  const [entry, ...others] = settings.hooks.PreToolUse;

  assert.deepEqual(others, []);
  assert.equal(entry.matcher, 'Bash|PowerShell');
  assert.deepEqual(entry.hooks, [{ type: 'command', command: 'node', args: [`${PROJECT_DIR}scripts/autopilot/resources/past/hook.mjs`], timeout: 10, async: true }]);
});

test('the script the hook names is a file of the kit', () => {
  const [script] = settings.hooks.PreToolUse[0].hooks[0].args;

  assert.ok(existsSync(`${KIT_ROOT}${script.slice(PROJECT_DIR.length)}`));
});
