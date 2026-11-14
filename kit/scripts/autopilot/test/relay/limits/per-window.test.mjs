import { HOME } from '../../support/sandbox.mjs';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from '../../../service/texts.mjs';
import { heldByLimits, limitsQuestion, resetAt } from '../../support/notices.mjs';
import { closing, relayHarness } from '../support.mjs';
import { START, WEEKLY_RESET, cleanLimitFiles, limitFiles, steppedClock, stopWhileWaiting, texts, writeLimits } from '../limit-resume/support.mjs';

let harness;

afterEach(async () => {
  cleanLimitFiles();
  await harness.service.close();
});

const SOON = '2026-10-18T13:30:00.000Z';
const thresholdLine = (window, threshold) => text('limitThresholdLine', { window, threshold });
const THRESHOLDS = { '5h': 20, '7d': 70 };
const idle = () => ({ closing: closing('nothing_left', 0) });
const windows = (left5h, left7d) => [['5h', left5h, resetAt(SOON, START)], ['7d', left7d, resetAt(WEEKLY_RESET, START)]];

async function start(left5h, left7d) {
  limitFiles();
  writeFileSync(join(HOME, '.claude', 'autopilot-thresholds.json'), JSON.stringify(THRESHOLDS));
  writeLimits({ five_hour: [100 - left5h, SOON], seven_day: [100 - left7d, WEEKLY_RESET] });
  harness = await relayHarness({ sessions: [idle(), idle()] });
}

test('TC-limits-per-window-03 the relay with no terminal and 5h 80, 7d 65 left starts no session and names the week with 70%', async () => {
  await start(80, 65);

  const finished = harness.start(steppedClock(START));
  await stopWhileWaiting(harness);
  await finished;

  const [notice] = texts(harness);
  assert.equal(notice, heldByLimits(windows(80, 65), undefined, THRESHOLDS));
  assert.ok(notice.includes(thresholdLine('7d', 70)));
  assert.ok(!notice.includes(thresholdLine('5h', 20)));
  assert.ok(!notice.includes(thresholdLine('7d', 20)));
});

test('TC-limits-per-window-03 the question on an explicit start with 5h 15 and 7d 60 left names the 5-hour window with 20% and the week with 70%', async () => {
  await start(15, 60);
  const asked = [];
  const terminal = { isTTY: true, ask: async (prompt) => { asked.push(prompt); return '3'; } };

  await harness.start({ ...steppedClock(START), terminal });

  assert.deepEqual(asked, [limitsQuestion(windows(15, 60), undefined, THRESHOLDS)]);
  assert.ok(asked[0].includes(`${thresholdLine('5h', 20)}\n${thresholdLine('7d', 70)}`));
});
