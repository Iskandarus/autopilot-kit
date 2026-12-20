import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { childEnvironment } from '../../support/cli-shim.mjs';

const SKILL = fileURLToPath(new URL('../../../skill.mjs', import.meta.url));
const run = promisify(execFile);
const SERVICE = { AUTOPILOT_API_URL: 'http://127.0.0.1:9', AUTOPILOT_API_TOKEN: 'unused' };

async function cleanup(extra) {
  const { cwd, env } = childEnvironment({ ...SERVICE, ...extra });
  delete env.AUTOPILOT_RELAY;
  Object.assign(env, extra);
  try {
    const { stdout } = await run(process.execPath, [SKILL, 'cleanup', 'S1'], { cwd, env });
    return JSON.parse(stdout);
  } catch (error) {
    return JSON.parse(error.stdout);
  }
}

test('cleanup S1 run as a process with AUTOPILOT_RELAY set is refused as a relay session and sends and deletes nothing', async () => {
  const printed = await cleanup({ AUTOPILOT_RELAY: '4242' });

  assert.equal(printed.ok, false);
  assert.equal(printed.cleared, false);
  assert.match(printed.reason, /^A relay session does not run cleanup: .* Nothing was sent or deleted\.$/);
});

test('cleanup S1 run as a process without AUTOPILOT_RELAY is not refused as a relay session', async () => {
  const printed = await cleanup({});

  assert.equal(printed.ok, false);
  assert.doesNotMatch(printed.reason, /relay session/i);
});
