import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { runLines } from '../../../resources/history/lines.mjs';
import { entriesOf } from '../../../resources/kinds/support.mjs';
import { runCloud, world as cloudRepository } from '../../../resources/in-cloud/support.mjs';
import { HOLDER, MINUTE } from '../../../steps/ready/support.mjs';
import { NODE_TEST, PYTEST } from '../../../steps/remote-gates/support.mjs';
import { GATES, modeWorld } from '../../../steps/run-on/support.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { fakeAws, restoreRunner } from '../support.mjs';
import { FAKE, FAKE_PLACE, fakeProvider, removeFake } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const NOT_DOWNLOADED = 'autopilot-entrypoint: the archive could not be downloaded (HTTP 403)';
const ended = (exitCode, ...lines) => ({ exitCode, lines, readable: true, capacity: 'fake', containerMs: 60000 });

async function pastLimit({ sleep }) {
  await sleep(31 * MINUTE);
  return { timedOut: true, ranMs: 31 * MINUTE, lines: ['collected 12 items'] };
}

const VERDICTS = [
  { name: 'the code 0', run: ended(0, '12 passed'), result: 'passed', exitCode: 0, log: /12 passed\n=> pytest -q passed/ },
  { name: 'the code 3', run: ended(3, '1 failed'), result: 'failed', exitCode: 3, log: /1 failed\n=> pytest -q failed with 3/ },
  { name: 'a run past its limit', run: pastLimit, result: 'timedOut', exitCode: null, log: /collected 12 items\n=> pytest -q timed out after 31 min \(limit 30 min\)/ },
];

const NO_VERDICTS = [
  { name: 'the code 120 with the line of the entrypoint', run: ended(120, 'starting', NOT_DOWNLOADED), reason: NOT_DOWNLOADED },
  { name: 'a refusal', run: { refused: 'no machine is free' }, reason: 'no machine is free' },
];

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
  removeFake();
  restoreRunner();
});

async function gateWorld(run) {
  const fake = fakeProvider({ run, dir: () => world.queued.dir });
  world = await modeWorld({ runOn: 'hybrid', cheap: [NODE_TEST], change: (raw) => { raw.remote = { ...FAKE }; } });
  return fake;
}

const finished = () => runLines(world.queued.dir).filter(({ event, kind }) => event === 'finished' && kind === PYTEST);

for (const { gate, call } of GATES) {
  for (const { name, run, result: kept, exitCode, log } of VERDICTS) {
    test(`TC-check-providers-04 ${gate} answers by ${name} another provider gives, with its place in that cloud and no call of aws`, async () => {
      const fake = await gateWorld(run);

      const result = await call(world);

      assert.equal(result.ok, kept === 'passed', JSON.stringify(result));
      assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
      if (gate === 'checks N') assert.deepEqual(result.checks.filter(({ name: check }) => check === PYTEST).map((row) => [row.exitCode, row.timedOut === true, row.remote]), [[exitCode, kept === 'timedOut', true]]);
      assert.deepEqual(fake.calls, ['fault', 'run', 'end']);
      assert.deepEqual(fake.places[0].map(({ resource, machine, vcpu }) => [resource, machine, vcpu]), [[FAKE_PLACE, 'fake/one', 4]]);
      assert.deepEqual(finished().map((line) => [line.machine, line.resource, line.result, line.exitCode]), [['fake/one', FAKE_PLACE, kept, exitCode]]);
      assert.deepEqual([world.fake.calls, world.localRuns().filter((line) => line === PYTEST)], [[], []]);
      if (gate === 'ready') assert.match(world.logText(), log);
    });
  }

  for (const { name, run, reason } of NO_VERDICTS) {
    test(`TC-check-providers-04 ${gate} runs the check here on ${name} of another provider`, async () => {
      const fake = await gateWorld(run);

      const result = await call(world);

      assert.equal(result.ok, true, JSON.stringify(result));
      assert.deepEqual(result.remote, { ran: [], fellBack: [{ check: PYTEST, reason }] });
      assert.deepEqual(fake.calls, ['fault', 'run', 'end']);
      assert.equal(fake.places[0][0].resource, FAKE_PLACE);
      assert.deepEqual(finished().map((line) => [line.machine.includes('/'), line.result]), [[true, 'noVerdict'], [false, 'passed']]);
      assert.deepEqual([world.fake.calls, world.localRuns().filter((line) => line === PYTEST)], [[], [PYTEST]]);
    });
  }
}

test('TC-check-providers-04 the record of kinds counts a run cloud on another provider as a cloud run', async () => {
  const aws = fakeAws();
  const { root, api } = cloudRepository({ remote: FAKE });
  const fake = fakeProvider({ run: ended(0, '12 passed') });

  const clock = fakeClock();

  const ran = await runCloud(['--cwd', api, '--', 'pytest', '-q'], { clock });

  assert.equal(ran.code, 0, ran.stderr.join('\n'));
  assert.match(ran.last, /^resources run: passed in the cloud \(\d+ s on fake, log /);
  assert.match(ran.stdout, /12 passed\n/);
  assert.equal(fake.places[0][0].resource, FAKE_PLACE);
  const [entry] = await entriesOf({ cwd: root, dir: process.env.AUTOPILOT_RESOURCES_DIR, clock });
  assert.deepEqual([entry.cloud.runs, entry.here], [1, null]);
  assert.deepEqual(aws.calls, []);
});
