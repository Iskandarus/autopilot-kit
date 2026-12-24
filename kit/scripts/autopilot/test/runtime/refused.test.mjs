import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ConfigError, loadConfig } from '../../config/load.mjs';
import { sandboxConfig, writeConfig } from '../config/support.mjs';
import { childEnvironment } from '../support/cli-shim.mjs';

const SKILL = fileURLToPath(new URL('../../skill.mjs', import.meta.url));
const REFUSAL = 'autopilot.config.json: runtime must be "claude-code".';

const loadedWith = (extra) => {
  const { root } = mainFolder();
  writeConfig(root, { ...sandboxConfig(), ...extra });
  return () => loadConfig(root);
};

for (const value of ['codex', 'Claude-Code', '', null, 1]) {
  test(`TC-runtime-session-02 the runtime ${JSON.stringify(value)} is refused without its value, and a step exits 2`, () => {
    assert.throws(loadedWith({ runtime: value }), (error) => error instanceof ConfigError && error.message === REFUSAL);

    const { cwd, env } = childEnvironment({ NODE_NO_WARNINGS: '1' }, { config: JSON.stringify({ ...sandboxConfig(), runtime: value }) });
    const child = spawnSync(process.execPath, [SKILL, 'continue', 'begun=1'], { cwd, env, encoding: 'utf8' });

    assert.equal(child.status, 2, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), { ok: false, reason: REFUSAL });
  });
}

test('TC-runtime-session-02 claude-code loads, and a configuration without the field loads the same', () => {
  assert.equal(loadedWith({ runtime: 'claude-code' })().runtime, 'claude-code');
  assert.deepEqual(loadedWith({})(), loadedWith({ runtime: 'claude-code' })());
});
