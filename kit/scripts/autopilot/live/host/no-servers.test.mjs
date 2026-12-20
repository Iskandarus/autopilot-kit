// What servers a real session loads with the MCP file host-session gives a project that has no .mcp.json, beside a control session without the two MCP flags.
// Needs a signed-in claude, the network and at least one MCP server of the user; it runs two sessions of one short turn. Run by name from the repository root:
//   AUTOPILOT_LIVE_CLAUDE=1 node --test kit/scripts/autopilot/live/host/no-servers.test.mjs
// Without AUTOPILOT_LIVE_CLAUDE the case skips. It prints counts only, never the name of a server or a tool, and removes the transcript folder of its temp project.
// A session stopped at its limit of 5 minutes can leave the processes of the user's servers running; end those by hand.

import { hostedProject, ARGS } from '../../test/host/support.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { userInfo } from 'node:os';
import { test } from 'node:test';
import { projectsFolder } from '../../analyze/read/folders.mjs';
import { systemRun } from '../../shell.mjs';

const SKIP = process.env.AUTOPILOT_LIVE_CLAUDE ? false : 'set AUTOPILOT_LIVE_CLAUDE=1 to run two real claude sessions';
const SESSION_LIMIT_MS = 5 * 60 * 1000;
const PARENT_MARKER = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_CODE_.*)$/;
const REAL_HOME = userInfo().homedir;

const sessionEnvironment = () => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !PARENT_MARKER.test(name))),
  HOME: REAL_HOME,
  USERPROFILE: REAL_HOME,
});

function parsed(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

/** Runs one session with the prompt "hi" and answers its exit code and how many servers and MCP tools its init line lists. */
function sessionCounts(label, root, settings, mcpFlags) {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'auto', '--settings', settings, ...mcpFlags];
  const { status, stdout, timedOut } = systemRun('claude', args, { cwd: root, env: sessionEnvironment(), input: 'hi', timeoutMs: SESSION_LIMIT_MS });
  const init = stdout.split('\n').map(parsed).find((entry) => entry?.type === 'system' && entry.subtype === 'init');
  const counts = { status, servers: init?.mcp_servers?.length, tools: init?.tools?.length, mcpTools: init?.tools?.filter((name) => name.startsWith('mcp__')).length };
  console.log(`${label}: ${JSON.stringify({ ...counts, timedOut, version: init?.claude_code_version })}`);
  return counts;
}

function removeTranscripts(root) {
  const folder = projectsFolder(root, REAL_HOME);
  if (folder) rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
}

test('TC-hosted-session-servers-04 a session with the MCP file of a project without .mcp.json lists no server and no MCP tool, and one without the flags lists the user\'s', { skip: SKIP }, async () => {
  const { root, hostSession } = hostedProject({ mcp: null });
  const { settings, mcpConfig } = await hostSession(...ARGS);
  try {
    const hosted = sessionCounts('with both flags', root, settings, ['--strict-mcp-config', '--mcp-config', mcpConfig]);
    const control = sessionCounts('without them', root, settings, []);

    assert.deepEqual([hosted.status, hosted.servers, hosted.mcpTools], [0, 0, 0]);
    assert.ok(control.servers >= 1, 'the control session lists no server, so this machine proves nothing');
  } finally {
    removeTranscripts(root);
  }
});
