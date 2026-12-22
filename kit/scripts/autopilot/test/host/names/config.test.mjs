import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ConfigError, loadConfig } from '../../../config/load.mjs';
import { sandboxConfig, writeConfig } from '../../config/support.mjs';
import { ID, configWith, hostedProject } from '../support.mjs';

const SKILL = fileURLToPath(new URL('../../../skill.mjs', import.meta.url));
const RELAY_NAME_REFUSAL = 'autopilot.config.json: relayName is the old name of sessionName: rename it to sessionName.';

function hostSession(fields) {
  const { root } = hostedProject({ working: { ...configWith(), ...fields } });
  const { status, stdout } = spawnSync(process.execPath, [SKILL, 'host-session', ID, '1', 'start'], { cwd: root, encoding: 'utf8' });
  return { status, answer: JSON.parse(stdout) };
}

test('TC-run-host-names-06 sessionName alone names the sessions of the project', () => {
  const { status, answer } = hostSession({ sessionName: 'Docs' });

  assert.equal(status, 0);
  assert.equal(answer.name, 'Docs session 1 start 1a2b3c4d');
});

test('a sessionName the command line cannot carry is refused under its own name', () => {
  const { status, answer } = hostSession({ sessionName: 'a"b' });

  assert.equal(status, 2);
  assert.match(answer.reason, /^autopilot\.config\.json: sessionName must be 1 to 64 characters/);
});

for (const fields of [{ relayName: 'Docs' }, { relayName: 'Docs', sessionName: 'Docs' }, { relayName: 'a"b' }, { relayName: null }]) {
  const shown = JSON.stringify(fields).slice(1, -1);

  test(`TC-drop-the-old-host-names-05 loadConfig refuses ${shown} under the field relayName`, () => {
    const { root } = mainFolder();
    writeConfig(root, { ...sandboxConfig(), ...fields });

    assert.throws(() => loadConfig(root), (error) => error instanceof ConfigError && error.field === 'relayName' && error.message === RELAY_NAME_REFUSAL);
  });

  test(`TC-drop-the-old-host-names-05 host-session with ${shown} exits 2 with a reason that names sessionName and not the value`, () => {
    const { status, answer } = hostSession(fields);

    assert.equal(status, 2);
    assert.deepEqual(Object.keys(answer), ['ok', 'reason']);
    assert.equal(answer.ok, false);
    assert.ok(answer.reason.startsWith('autopilot.config.json: relayName '), answer.reason);
    assert.ok(answer.reason.includes('sessionName'), answer.reason);
    if (fields.relayName !== null) assert.equal(answer.reason.includes(fields.relayName), false, answer.reason);
    assert.equal(answer.reason, RELAY_NAME_REFUSAL.slice(0, -1));
  });
}

test('TC-drop-the-old-host-names-05 happy control: sessionName "Docs" alone names the session', () => {
  const { status, answer } = hostSession({ sessionName: 'Docs' });

  assert.equal(status, 0);
  assert.equal(answer.name, 'Docs session 1 start 1a2b3c4d');
});
