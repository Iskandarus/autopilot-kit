import { HOME, mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { config, useConfig } from '../../../config/active.mjs';
import { eventsPathOf } from '../../../run/journal.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { limitsWarning, maskResets } from '../../support/notices.mjs';
import { FAKE, NO_LIMITS, addFake, removeFake } from '../support.mjs';

const LIMITS = join(HOME, '.claude', 'autopilot-limits.json');
const STATUS_LINE = fileURLToPath(new URL('../../../parallel/limits.mjs', import.meta.url));
const MINUTE = 60 * 1000;

let service;
let context;
let previous = null;

const inSeconds = (seconds) => Math.floor(Date.now() / 1000) + seconds;
const eventNames = (journal) => readFileSync(eventsPathOf(journal), 'utf8').trim().split('\n').map((line) => JSON.parse(line).event);

beforeEach(async () => {
  service = await fakeService({ rows: [] });
  fakeGitHub();
  context = { ...mainFolder(), service: service.client() };
});

afterEach(async () => {
  mock.timers.reset();
  if (previous) useConfig(previous);
  previous = null;
  removeFake();
  rmSync(LIMITS, { force: true });
  await service.close();
});

test('TC-runtime-agents-usage-03 limits the runtime does not know stop nothing, warn once at start and are never read from the file', async () => {
  addFake();
  previous = useConfig({ ...config(), runtime: FAKE });
  writeFileSync(LIMITS, JSON.stringify({ at: Date.now(), rateLimits: { five_hour: { used_percentage: 99, resets_at: inSeconds(3600) } } }));

  const started = await steps.start(context);
  await steps.next(context);

  assert.ok(started.warnings.includes(`Plan limits unknown, so they are not checked: ${NO_LIMITS}`));
  assert.equal(started.limitsLow, undefined);
  const lowNotice = limitsWarning('5h', 1);
  assert.deepEqual(service.state.notices.map(({ text }) => maskResets(text)).filter((text) => text === lowNotice), []);
  assert.equal(eventNames(started.journal).includes('limits'), false);
  assert.deepEqual(service.state.limits.left, {});
  assert.equal(service.state.limits.reason, NO_LIMITS);
});

function statusLine(resetsAt) {
  const input = JSON.stringify({ model: { display_name: 'Opus' }, rate_limits: { five_hour: { used_percentage: 20, resets_at: resetsAt } } });
  return spawnSync(process.execPath, [STATUS_LINE], { input, encoding: 'utf8', env: process.env });
}

test('TC-runtime-agents-usage-05 with claude-code the status line prints the same line and start reads what it saved', async () => {
  const child = statusLine(inSeconds(3600));

  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout, 'Opus | 5h 80% left\n');
  const started = await steps.start(context);
  assert.equal(service.state.limits.left['5h'], 80);
  assert.deepEqual(started.warnings.filter((warning) => warning.startsWith('Plan limits unknown')), []);
});

test('TC-runtime-agents-usage-05 a saved file 31 minutes old is unknown to start, which still writes the limits event', async () => {
  statusLine(inSeconds(3600));
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 31 * MINUTE });

  const started = await steps.start(context);

  assert.ok(started.warnings.includes('Plan limits unknown, so they are not checked: The limits are older than 30 minutes.'));
  assert.equal(eventNames(started.journal).includes('limits'), true);
});

test('a limits file that holds null leaves the log of a handoff without a limits event, not failed', async () => {
  const started = await steps.start(context);
  writeFileSync(LIMITS, 'null');

  const logged = await steps.log(context, ['handoff', JSON.stringify({ reason: 'batch' })]);

  assert.equal(logged.ok, true);
  assert.equal(eventNames(started.journal).includes('limits'), false);
});
