import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { startedRun } from '../../journal/support.mjs';
import { busyState } from '../../service/state/held-lock.mjs';
import { openIssue } from '../../owner/questions/support.mjs';
import { TEMP } from '../../support/temp.mjs';

const REASON = 'The journal holds 2 questions the owner was never asked. Ask each with ask <issue> or ask --new and tick its line, decide yourself what the decisions files leave to the team and tick it, or repeat with "unasked": "<why they cannot be asked now>" in the data.';
const FIRST = '- [ ] owner: Close the finished parent?';
const SECOND = '- [ ] Owner: Keep the old name?';

let run;
let before;

afterEach(async () => {
  if (before === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
  else process.env.CLAUDE_CODE_SESSION_ID = before;
  await run.close();
});

async function started() {
  before = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = 'sess-U';
  run = await startedRun();
}

const journalWith = (open, session) => ['Status: running', '# Autopilot run 2026-10-20 09:00', '', '## Open items', '', ...open, '', '## State', '', '## Previous session', '', '## This session', '', ...session, ''].join('\n');
const eventNames = () => existsSync(run.events) ? run.read(run.events).split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
const ledgerPath = () => join(process.env.AUTOPILOT_RESOURCES_DIR, 'leftovers.json');

function useLedger() {
  mkdirSync(process.env.AUTOPILOT_RESOURCES_DIR, { recursive: true });
  const entry = { path: resolve(TEMP), kind: 'folder', holder: 'h', agent: 'a', project: 'p', why: '', keep: null, since: new Date().toISOString(), state: 'in use', session: 'sess-U' };
  writeFileSync(ledgerPath(), JSON.stringify([entry]));
  return readFileSync(ledgerPath(), 'utf8');
}

async function askOn7012() {
  run.github.issues[7012] = openIssue('Pause an upload');
  run.github.board.set(7012, 'In progress');
  const asked = await steps.ask(run.context, ['7012', 'Pause it now?', 'Pause (recommended)', 'Keep going']);
  assert.equal(asked.ok, true);
}

test('TC-handoff-names-questions-01 the handoff names the questions that wait for the owner, and no key when none waits', async () => {
  await started();
  run.write(journalWith([], ['did a thing']));
  assert.equal('openQuestions' in (await run.handoff()), false);
  await askOn7012();
  run.write(journalWith([], ['did a thing']));

  const result = await run.handoff();

  assert.equal(result.ok, true);
  assert.deepEqual(result.openQuestions, [{ issue: 7012, title: 'Pause an upload' }]);
  assert.match(run.read(run.journal), /## Previous session\n\ndid a thing\n- leftovers/);
});

test('TC-handoff-names-questions-02 the handoff refuses over unticked owner lines, names them and changes nothing', async () => {
  await started();
  run.write(journalWith([FIRST], [SECOND, 'work']));
  const ledger = useLedger();
  const journal = run.read(run.journal);
  const events = eventNames().length;

  const result = await run.handoff();

  assert.deepEqual(result, { ok: false, unasked: ['Close the finished parent?', 'Keep the old name?'], reason: REASON });
  assert.equal(run.read(run.journal), journal);
  assert.equal(existsSync(run.historyPath), false);
  assert.equal(eventNames().length, events);
  assert.equal(readFileSync(ledgerPath(), 'utf8'), ledger);
  run.write(run.read(run.journal).replace(FIRST, FIRST.replace('[ ]', '[x]')).replace(SECOND, SECOND.replace('[ ]', '[X]')));

  assert.equal((await run.handoff()).ok, true);
  assert.match(run.read(run.journal), /## Previous session\n\n- \[X\] Owner: Keep the old name\?\nwork/);
});

test('TC-handoff-names-questions-03 a reason lets the handoff go on, start names the line, and run_finished still refuses', async () => {
  await started();
  run.write(journalWith([FIRST], ['work']));

  for (const bad of ['', '  ', 5, null]) {
    const refused = await run.handoff({ unasked: bad });
    assert.equal(refused.ok, false);
    assert.deepEqual(refused.unasked, ['Close the finished parent?']);
  }
  const finished = await steps.log(run.context, ['run_finished', '{"unasked":"the service does not answer"}']);
  assert.equal(finished.ok, false);
  assert.equal(finished.reason, 'The journal holds 1 question the owner was never asked, and the run stays open. Ask each with ask <issue> or ask --new and tick its line, or decide yourself what the decisions files leave to the team and tick it. A session that cannot ask now ends with log handoff and its "unasked": "<why they cannot be asked now>".');
  assert.equal(run.read(run.journal).split('\n')[0], 'Status: running');

  const result = await run.handoff({ unasked: 'the service does not answer' });

  assert.equal(result.ok, true);
  assert.deepEqual(result.unasked, ['Close the finished parent?']);
  assert.equal(eventNames().find((event) => event.event === 'handoff').unasked, 'the service does not answer');
  assert.ok(run.read(run.journal).includes(FIRST));
  assert.deepEqual((await run.start()).unasked, ['Close the finished parent?']);
});

test('TC-handoff-names-questions-04 lines that are not the form do not refuse, and a late handoff carries the questions', async () => {
  await started();
  const examples = ['- [x] owner: Close it?', '- [ ] Tell the owner about the new tag', '- [ ] The owner: asked twice', 'owner: no list item'];
  run.write(journalWith(examples, ['work']));

  const result = await run.handoff();

  assert.equal(result.ok, true);
  assert.equal('unasked' in result, false);
  assert.equal('unasked' in (await run.start()), false);
  run.write(journalWith([FIRST], ['work']));

  const late = await run.handoff({ rotatedLate: true });

  assert.equal(late.ok, true);
  assert.deepEqual(late.unasked, ['Close the finished parent?']);
});

test('a state file that cannot be read still lets the handoff go on and gives the reason instead of the list', async (t) => {
  await started();
  run.write(journalWith([], ['did a thing']));
  let time = Date.now();
  run.context.stateLock = { now: () => time, wait: () => { time += 5000; } };
  busyState(t, run.context);

  const result = await run.handoff();

  assert.equal(result.ok, true);
  assert.match(result.openQuestionsNotRead, /service\.json could not be used: EBUSY/);
  assert.equal('openQuestions' in result, false);
  assert.match(run.read(run.journal), /## Previous session\n\ndid a thing\n- leftovers/);
});
