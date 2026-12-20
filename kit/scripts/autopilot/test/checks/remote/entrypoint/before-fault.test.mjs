import { mainFolder } from '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { CODES } from '../../../../checks/remote/image/failure.mjs';
import { isEntrypointCode } from '../../../../checks/remote/verdict.mjs';
import { entrypoint, serveCommit } from '../image/support.mjs';
import { REMOTE, fakeAws, logPage, restoreRunner, runStep, stoppedTask } from '../support.mjs';
import { probeProject, probeThroughGates, restoreWorld, sentOverride } from './support.mjs';

afterEach(() => {
  restoreRunner();
  restoreWorld();
});

const writeRan = (ran) => ['node', '-e', "require('node:fs').writeFileSync(process.argv[1], 'ran')", ran];
const FAILING = [['node', '-e', 'process.exit(3)']];
const LINE = 'autopilot-entrypoint: the step "node" before the check ended with 3';

/** The project whose steps are `before` and whose check writes the file `ran`, run in the container with the command the step sends. */
async function inContainer(t, before, checks = {}) {
  const ran = join(mainFolder().root, 'ran.txt');
  const where = probeProject(writeRan(ran), { remote: { ...REMOTE, before }, checks });
  const fake = fakeAws({ script: { 'ecs describe-tasks': [stoppedTask()] } });
  await runStep(['probe', where.commit], { root: where.root });
  const { command, env } = sentOverride(fake);
  restoreRunner();
  return { where, ran, container: await entrypoint(command, { ...process.env, ...env, AUTOPILOT_ARCHIVE_URL: await serveCommit(t) }) };
}

const endedAs = (container) => fakeAws({ script: { 'ecs describe-tasks': [stoppedTask({ exitCode: container.code })], 'logs get-log-events': [logPage(container.stderr.split('\n').filter(Boolean), 'f/1')] } });

test('TC-container-commit-steps-03 a step that ends with 3 stops the container with 123 and its line, and the check never runs', async (t) => {
  const { container, ran } = await inContainer(t, FAILING);

  assert.equal(existsSync(ran), false);
  assert.equal(container.code, 123);
  assert.ok(container.stderr.trimEnd().endsWith(LINE), container.stderr);
  assert.equal(CODES.before, 123);
  assert.equal(isEntrypointCode(123), true);
});

test('TC-container-commit-steps-03 the step answers refused with the line of the step', async (t) => {
  const { where, container } = await inContainer(t, FAILING);
  endedAs(container);

  const { json } = await runStep(['probe', where.commit], { root: where.root });

  assert.deepEqual([json.result, json.exitCode, json.reason], ['refused', null, LINE]);
});

test('TC-container-commit-steps-03 in hybrid the check falls back and runs here once', async (t) => {
  const { where, container } = await inContainer(t, FAILING);
  endedAs(container);
  const here = [];

  const answer = await probeThroughGates(where, { local: (check) => {
    here.push(check.name);
    return { failed: false, timedOut: false, row: { name: check.name, exitCode: 0, durationMs: 0 } };
  } });

  assert.deepEqual(answer.remote.fellBack, [{ check: 'probe', reason: LINE }]);
  assert.deepEqual(here, ['probe']);
  assert.deepEqual(answer.failures, []);
});

test('TC-container-commit-steps-03 in cloud the gate says the cloud gave no verdict and runs nothing here', async (t) => {
  const { where, container } = await inContainer(t, FAILING, { runOn: 'cloud' });
  endedAs(container);

  const answer = await probeThroughGates(where);

  assert.equal(answer.refusal, 'The cloud gave no verdict on probe: the step "node" before the check ended with 3. checks.runOn is "cloud", so nothing ran on this machine.');
  assert.deepEqual(answer.remote.noVerdict, { check: 'probe', reason: LINE });
});

test('a step the image cannot start stops the container with 123 and its line, and the check never runs', async (t) => {
  const { container, ran } = await inContainer(t, [['no-such-step-xyz']]);

  assert.equal(existsSync(ran), false);
  assert.equal(container.code, 123);
  assert.equal(container.stderr.trimEnd(), 'autopilot-entrypoint: the step "no-such-step-xyz" before the check could not be started (ENOENT)');
});

test('the steps get the commit in their environment, as the check does', async (t) => {
  const seen = join(mainFolder().root, 'seen.txt');
  const { where, container, ran } = await inContainer(t, [['node', '-e', "require('node:fs').writeFileSync(process.argv[1], process.env.AUTOPILOT_COMMIT)", seen]]);

  assert.equal(container.code, 0, container.stderr);
  assert.equal(readFileSync(seen, 'utf8'), where.commit);
  assert.equal(readFileSync(ran, 'utf8'), 'ran');
});
