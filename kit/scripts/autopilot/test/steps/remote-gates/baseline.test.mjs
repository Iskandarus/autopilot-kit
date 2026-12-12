import '../../support/sandbox.mjs';
import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { connect } from '../../../service/api.mjs';
import { openState } from '../../../service/state.mjs';
import { text } from '../../../service/texts.mjs';
import { steps } from '../../../skill.mjs';
import { json, restoreRunner, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { HOLDER, historyLines, testQueue } from '../ready/support.mjs';
import { FORM, NODE_TEST, PYTEST, archivedCommit, chainAws, gateConfig, readLog } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const SHA = '5e1f00d0000000000000000000000000000000aa';

let service;
let github;
let context;
let queued;
let previous = null;

beforeEach(async () => {
  service = await fakeService();
  github = fakeGitHub({ originMain: SHA });
  queued = testQueue({ stepped: true });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }), queue: queued.queue };
});

afterEach(() => {
  restoreRunner();
  useConfig(previous);
  previous = null;
  return service.close();
});

const arrange = (options, script) => {
  previous = useConfig(gateConfig(options));
  return chainAws(github, context, { script });
};

const places = () => historyLines(queued.dir).filter((line) => line.what?.startsWith('baseline '));
const storeText = (name) => {
  const file = join(github.commonDir, 'autopilot', 'heavy', name);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
};
const localRuns = () => github.commands.filter((line) => line === PYTEST || line === NODE_TEST);

test('TC-remote-gates-01 baseline runs the form check locally, then pytest remotely on the archive of origin/main, with no place and no history row', async () => {
  const fake = arrange({});

  const result = await steps.baseline(context);

  assert.deepEqual([result.ok, result.result, result.sha], [true, 'pass', SHA]);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
  const firstAws = github.commands.findIndex((line) => line.startsWith('aws '));
  assert.ok(github.commands.includes(FORM), 'the form check ran');
  assert.ok(github.commands.indexOf(FORM) < firstAws, 'the form check runs before the first aws call');
  assert.equal(archivedCommit(fake), SHA);
  assert.deepEqual(localRuns(), []);
  assert.deepEqual(places(), []);
  assert.equal(openState(context.stateDir).data.baselineGreen, SHA);
  assert.match(readLog(result.log).trimEnd(), /=> pytest -q passed$/);
  assert.doesNotMatch(storeText('history.json') + storeText('lessons.json'), /pytest/);

  const calls = fake.calls.length;
  assert.deepEqual(await steps.baseline(context), { ok: true, result: 'skipped', sha: SHA });
  assert.equal(fake.calls.length, calls);
});

test('TC-remote-gates-01 a remote run that fails is a failure with one notice, and none for the same commit again', async () => {
  arrange({}, { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] });

  const result = await steps.baseline(context);

  assert.deepEqual([result.ok, result.result, result.failures, result.timedOut], [false, 'fail', [PYTEST], []]);
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
  assert.equal(service.state.notices.length, 1);
  assert.equal(service.state.notices[0].text, text('baselineRed', { sha: SHA.slice(0, 7), failures: PYTEST, log: result.log }));
  assert.equal(openState(context.stateDir).data.baselineGreen, undefined);
  assert.deepEqual(places(), []);

  await steps.baseline(context);
  assert.equal(service.state.notices.length, 1);
});

const QUOTA = json({ tasks: [], failures: [{ reason: 'x' }] });

test('TC-remote-gates-03 a baseline whose remote run gives no verdict runs its heavy checks locally in one place of its own', async () => {
  const fake = arrange({ extra: true }, { 'ecs run-task': [QUOTA] });

  const result = await steps.baseline(context);

  assert.deepEqual([result.ok, result.result], [true, 'pass']);
  assert.deepEqual(result.remote, { ran: [], fellBack: [{ check: PYTEST, reason: 'x' }] });
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.deepEqual(localRuns(), [PYTEST, NODE_TEST]);
  assert.deepEqual(places().map(({ event }) => event), ['joined', 'admitted', 'ended']);
  assert.equal(places().at(-1).outcome, 'done');
  assert.equal(readLog(result.log).split('\n').filter((line) => line.includes('gave no verdict')).length, 1);
  assert.match(storeText('history.json'), /pytest/);
});

test('TC-remote-gates-03 a baseline whose parent process holds a cpu place runs its fallback in that place and takes none', async () => {
  arrange({}, { 'ecs run-task': [QUOTA] });
  queued.queue.enqueue({ resource: 'cpu', exclusive: true, holder: HOLDER, agent: 'core', project: 'kit', what: 'resources run: baseline', minutes: 20, pid: process.ppid });
  const before = historyLines(queued.dir).length;

  const result = await steps.baseline(context);

  assert.equal(result.result, 'pass');
  assert.deepEqual(result.remote.fellBack.map(({ check }) => check), [PYTEST]);
  assert.deepEqual(localRuns(), [PYTEST]);
  assert.deepEqual(historyLines(queued.dir).slice(before), []);
});

test('TC-remote-gates-04 a baseline stopped by a signal ends without a notice and runs nothing locally', async () => {
  const fake = arrange({ extra: true }, { 'ecs describe-tasks': () => { setImmediate(() => fake.signals.emit('SIGINT')); return taskState('RUNNING'); } });

  const result = await steps.baseline(context);

  assert.deepEqual([result.ok, result.result], [false, 'refused']);
  assert.match(result.reason, /stopped by a signal/);
  assert.deepEqual(service.state.notices, []);
  assert.deepEqual(localRuns(), []);
  assert.deepEqual(places(), []);
  assert.equal(openState(context.stateDir).data.baselineGreen, undefined);
});

test('TC-remote-gates-06 a baseline without a remote section calls no aws, keeps its order, takes no place and answers no remote key', async () => {
  const fake = arrange({ remote: false });

  const result = await steps.baseline(context);

  assert.deepEqual([result.ok, result.result], [true, 'pass']);
  assert.equal('remote' in result, false);
  assert.deepEqual(fake.calls, []);
  assert.deepEqual(github.commands.filter((line) => [FORM, PYTEST, 'ruff check .'].includes(line)), ['ruff check .', PYTEST, FORM]);
  assert.deepEqual(places(), []);
});
