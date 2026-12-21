import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { hostOfRun } from '../../../run/launch.mjs';
import { text } from '../../../service/texts.mjs';
import { steps } from '../../../skill.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { sessionWorld } from '../../support/session/world.mjs';
import { childProject, hostExamples, named, noHostExamples, stepOutput } from './support.mjs';

const OLD_VARIABLE_REFUSAL = 'Not started: AUTOPILOT_RELAY is set and AUTOPILOT_HOST is not. This kit reads only AUTOPILOT_HOST, the name of the host\'s variable since v15: the host sets it, or the project stays on the v15 line.';

let service;

afterEach(() => service?.close());

async function startedUnder(variables, { pendingStop = false } = {}) {
  service = await fakeService();
  if (pendingStop) service.addEvent('stop');
  const project = childProject();
  const stateDir = join(project.cwd, '.autopilot');
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, 'STOP'), 'asked');
  const { code, stdout } = await stepOutput(variables, ['start'], { project, service: { AUTOPILOT_API_URL: service.url, AUTOPILOT_API_TOKEN: service.token } });
  const stop = join(stateDir, 'STOP');
  return {
    code,
    lines: stdout.split('\n').filter(Boolean),
    lock: join(stateDir, 'lock.json'),
    stop,
    stopText: existsSync(stop) ? readFileSync(stop, 'utf8') : null,
    notices: service.state.notices.length,
    acks: service.state.requests.filter((request) => /\/ack$/.test(request)).length,
    firstLine: service.state.notices[0]?.text.split('\n')[0],
  };
}

for (const [name, variables] of hostExamples) {
  test(`TC-run-host-names-01 start with ${name} takes no lock, leaves STOP and opens its notice with startHost`, async () => {
    const { lock, stop, firstLine } = await startedUnder(variables);

    assert.equal(existsSync(lock), false);
    assert.equal(existsSync(stop), true);
    assert.equal(firstLine, text('startHost'));
  });

  test(`TC-run-host-names-01 cleanup S1 with ${name} reads the host as 4242 and starts no analyzer`, async () => {
    const world = await sessionWorld();
    service = world.service;
    const marker = join(world.runs, 'analyzer-ran.txt');
    const analyzer = [process.execPath, '-e', `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran')`];
    const host = hostOfRun(variables);

    const result = await steps.cleanup({ root: world.root, stateDir: world.stateDir, service: service.client(), host, analyzer }, ['S1']);

    assert.equal(host, '4242');
    assert.deepEqual([result.ok, result.cleared], [false, false]);
    assert.equal(existsSync(marker), false);
  });
}

for (const [name, variables] of noHostExamples) {
  test(`TC-run-host-names-02 start with ${name} takes the lock as chat, clears STOP and opens its notice with startEditor`, async () => {
    const { lock, stop, firstLine } = await startedUnder(variables);

    assert.equal(JSON.parse(readFileSync(lock, 'utf8')).holder, 'chat');
    assert.equal(existsSync(stop), false);
    assert.equal(firstLine, text('startEditor'));
  });
}

for (const [name, variables] of [{ AUTOPILOT_RELAY: '4242' }, { AUTOPILOT_RELAY: '4242', AUTOPILOT_HOST: '' }].map(named)) {
  test(`TC-drop-the-old-host-names-01 start with ${name} is refused with a reason that names AUTOPILOT_HOST, and takes no lock, keeps STOP and sends nothing`, async () => {
    const started = await startedUnder(variables, { pendingStop: true });

    assert.equal(started.code, 0);
    assert.equal(started.lines.length, 1);
    const answer = JSON.parse(started.lines[0]);
    assert.equal(answer.ok, false);
    assert.ok(answer.reason.startsWith('Not started: '), answer.reason);
    assert.ok(answer.reason.includes('AUTOPILOT_HOST') && answer.reason.includes('AUTOPILOT_RELAY'), answer.reason);
    assert.equal(answer.reason, OLD_VARIABLE_REFUSAL);
    assert.equal(existsSync(started.lock), false);
    assert.equal(started.stopText, 'asked');
    assert.deepEqual([started.notices, started.acks], [0, 0]);
  });
}

for (const [name, variables] of [{ AUTOPILOT_HOST: '4242' }, { AUTOPILOT_HOST: '4242', AUTOPILOT_RELAY: '1' }].map(named)) {
  test(`TC-drop-the-old-host-names-02 start with ${name} acts as a session of a host`, async () => {
    const { lock, stopText, firstLine } = await startedUnder(variables);

    assert.equal(existsSync(lock), false);
    assert.equal(stopText, 'asked');
    assert.equal(firstLine, text('startHost'));
  });
}

for (const [name, variables] of [{ AUTOPILOT_RELAY: '' }, { AUTOPILOT_HOST: '', AUTOPILOT_RELAY: '' }].map(named)) {
  test(`TC-drop-the-old-host-names-02 start with ${name} acts as an editor chat`, async () => {
    const { lock, stop, firstLine } = await startedUnder(variables);

    assert.equal(JSON.parse(readFileSync(lock, 'utf8')).holder, 'chat');
    assert.equal(existsSync(stop), false);
    assert.equal(firstLine, text('startEditor'));
  });
}

test('TC-drop-the-old-host-names-02 hostOfRun of AUTOPILOT_RELAY="4242" alone is null', () => {
  assert.equal(hostOfRun({ AUTOPILOT_RELAY: '4242' }), null);
});
