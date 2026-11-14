import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { optionsOf } from '../../../relay.mjs';
import { continuePrompt, startPrompt } from '../../../relay/session/run.mjs';
import { runFeed } from '../feed/support.mjs';
import { cleanLimitFiles, limitFiles, once, steppedClock, stopWhileWaiting, writeLimits, writeMark } from '../limit-resume/support.mjs';
import { closing, relayHarness, until } from '../support.mjs';

const RELAY = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'relay.mjs');

let harness;

afterEach(async () => {
  cleanLimitFiles();
  await harness?.service.close();
});

test('TC-adaptive-batch-05 without --batch the relay starts the next session after a batch_done, with no batch in the prompt', async () => {
  harness = await relayHarness({ sessions: [{ closing: closing('batch_done', 2) }, { closing: closing('nothing_left', 0) }] });
  const { service, counter, calls, journal } = harness;
  const finished = harness.start({ batch: null });

  await until(() => counter.polls === 1, 'the long poll after the second session');
  service.addEvent('stop', { data: { mode: 'graceful' } });
  await finished;

  const prompts = calls().map((call) => call.prompt);
  assert.deepEqual(prompts, ['/autopilot start', `/autopilot continue from the journal ${journal}`]);
});

test('TC-adaptive-batch-05 without --batch a recovery session gets the recover prompt with no batch', async () => {
  const pending = '2026-10-18T15:05:00.000Z';
  limitFiles();
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 0) }] });
  writeMark(harness.stateDir, { resumeAt: Date.parse(pending), cut: 'it exited with code 1' });
  const clock = steppedClock('2026-10-18T12:30:00.000Z', once(Date.parse(pending), () => writeLimits({ five_hour: [10, '2026-10-30T00:00:00.000Z'] })));

  const finished = harness.start({ ...clock, batch: null });
  await stopWhileWaiting(harness);
  await finished;

  assert.match(harness.calls()[0].prompt, /^\/autopilot recover from the journal .+\nThe last session was cut/);
});

test('TC-adaptive-batch-05 without --batch the feed header says the batch is by size', async () => {
  const run = await runFeed({ sessions: [{ closing: closing('nothing_left', 0) }], options: { batch: null }, endWith: true });
  harness = run.harness;

  assert.match(run.lines.find((line) => line.includes('== session 1')), /\| batch by size \|/);
});

test('TC-adaptive-batch-06 --batch 0, --batch all and no --batch pass no batch, a number stays a bound', () => {
  assert.equal(optionsOf([]).batch, null);
  assert.equal(optionsOf(['--batch', '0']).batch, null);
  assert.equal(optionsOf(['--batch', 'all']).batch, null);
  assert.equal(optionsOf(['--batch', '2']).batch, 2);
  assert.equal(startPrompt(optionsOf(['--batch', 'all']).batch), '/autopilot start');
  assert.equal(continuePrompt(null, 'J'), '/autopilot continue from the journal J');
  assert.equal(startPrompt(2), '/autopilot batch=2 start');
});

test('TC-adaptive-batch-06 --batch with a word other than all is refused with the error of a bad number', () => {
  assert.throws(() => optionsOf(['--batch', 'some']), /--batch takes a whole number above 0\./);
  assert.throws(() => optionsOf(['--batch', '-1']), /--batch takes a whole number above 0\./);

  const run = spawnSync(process.execPath, [RELAY, '--batch', 'some'], { encoding: 'utf8' });

  assert.equal(run.status, 1);
  assert.match(run.stderr, /--batch takes a whole number above 0\./);
});
