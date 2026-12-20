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
import { childProject, hostExamples, noHostExamples, runStepIn } from './support.mjs';

let service;

afterEach(() => service?.close());

async function startedUnder(variables) {
  service = await fakeService();
  const project = childProject();
  const stateDir = join(project.cwd, '.autopilot');
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, 'STOP'), 'asked');
  await runStepIn(variables, ['start'], { project, service: { AUTOPILOT_API_URL: service.url, AUTOPILOT_API_TOKEN: service.token } });
  return { lock: join(stateDir, 'lock.json'), stop: join(stateDir, 'STOP'), firstLine: service.state.notices[0]?.text.split('\n')[0] };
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
