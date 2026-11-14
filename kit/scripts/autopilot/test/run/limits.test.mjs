process.env.TZ = 'UTC';
import { HOME, mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const NOW = '2026-10-16T14:05:00.000Z';
const LIMITS_FILE = join(HOME, '.claude', 'autopilot-limits.json');
const seconds = (offsetMinutes) => Math.floor(new Date(NOW).getTime() / 1000) + offsetMinutes * 60;
const events = (path) => readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const limitLines = (path) => events(path).filter(({ event }) => event === 'limits');

function saveLimits(rateLimits) {
  writeFileSync(LIMITS_FILE, JSON.stringify({ at: new Date(NOW).getTime(), rateLimits }));
}

let service;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [] });
  fakeGitHub({ originMain: 'a'.repeat(40) });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  mock.timers.enable({ apis: ['Date'], now: new Date(NOW) });
});

afterEach(async () => {
  mock.timers.reset();
  rmSync(LIMITS_FILE, { force: true });
  await service.close();
});

test('TC-run-journal-03 start writes one limits event with the used percentage and the reset of each window', async () => {
  saveLimits({ five_hour: { used_percentage: 20, resets_at: seconds(120) }, seven_day: { used_percentage: 50, resets_at: seconds(3000) } });

  const { events: path } = await steps.start(context);

  assert.deepEqual(limitLines(path), [{ ts: NOW, event: 'limits', used: { '5h': 20, '7d': 50 }, resets: { '5h': seconds(120), '7d': seconds(3000) } }]);
});

test('TC-run-journal-03 start writes no limits event when the status line saved no file', async () => {
  const { events: path } = await steps.start(context);

  assert.deepEqual(limitLines(path), []);
});

test('TC-run-journal-03 a window past its reset is left out, and a file with only such windows gives no event', async () => {
  saveLimits({ five_hour: { used_percentage: 90, resets_at: seconds(-5) }, seven_day: { used_percentage: 53, resets_at: seconds(3000) } });
  const { events: path } = await steps.start(context);

  assert.deepEqual(limitLines(path).map(({ used, resets }) => [used, resets]), [[{ '7d': 53 }, { '7d': seconds(3000) }]]);

  saveLimits({ five_hour: { used_percentage: 90, resets_at: seconds(-5) } });
  await steps.next(context).catch(() => null);
  assert.equal(limitLines(path).length, 1);
});

test('TC-run-journal-03 every next and log handoff or run_finished write a limits event', async () => {
  saveLimits({ five_hour: { used_percentage: 20, resets_at: seconds(120) } });
  const { events: path } = await steps.start(context);

  await steps.next(context);
  await steps.log(context, ['handoff', '{}']);
  await steps.log(context, ['review', '{}']);
  await steps.log(context, ['run_finished', '{}']);

  assert.deepEqual(events(path).map(({ event }) => event), ['session_start', 'limits', 'limits', 'handoff', 'limits', 'review', 'run_finished', 'limits']);
});
