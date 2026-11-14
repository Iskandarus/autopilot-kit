import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { missingHandoffNote, noteMissingHandoff } from '../../../relay/handoff.mjs';
import { eventsPathOf } from '../../../run/journal.mjs';
import { closing, relayHarness, until } from '../support.mjs';

const NOTE = '- relay: session S1 ended with the closing line but without log handoff; the next session rotates its notes first';
const CLOSING = closing('batch_done', 2);

let harness;

afterEach(async () => {
  await harness?.service.close();
  harness = null;
});

const event = (name, data = {}) => JSON.stringify({ ts: '2026-10-18T12:00:00Z', event: name, ...data });

function journalWith(events) {
  const journal = join(mkdtempSync(join(tmpdir(), 'handoff-')), 'run.md');
  writeFileSync(journal, '## This session\n\nnotes\n');
  writeFileSync(eventsPathOf(journal), events.length > 0 ? `${events.join('\n')}\n` : '');
  return journal;
}

const text = (journal) => readFileSync(journal, 'utf8');
const lines = (journal) => text(journal).split('\n').filter((line) => line === NOTE);

test('TC-closing-line-anywhere-06 a session with a closing line and no handoff after its session_start gets one line, and not a second one', () => {
  const journal = journalWith([event('session_start', { session: 'S1' }), event('ready', { issue: 4, session: 'S1' })]);

  assert.equal(noteMissingHandoff(journal, 'S1', CLOSING), true);
  assert.equal(noteMissingHandoff(journal, 'S1', CLOSING), false);

  assert.equal(missingHandoffNote('S1'), NOTE);
  assert.equal(lines(journal).length, 1);
  assert.match(text(journal), /^## This session\n\nnotes\n\n- relay: session S1 .*first\n$/);
});

test('TC-closing-line-anywhere-06 no line is written when the session handed off, has no session_start or ended with no closing line', () => {
  const handed = journalWith([event('session_start', { session: 'S1' }), event('handoff', { reason: 'batch' })]);
  const unstarted = journalWith([event('session_start', { session: 'S0' })]);
  const cut = journalWith([event('session_start', { session: 'S1' })]);

  assert.equal(noteMissingHandoff(handed, 'S1', CLOSING), false);
  assert.equal(noteMissingHandoff(unstarted, 'S1', CLOSING), false);
  assert.equal(noteMissingHandoff(cut, 'S1', null), false);
  for (const journal of [handed, unstarted, cut]) assert.equal(lines(journal).length, 0);
});

test('TC-closing-line-anywhere-06 a rotatedLate handoff logged inside the session is not its own', () => {
  const journal = journalWith([event('session_start', { session: 'S1' }), event('handoff', { rotatedLate: true })]);

  assert.equal(noteMissingHandoff(journal, 'S1', CLOSING), true);
});

const ANALYZER = (marker) => [process.execPath, '-e', `const fs = require('node:fs'); const at = process.argv.indexOf('--session'); fs.writeFileSync(${JSON.stringify(marker)} + process.argv[at + 1], fs.readFileSync(process.argv[1], 'utf8')); console.log('{"ok":true,"sent":true}');`];

async function relayOf(...extra) {
  harness = await relayHarness({ ids: ['S1', 'S2'], sessions: [] });
  const events = `${[event('session_start', { session: 'S1' }), ...extra].join('\n')}\n`;
  harness.plan([{ closing: CLOSING, files: { [eventsPathOf(harness.journal)]: events } }, { closing: closing('nothing_left', 0) }]);
  const marker = join(harness.stateDir, 'journal-at-report-');
  const finished = harness.start({ batch: 2, analyzer: ANALYZER(marker) });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);
  return `${marker}S1`;
}

test('TC-closing-line-anywhere-06 the relay writes the line into the journal before it reports the session', async () => {
  const atReport = await relayOf();

  assert.ok(readFileSync(atReport, 'utf8').includes(NOTE));
  assert.equal(lines(harness.journal).length, 1);
});

test('TC-closing-line-anywhere-06 the relay writes no line when the session logged handoff after its session_start', async () => {
  const atReport = await relayOf(event('handoff', { reason: 'batch' }));

  assert.equal(readFileSync(atReport, 'utf8').includes(NOTE), false);
  assert.equal(lines(harness.journal).length, 0);
});

async function relayOfCut(first) {
  harness = await relayHarness({ ids: ['S1', 'S2'], sessions: [] });
  const events = `${event('session_start', { session: 'S1' })}\n`;
  harness.plan([{ ...first, files: { [eventsPathOf(harness.journal)]: events } }, { closing: closing('nothing_left', 0) }]);
  const finished = harness.start({ batch: 2, analyzer: ANALYZER(join(harness.stateDir, 'journal-at-report-')) });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);
}

test('TC-closing-line-anywhere-06 the relay writes no line for a session cut by a non-zero exit with a closing line', async () => {
  const result = { type: 'result', subtype: 'success', is_error: false, result: `Batch over.\n${JSON.stringify(CLOSING)}` };
  await relayOfCut({ chunks: [`${JSON.stringify(result)}\n`], exit: 1 });

  assert.equal(lines(harness.journal).length, 0);
});

test('TC-closing-line-anywhere-06 the relay writes no line for a session cut by agents still running at its closing line', async () => {
  await relayOfCut({ closing: { status: 'batch_done', handedOver: 2, agentsRunning: 1 } });

  assert.equal(lines(harness.journal).length, 0);
});
