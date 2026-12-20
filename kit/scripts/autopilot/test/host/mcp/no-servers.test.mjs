import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { useConfig } from '../../../config/active.mjs';
import { SETTINGS } from '../../../host/settings.mjs';
import { writeFiles } from '../../config/support.mjs';
import { ARGS, ROADMAP_MCP, hostedProject } from '../support.mjs';

const SKILL = fileURLToPath(new URL('../../../skill.mjs', import.meta.url));
const NO_SERVERS = fileURLToPath(new URL('../../../host/no-servers.json', import.meta.url));
const NO_ROADMAP = '.mcp.json has no roadmap server';

afterEach(() => useConfig(null));

function commandLine(root) {
  const child = spawnSync(process.execPath, [SKILL, 'host-session', ...ARGS], { cwd: root, encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
}

test('TC-hosted-session-servers-01 a project with no .mcp.json gets the path of a file with an empty list of servers, and its own file once it names the roadmap server', () => {
  const { root } = hostedProject({ mcp: null });

  const { mcpConfig, ...rest } = commandLine(root);

  assert.deepEqual(rest, { ok: true, name: 'example-sandbox session 3 continue 1a2b3c4d', settings: SETTINGS, warnings: ['.mcp.json is missing'] });
  assert.equal(mcpConfig, NO_SERVERS);
  assert.equal(isAbsolute(mcpConfig), true);
  assert.deepEqual(JSON.parse(readFileSync(mcpConfig, 'utf8')), { mcpServers: {} });
  assert.equal(existsSync(join(root, '.mcp.json')), false);

  writeFiles(root, { '.mcp.json': ROADMAP_MCP });
  const usable = commandLine(root);

  assert.equal(join(usable.mcpConfig), join(root, '.mcp.json'));
  assert.deepEqual(usable.warnings, []);
});

for (const [name, mcp, warning] of [
  ['another server alone', '{"mcpServers":{"figma":{"command":"figma-server"}}}', NO_ROADMAP],
  ['a list of names', '{"mcpServers":["roadmap"]}', NO_ROADMAP],
  ['{}', '{}', NO_ROADMAP],
  ['[]', '[]', NO_ROADMAP],
  ['null', 'null', NO_ROADMAP],
  ['an empty file', '', '.mcp.json is not valid JSON'],
]) {
  test(`TC-hosted-session-servers-02 a .mcp.json of ${name} gives the kit's file with no servers and the one warning ${warning}`, async () => {
    const answer = await hostedProject({ mcp }).hostSession(...ARGS);

    assert.deepEqual([answer.ok, answer.mcpConfig, answer.warnings], [true, NO_SERVERS, [warning]]);
  });
}

test('TC-hosted-session-servers-02 a folder named .mcp.json gives the kit\'s file with no servers and one warning that it cannot be read', async () => {
  const project = hostedProject({ mcp: null });
  mkdirSync(join(project.root, '.mcp.json'));

  const answer = await project.hostSession(...ARGS);

  assert.deepEqual([answer.ok, answer.mcpConfig, answer.warnings.length], [true, NO_SERVERS, 1]);
  assert.match(answer.warnings[0], /^\.mcp\.json cannot be read: \w+$/);
});
