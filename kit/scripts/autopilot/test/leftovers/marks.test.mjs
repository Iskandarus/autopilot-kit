import { SESSION, arrange, entryOf, ledgerEntries, seed, startRun } from './marks/support.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { emptyTemplate } from '../../run/sections.mjs';

let run;
let journal;

beforeEach(async () => {
  run = await arrange();
  journal = (await startRun(run.context)).journal;
  writeFileSync(journal, emptyTemplate('2026-12-08').replace('## This session\n', '## This session\n\n- did a thing\n'));
});

afterEach(async () => {
  process.env.CLAUDE_CODE_SESSION_ID = SESSION;
  await run.close();
});

const previous = () => readFileSync(journal, 'utf8').split(/^## /m).find((part) => part.startsWith('Previous session')).trim().split('\n');
const log = (event, data = '{}') => steps.log(run.context, [event, data]);

function ledgerOfTwoSessions() {
  const entries = [entryOf('use-1', { session: SESSION }), entryOf('use-2', { session: SESSION, keep: 'for the owner' }), entryOf('refused', { session: SESSION, state: 'refused', refusal: { reason: 'access denied', at: '2026-12-08T10:00:00.000Z', by: SESSION } }), entryOf('other', { session: 'sess-B' })];
  seed(entries);
  return entries;
}

test('TC-leftovers-marks-01 the handoff marks the in-use entries of the current session left before the line, run_finished then marks none, and with no session id nothing is marked', async () => {
  const entries = ledgerOfTwoSessions();

  const answer = await log('handoff', '{"reason":"small"}');

  assert.deepEqual(answer.ledger, { ok: true, marked: 2 });
  const after = ledgerEntries();
  assert.deepEqual(after.map((entry) => entry.state), ['left', 'left', 'refused', 'in use']);
  for (const entry of after.slice(0, 2)) assert.ok(Number.isFinite(Date.parse(entry.leftAt)));
  assert.deepEqual(after.slice(2), entries.slice(2));
  assert.equal(after[1].keep, 'for the owner');
  assert.match(previous().at(-1), /^- leftovers: 3 in the ledger \(0 in use, 2 left, 1 refused: .*\(access denied\)\)$/);

  assert.deepEqual((await log('run_finished')).ledger, { ok: true, marked: 0 });
});

test('TC-leftovers-marks-01 run_finished marks what is still in use, and with no session id nothing is marked', async () => {
  ledgerOfTwoSessions();
  delete process.env.CLAUDE_CODE_SESSION_ID;
  const before = readFileSync(journal, 'utf8');

  const answer = await log('handoff', '{"reason":"small"}');

  assert.deepEqual(answer.ledger, { ok: true, marked: 0 });
  assert.deepEqual(ledgerEntries().map((entry) => entry.state), ['in use', 'in use', 'refused', 'in use']);
  assert.notEqual(readFileSync(journal, 'utf8'), before);

  process.env.CLAUDE_CODE_SESSION_ID = SESSION;
  const finished = await log('run_finished');
  assert.deepEqual(finished.ledger, { ok: true, marked: 2 });
});
