import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { RESUMING, STOPPED_BY_OWNER, heldByLimits, limitsQuestion, resetAt } from '../../support/notices.mjs';
import { PassThrough } from 'node:stream';
import { processTerminal } from '../../../relay/limits/terminal.mjs';
import { closing, relayHarness } from '../support.mjs';
import { START, WEEKLY_RESET, afterMargin, cleanLimitFiles, limitFiles, once, readMark, steppedClock, stopWhileWaiting, texts, writeLimits, writeMark } from '../limit-resume/support.mjs';

let harness;

afterEach(async () => {
  cleanLimitFiles();
  await harness.service.close();
});

const SOON = '2026-10-18T13:30:00.000Z';
const idle = () => ({ closing: closing('nothing_left', 0) });
const windows = (left5h) => [['5h', left5h, resetAt(SOON, START)], ['7d', 60, resetAt(WEEKLY_RESET, START)]];

function terminalAnswering(...answers) {
  const asked = [];
  const terminal = {
    isTTY: true,
    ask: async (prompt) => {
      asked.push({ prompt, calls: harness.calls().length });
      return answers.shift() ?? '';
    },
  };
  return { terminal, asked };
}

async function lowStart(sessions = [idle(), idle()]) {
  limitFiles();
  writeLimits({ five_hour: [85, SOON], seven_day: [40, WEEKLY_RESET] });
  harness = await relayHarness({ sessions });
}

for (const resume of [false, true]) {
  const how = resume ? 'with --resume' : 'without --resume';

  test(`TC-limits-ask-03 ${how} the question comes before any spawn with the figures, the threshold and three choices`, async () => {
    await lowStart();
    if (resume) writeMark(harness.stateDir, {});
    const { terminal, asked } = terminalAnswering('3');

    assert.equal(await harness.start({ ...steppedClock(START), terminal, resume }), 0);

    assert.deepEqual(asked, [{ prompt: limitsQuestion(windows(15)), calls: 0 }]);
  });

  test(`TC-limits-ask-03 ${how} 1 starts at once without waiting`, async () => {
    await lowStart();
    if (resume) writeMark(harness.stateDir, {});
    const { terminal } = terminalAnswering('1');
    const seen = {};
    const clock = steppedClock(START, (at, count) => {
      seen.callsOnFirstSleep ??= harness.calls().length;
      if (count === 2) harness.service.addEvent('stop', { data: { mode: 'graceful' } });
    });

    assert.equal(await harness.start({ ...clock, terminal, resume }), 0);

    assert.equal(seen.callsOnFirstSleep, 1);
    assert.equal(harness.calls().length, 1);
  });

  test(`TC-limits-ask-03 ${how} 2 sleeps to the reset plus the margin, then spawns`, async () => {
    await lowStart();
    if (resume) writeMark(harness.stateDir, {});
    const { terminal } = terminalAnswering('2');
    const seen = {};
    const clock = steppedClock(START, once(afterMargin(SOON), () => {
      seen.calls = harness.calls().length;
      seen.mark = readMark(harness.stateDir);
    }));

    const finished = harness.start({ ...clock, terminal, resume });
    await stopWhileWaiting(harness);
    assert.equal(await finished, 0);

    assert.equal(seen.calls, 0);
    assert.equal(seen.mark.resumeAt, afterMargin(SOON));
    assert.equal(clock.sleeps.at(-1), afterMargin(SOON));
    assert.equal(harness.calls().length, 1);
    assert.deepEqual(texts(harness), [heldByLimits(windows(15)), RESUMING, STOPPED_BY_OWNER]);
  });

  for (const answer of ['', '3', 'x', undefined]) {
    test(`TC-limits-ask-03 ${how} the answer ${JSON.stringify(answer)} exits with code 0, no spawn, no notice and no marker`, async () => {
      await lowStart();
      const { terminal } = terminalAnswering(answer);
      const clock = steppedClock(START);

      assert.equal(await harness.start({ ...clock, terminal, resume }), 0);

      assert.equal(harness.calls().length, 0);
      assert.equal(clock.sleeps.length, 0);
      assert.deepEqual(texts(harness), []);
      assert.equal(existsSync(join(harness.stateDir, 'relay-stopped.json')), false);
    });
  }
}

test('TC-limits-ask-03 the question is not asked when nothing is low', async () => {
  limitFiles();
  writeLimits({ five_hour: [40, SOON], seven_day: [40, WEEKLY_RESET] });
  harness = await relayHarness({ sessions: [idle()] });
  const { terminal, asked } = terminalAnswering('3');

  const finished = harness.start({ ...steppedClock(START), terminal });
  await stopWhileWaiting(harness);
  assert.equal(await finished, 0);

  assert.deepEqual(asked, []);
  assert.equal(harness.calls().length, 1);
});

test('TC-limits-ask-03 a standard input that is not a terminal never asks and holds the start', async () => {
  await lowStart();
  const clock = steppedClock(START, (at, count) => {
    if (count === 2) harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  });

  assert.equal(await harness.start(clock), 0);

  assert.equal(harness.calls().length, 0);
});

test('TC-limits-ask-03 the default terminal reads a line from standard input, is not a terminal for a pipe and answers empty at the end of input', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const terminal = processTerminal(input, output);
  input.write('2\n');

  assert.equal(terminal.isTTY, false);
  assert.equal(await terminal.ask('Q: '), '2');
  assert.equal(output.read().toString(), 'Q: ');

});

test('TC-limits-ask-03 the default terminal answers empty at the end of input', async () => {
  const input = new PassThrough();
  const terminal = processTerminal(input, new PassThrough());
  const answer = terminal.ask('Q: ');

  input.end();

  assert.equal(await answer, '');
});
