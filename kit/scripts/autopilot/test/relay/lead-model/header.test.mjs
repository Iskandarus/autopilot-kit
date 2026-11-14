import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { MINUTE, closingText, drive, lead, turnEnd, typed } from '../interactive/fake-window.mjs';
import { closeHarness, closing, runFeed } from '../feed/support.mjs';
import { relayHarness } from '../support.mjs';

const ID = 'cccccccc-3333-4333-8333-333333333333';
const NOTE = (model) => `- relay: session ${ID} runs its Lead on --lead-model ${model}, started by the owner`;

let run;
let harness;

afterEach(async () => {
  await closeHarness(run);
  await harness?.service.close();
  run = null;
  harness = null;
});

const headerOf = (lines) => lines.find((line) => line.startsWith('== session 1'));

test('TC-relay-lead-model-02 a headless relay with --lead-model prints the model at the end of the header and writes one journal line', async () => {
  run = await runFeed({ sessions: [{ closing: closing('nothing_left', 0) }], ids: [ID], options: { leadModel: 'sonnet' }, endWith: true });

  assert.equal(headerOf(run.lines), `== session 1 | ${ID} | batch 3 | start | lead sonnet ==`);
  const journal = readFileSync(run.harness.journal, 'utf8');
  assert.equal(journal.split('\n').filter((line) => line === NOTE('sonnet')).length, 1);
});

test('TC-relay-lead-model-02 without the flag the header ends with lead account default and the journal gets no model line', async () => {
  run = await runFeed({ sessions: [{ closing: closing('nothing_left', 0) }], ids: [ID], endWith: true });

  assert.equal(headerOf(run.lines), `== session 1 | ${ID} | batch 3 | start | lead account default ==`);
  assert.equal(readFileSync(run.harness.journal, 'utf8').includes('--lead-model'), false);
});

test('TC-relay-lead-model-02 the --interactive relay prints the same header and writes the same journal line', async () => {
  const lines = [];
  const out = { isTTY: false, write: (text) => lines.push(...text.split('\n').filter(Boolean)) };
  harness = await relayHarness({
    ids: [ID],
    windows: [{
      writes: [{ at: 0, entries: [typed('the prompt')] }, { at: MINUTE, entries: [lead(closingText('stopped', 0)), turnEnd()] }],
      onOpen: () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }),
    }],
  });

  await drive(harness.sessionClock, harness.start({ batch: 3, leadModel: 'sonnet', out }));

  assert.equal(headerOf(lines), `== session 1 | ${ID} | batch 3 | start | lead sonnet ==`);
  assert.equal(readFileSync(harness.journal, 'utf8').split('\n').filter((line) => line === NOTE('sonnet')).length, 1);
});

test('TC-relay-lead-model-02 with --quiet no header is printed and the journal line is still written', async () => {
  run = await runFeed({ sessions: [{ closing: closing('nothing_left', 0) }], ids: [ID], options: { leadModel: 'opus', quiet: true }, endWith: true });

  assert.equal(run.lines.some((line) => line.startsWith('== session')), false);
  assert.ok(readFileSync(run.harness.journal, 'utf8').includes(NOTE('opus')));
});
