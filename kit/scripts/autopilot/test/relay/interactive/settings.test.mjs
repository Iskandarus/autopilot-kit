import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { SETTINGS } from '../../../relay/session/run.mjs';

const REPOSITORY = join(import.meta.dirname, '..', '..', '..', '..', '..');
const STATUS_LINE = { type: 'command', command: 'node scripts/autopilot/parallel/limits.mjs' };

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

function assertAnswered(mcp, settings) {
  const answered = new Set([...(settings.disabledMcpjsonServers ?? []), ...(settings.enabledMcpjsonServers ?? [])]);
  const unanswered = Object.keys(mcp.mcpServers ?? {}).filter((name) => !answered.has(name));
  assert.deepEqual(unanswered, [], `the relay settings answer no question for the project MCP servers ${unanswered.join(', ')}`);
  assert.notEqual(settings.enableAllProjectMcpServers, true);
  assert.deepEqual(settings.statusLine, STATUS_LINE);
}

test('TC-relay-remote-control-05 the relay settings answer every project MCP server and name the limits status line', () => {
  const mcp = readJson(join(REPOSITORY, '.mcp.json'));
  const settings = readJson(SETTINGS);

  assert.deepEqual(Object.keys(mcp.mcpServers), ['roadmap']);
  assert.deepEqual(settings.disabledMcpjsonServers ?? settings.enabledMcpjsonServers, ['roadmap']);
  assertAnswered(mcp, settings);
});

test('TC-relay-remote-control-05 a project MCP server the relay settings do not answer fails the check and is named', () => {
  const mcp = readJson(join(REPOSITORY, '.mcp.json'));
  const fixture = { mcpServers: { ...mcp.mcpServers, extra: { type: 'http', url: 'http://localhost/mcp' } } };

  assert.throws(() => assertAnswered(fixture, readJson(SETTINGS)), (error) => error instanceof assert.AssertionError && /servers extra$/m.test(error.message));
});
