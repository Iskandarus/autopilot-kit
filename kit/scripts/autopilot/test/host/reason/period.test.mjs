import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { useConfig } from '../../../config/active.mjs';
import { text } from '../../../service/texts.mjs';
import { failure, replaceFs } from '../../service/state/support.mjs';
import { ARGS, ID, UNCOVERED, configWith, hostedProject } from '../support.mjs';

const SKILL = fileURLToPath(new URL('../../../skill.mjs', import.meta.url));
const USAGE = 'host-session <session id> <number> <start|continue|recover>';
const REFUSAL = 'autopilot.config.json: relayName is the old name of sessionName: rename it to sessionName';

const relayNamed = () => hostedProject({ working: { ...configWith(), relayName: 'x' } });

const skill = (root, ...args) => spawnSync(process.execPath, [SKILL, ...args], { cwd: root, encoding: 'utf8' });

const line = (reason) => `${JSON.stringify({ ok: false, reason })}\n`;

afterEach(() => useConfig(null));

test('TC-host-reason-one-period-01 a session refused over relayName gives a reason that leaves each notice with one period', () => {
  const { status, stdout } = skill(relayNamed().root, 'host-session', ID, '1', 'start');

  assert.equal(status, 2);
  assert.equal(stdout, line(REFUSAL));
  const { reason } = JSON.parse(stdout);
  for (const key of ['hostStopped', 'hostStoppedResume', 'hostStoppedByHand', 'hostStillWaits']) {
    const notice = text(key, { reason, at: '12:00', command: 'host' });
    assert.ok(notice.includes('rename it to sessionName.'), notice);
    assert.equal(notice.includes('..'), false, notice);
  }
});

for (const [name, spoil, reason] of [
  ['a file that is not JSON', (file) => writeFileSync(file, '{'), 'autopilot.config.json: the file is not valid JSON'],
  ['no file', (file) => rmSync(file), 'autopilot.config.json: the file is missing at the root of the project'],
]) {
  test(`TC-host-reason-one-period-02 ${name} is refused with a reason without the final period`, () => {
    const { root } = hostedProject();
    spoil(join(root, 'autopilot.config.json'));

    const { status, stdout } = skill(root, 'host-session', ...ARGS);

    assert.equal(status, 2);
    assert.equal(stdout, line(reason));
  });
}

test('TC-host-reason-one-period-03 a refused argument gives a reason without the final period', async () => {
  const answer = await hostedProject().hostSession('../x', '3', 'continue');

  assert.deepEqual(answer, { ok: false, reason: `The session id "../x" is not a plain session id: ${USAGE}` });
});

test('TC-host-reason-one-period-03 settings that cannot be written give a reason without the final period', async (t) => {
  const project = hostedProject({ merged: configWith({ tokenVariable: UNCOVERED }) });
  replaceFs(t, 'renameSync', (original) => (from, to) => {
    if (to === project.built) throw failure('ENOSPC');
    return original(from, to);
  });

  const answer = await project.hostSession(...ARGS);

  assert.deepEqual(answer, { ok: false, reason: 'session-settings.json cannot be written (ENOSPC), so the session would run without a deny it needs: do not start it' });
});

test('TC-host-reason-one-period-04 a reason of two lines keeps the line break and the periods inside and loses only the final one', async () => {
  const answer = await hostedProject().hostSession('one.\ntwo.', '3', 'continue');

  assert.deepEqual(answer, { ok: false, reason: `The session id "one.\ntwo." is not a plain session id: ${USAGE}` });
});

test('TC-host-reason-one-period-05 another step under the same configuration keeps the period', () => {
  const { status, stdout } = skill(relayNamed().root, 'recover');

  assert.equal(status, 2);
  assert.equal(stdout, line(`${REFUSAL}.`));
});
