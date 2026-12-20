import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { install, lockOf, releaseSource, sampleProject } from '../support.mjs';

const ID = '1a2b3c4d-0000-4000-8000-000000000000';

test('TC-hosted-session-servers-03 an installed kit answers a missing .mcp.json with a file of its own that the lock lists', () => {
  const project = sampleProject();
  const installed = install(project, releaseSource().url);
  assert.equal(installed.code, 0, installed.stderr);
  rmSync(join(project, '.mcp.json'), { force: true });

  const child = spawnSync(process.execPath, [join(project, 'scripts', 'autopilot', 'skill.mjs'), 'host-session', ID, '1', 'start'], { cwd: project, encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  const { ok, mcpConfig, warnings } = JSON.parse(child.stdout);

  assert.equal(ok, true);
  assert.ok(warnings.includes('.mcp.json is missing'), warnings.join('\n'));
  assert.ok(mcpConfig, 'the answer names no MCP file');
  const path = relative(realpathSync.native(project), realpathSync.native(mcpConfig)).replaceAll('\\', '/');
  assert.ok(path in lockOf(project).files, `${path} is not in the lock`);
  assert.deepEqual(JSON.parse(readFileSync(mcpConfig, 'utf8')), { mcpServers: {} });
});
