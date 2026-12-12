import '../../../support/sandbox.mjs';
import { mainFolder } from '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { useConfig } from '../../../../config/active.mjs';
import { connect } from '../../../../service/api.mjs';
import { steps } from '../../../../skill.mjs';
import { LINES, logReads } from '../../../checks/remote/entrypoint/support.mjs';
import { restoreRunner, stoppedTask } from '../../../checks/remote/support.mjs';
import { fakeGitHub } from '../../../support/fake-github.mjs';
import { fakeService } from '../../../support/fake-service.mjs';
import { HOLDER, testQueue } from '../../ready/support.mjs';
import { checksWorld } from '../../remote-checks/support.mjs';
import { NODE_TEST, PYTEST, chainAws, gateConfig, noVerdictLines, readLog, readyWorld } from '../support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const LINE = LINES[120];
const SCRIPT = { 'ecs describe-tasks': [stoppedTask({ exitCode: 120 })], 'logs get-log-events': logReads([['starting', LINE]]) };
const FELL = { ran: [], fellBack: [{ check: PYTEST, reason: LINE }] };
const SHA = '5e1f00d0000000000000000000000000000000aa';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

test('TC-entrypoint-failure-06 ready falls back to a local run of the check the container could not run, and of the later heavy check', async () => {
  world = await readyWorld({ config: { extra: true }, script: SCRIPT });

  const result = await world.ready();

  assert.deepEqual(result, { ok: true, remote: FELL });
  assert.equal(world.fake.of('s3 cp').length, 1);
  assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
  assert.equal(noVerdictLines(world.logText()).length, 1);
  assert.match(world.logText(), /=> pytest -q refused: autopilot-entrypoint: the archive could not be downloaded \(HTTP 403\)/);
});

test('TC-entrypoint-failure-06 checks falls back to a local run of the check the container could not run, and of the later heavy check', async () => {
  world = await checksWorld({ config: { extra: true }, script: SCRIPT });

  const result = await world.checks();

  assert.deepEqual(result.remote, FELL);
  assert.equal(world.fake.of('s3 cp').length, 1);
  assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
  assert.equal(noVerdictLines(readLog(result.log)).length, 1);
  assert.deepEqual(world.record().checks.map(({ name, exitCode }) => [name, exitCode]).filter(([name]) => [PYTEST, NODE_TEST].includes(name)), [[PYTEST, 0], [NODE_TEST, 0]]);
});

describe('baseline', () => {
  let service;
  let github;
  let context;
  let previous = null;

  beforeEach(async () => {
    service = await fakeService();
    github = fakeGitHub({ originMain: SHA });
    context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }), queue: testQueue({ stepped: true }).queue };
  });

  afterEach(() => {
    restoreRunner();
    useConfig(previous);
    previous = null;
    return service.close();
  });

  test('TC-entrypoint-failure-06 baseline falls back to a local run of the check the container could not run, and of the later heavy check', async () => {
    previous = useConfig(gateConfig({ extra: true }));
    const fake = chainAws(github, context, { script: SCRIPT });

    const result = await steps.baseline(context);

    assert.deepEqual([result.ok, result.result], [true, 'pass']);
    assert.deepEqual(result.remote, FELL);
    assert.equal(fake.of('s3 cp').length, 1);
    assert.deepEqual(github.commands.filter((line) => line === PYTEST || line === NODE_TEST), [PYTEST, NODE_TEST]);
    assert.equal(noVerdictLines(readLog(result.log)).length, 1);
    assert.deepEqual(service.state.notices, []);
  });
});
