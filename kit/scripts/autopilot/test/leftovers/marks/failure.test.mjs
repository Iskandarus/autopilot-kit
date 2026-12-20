import { ISSUE, LEDGER, SESSION, arrange, entryOf, holdLock, ledgerText, merge, seed, startRun } from './support.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, writeFileSync } from 'node:fs';
import { emptyTemplate } from '../../../run/sections.mjs';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { missingHandoffNote } from '../../../run/handoff/missing.mjs';
import { steps } from '../../../skill.mjs';

let run;
let release = () => {};

beforeEach(async () => {
  run = await arrange();
});

afterEach(async () => {
  const letGo = release;
  release = () => {};
  process.env.CLAUDE_CODE_SESSION_ID = SESSION;
  try {
    letGo();
  } finally {
    await run.close();
  }
});

const entries = () => [entryOf('mine', { session: SESSION, task: ISSUE }), entryOf('cut', { session: 'sess-cut' })];

async function withJournal() {
  const { journal } = await startRun(run.context);
  writeFileSync(journal, emptyTemplate('2026-12-08').replace('## This session\n', '## This session\n\n- did a thing\n'));
  appendFileSync(`${journal}`, `\n${missingHandoffNote('sess-cut')}\n`);
}

const examples = {
  'log handoff': async () => {
    await withJournal();
    const answer = await steps.log(run.context, ['handoff', '{"reason":"small"}']);
    assert.equal(answer.ok, true);
    return answer;
  },
  'log run_finished': async () => {
    await withJournal();
    const answer = await steps.log(run.context, ['run_finished', '{}']);
    assert.equal(answer.ok, true);
    return answer;
  },
  'the merged close of next': async () => {
    const merged = await merge(run);
    assert.equal(merged.issue, ISSUE);
    assert.equal(run.github.board.get(ISSUE), 'Done');
    return merged;
  },
  'status cancelled': async () => {
    const answer = await steps.status(run.context, [String(ISSUE), 'cancelled']);
    assert.equal(answer.ok, true);
    assert.equal(run.github.board.get(ISSUE), 'Cancelled');
    return answer;
  },
  start: async () => {
    process.env.CLAUDE_CODE_SESSION_ID = 'sess-cut';
    const first = await startRun(run.context);
    appendFileSync(first.journal, `\n${missingHandoffNote('sess-cut')}\n`);
    process.env.CLAUDE_CODE_SESSION_ID = SESSION;
    const answer = await startRun(run.context);
    assert.deepEqual(answer.handoffMissing, ['sess-cut']);
    return answer;
  },
};

for (const [what, step] of Object.entries(examples)) {
  describe(what, () => {
    test(`TC-leftovers-marks-03 ${what} with a ledger that is not JSON gives its normal answer plus ledger ok false naming the file, and the ledger stays`, async () => {
      seed('not json');

      const answer = await step();

      assert.equal(answer.ledger.ok, false);
      assert.ok(answer.ledger.reason.includes(LEDGER), answer.ledger.reason);
      assert.equal(ledgerText(), 'not json');
    });

    test(`TC-leftovers-marks-03 ${what} with the ledger lock held past its wait gives its normal answer plus ledger ok false naming the file, and the ledger stays`, async () => {
      seed(entries());
      const text = ledgerText();
      release = holdLock(run.context);

      const answer = await step();

      assert.equal(answer.ledger.ok, false);
      assert.ok(answer.ledger.reason.includes(LEDGER), answer.ledger.reason);
      assert.equal(ledgerText(), text);
    });
  });
}
