import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ID, configWith, hostedProject } from '../support.mjs';

const SKILL = fileURLToPath(new URL('../../../skill.mjs', import.meta.url));

function hostSession(fields) {
  const { root } = hostedProject({ working: { ...configWith(), ...fields } });
  const { status, stdout } = spawnSync(process.execPath, [SKILL, 'host-session', ID, '1', 'start'], { cwd: root, encoding: 'utf8' });
  return { status, answer: JSON.parse(stdout) };
}

for (const field of ['sessionName', 'relayName']) {
  test(`TC-run-host-names-06 ${field} alone names the sessions of the project`, () => {
    const { status, answer } = hostSession({ [field]: 'Docs' });

    assert.equal(status, 0);
    assert.equal(answer.name, 'Docs session 1 start 1a2b3c4d');
  });
}

test('TC-run-host-names-06 the two fields at once are refused with exit code 2 and a line that names both', () => {
  const { status, answer } = hostSession({ sessionName: 'Docs', relayName: 'Docs' });

  assert.equal(status, 2);
  assert.equal(answer.ok, false);
  assert.match(answer.reason, /^autopilot\.config\.json: relayName .*\bsessionName\b/);
});

test('a sessionName the command line cannot carry is refused under its own name', () => {
  const { status, answer } = hostSession({ sessionName: 'a"b' });

  assert.equal(status, 2);
  assert.match(answer.reason, /^autopilot\.config\.json: sessionName must be 1 to 64 characters/);
});
