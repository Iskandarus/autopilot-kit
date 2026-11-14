import { HOME, mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, test } from 'node:test';
import { caption } from '../../analyze/report.mjs';
import { stopNotice } from '../../relay/stop/limit-wait.mjs';
import { saveLimits } from '../../parallel/limits.mjs';
import { connect } from '../../service/api.mjs';
import { text } from '../../service/texts.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { RESUME_COMMAND, limitsWarning, maskResets } from '../support/notices.mjs';

const SOURCES = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHA = '5e1f00d0000000000000000000000000000000aa';

let service;
let github;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [] });
  github = fakeGitHub({ originMain: SHA });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
});

afterEach(async () => {
  rmSync(join(HOME, '.claude', 'autopilot-limits.json'), { force: true });
  await service.close();
});

const notices = () => service.state.notices.map((notice) => notice.text);

function sourceFiles(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'test' ? [] : sourceFiles(path);
    return entry.name.endsWith('.mjs') ? [path] : [];
  });
}

test('TC-steps-in-russian-05 the start notices from the editor and from the relay equal their templates', async () => {
  fakeGitHub();
  await steps.start(context);
  await steps.start({ ...mainFolder(), relay: '4242', service: context.service });

  assert.deepEqual(notices(), [text('startEditor'), text('startRelay')]);
});

test('TC-steps-in-russian-05 a low limit warning sends its template with the window and 12% kept', async () => {
  saveLimits({ five_hour: { used_percentage: 88, resets_at: Math.floor(Date.now() / 1000) + 3600 } });

  await steps.next(context);

  assert.deepEqual(notices().map(maskResets), [limitsWarning('5h', 12)]);
});

test('TC-steps-in-russian-05 a baseline failure names flutter test and its log path in the template', async () => {
  github.failing.add('flutter test');

  const result = await steps.baseline(context);

  assert.deepEqual(notices(), [text('baselineRed', { sha: SHA.slice(0, 7), failures: 'flutter test', log: result.log })]);
  assert.match(notices()[0], /flutter test/);
  assert.ok(notices()[0].includes(result.log));
});

test('TC-steps-in-russian-05 the relay stop notices equal their templates with the placeholders filled', () => {
  const at = '2026-10-18T15:02:00.000Z';

  assert.equal(stopNotice({ reason: 'plan limits low: 5h 12% left', resumeAt: Date.parse(at) }), text('relayStoppedResume', { reason: 'plan limits low: 5h 12% left', at }));
  assert.equal(stopNotice({ reason: 'plan limit reached: unknown', limit: true }), text('relayStoppedByHand', { reason: 'plan limit reached: unknown', command: RESUME_COMMAND }));
  assert.equal(stopNotice({ reason: 'stop requested' }), text('relayStopped', { reason: 'stop requested' }));
});

test('TC-steps-in-russian-05 the batch report caption equals its templates', () => {
  const metrics = { run: '2026-10-16', handed: 1, merged: 1, limit5h: 12, limit7d: null, leadShare: 0.5, unpriced: [], tasks: { 7401: { share5h: 6.8, runShare: 0.3 } } };

  assert.equal(caption(metrics), [
    text('captionHead', { run: '2026-10-16', handed: 1, merged: 1, limits: text('captionLimits', { five: '12%', week: text('captionUnknownValue') }), lead: '50%', unpriced: '' }),
    text('captionTask5h', { key: 7401, share: 6.8 }),
  ].join('\n'));
});

test('TC-steps-in-russian-05 no notify call of the steps and the relay has a literal text', () => {
  const calls = sourceFiles(SOURCES).flatMap((file) => readFileSync(file, 'utf8').split('\n').filter((line) => /\bnotify\(/.test(line) && !/function notify/.test(line)));

  assert.ok(calls.length >= 6);
  assert.deepEqual(calls.filter((line) => /\bnotify\(\s*['"`]/.test(line)), []);
});
