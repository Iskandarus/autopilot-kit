process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { headingsOf, merged, startedRun } from './support.mjs';

let run;

afterEach(() => run.close());

const journalWith = (parts) => ['Status: running', '# Autopilot run 2026-10-20 09:00', '', ...parts, ''].join('\n');

test('TC-journal-per-session-02 a handoff moves This session to Previous session and Previous session to the history file; an empty This session changes nothing', async () => {
  run = await startedRun();
  run.write(journalWith(['## Open items', '', '- [ ] keep me', '', '## State', '', 'state text', '', '## Previous session', '', 'P line one', 'P line two', '', '## This session', '', 'T line', '']));

  const result = await run.handoff();

  assert.deepEqual(result, { ok: true, ledger: { ok: true, marked: 0 } });
  assert.equal(run.read(run.historyPath), '## Session 1\n\nP line one\nP line two\n');
  assert.equal(run.read(run.journal), 'Status: running\n# Autopilot run 2026-10-20 09:00\n\n## Open items\n\n- [ ] keep me\n\n## State\n\nstate text\n\n## Previous session\n\nT line\n- leftovers: none in the ledger\n\n## This session\n');
  assert.ok(run.read(run.events).includes('"event":"handoff"'));
  const before = [run.read(run.journal), run.read(run.historyPath)];
  await run.handoff();
  assert.deepEqual([run.read(run.journal), run.read(run.historyPath)], before);
  run.write(run.read(run.journal).replace('## This session\n', '## This session\n\nT2 line\n'));

  await run.handoff();

  assert.equal(run.read(run.historyPath), '## Session 1\n\nP line one\nP line two\n\n## Session 2\n\nT line\n- leftovers: none in the ledger\n');
  assert.match(run.read(run.journal), /## Previous session\n\nT2 line\n- leftovers: none in the ledger\n\n## This session\n$/);
});

test('TC-journal-per-session-03 a handoff drops done open items and merged tasks from the journal and keeps them in the history file', async () => {
  run = await startedRun();
  run.write(journalWith([
    '## Open items', '', '- [x] ship the thing', '  and its tail', '- [ ] still open', '  open tail', '',
    '## State', '', 'Lead notes', '', '### 11 Pause an upload', '- branch: ops/pause', '- agent: a1 | ops | m | t | 1', '', '### 12 Rename a tag', '- branch: ops/rename', '',
    '## Previous session', '', 'P', '', '## This session', '', 'T', '',
  ]));
  merged(run.journal, 11);

  await run.handoff();

  const journal = run.read(run.journal);
  const history = run.read(run.historyPath);
  assert.ok(!journal.includes('ship the thing') && !journal.includes('and its tail'));
  assert.ok(!journal.includes('### 11') && !journal.includes('ops/pause'));
  assert.ok(journal.includes('- [ ] still open\n  open tail') && journal.includes('### 12 Rename a tag\n- branch: ops/rename') && journal.includes('Lead notes'));
  assert.ok(history.includes('- [x] ship the thing\n  and its tail'));
  assert.ok(history.includes('### 11 Pause an upload\n- branch: ops/pause\n- agent: a1 | ops | m | t | 1'));
  assert.ok(history.startsWith('## Session 1\n\nP\n'));
});

const lines = (text) => text.split('\n').filter((line) => line.trim() !== '');

function countOf(items) {
  const counts = new Map();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

function everyLineKept(before, journal, history) {
  const expected = countOf(lines(before).map((line) => (line.startsWith('## Session') ? `Legacy heading: ${line.slice(3)}` : line)));
  const kept = countOf([...lines(journal), ...lines(history)].filter((line) => !/^## Session \d+$/.test(line)));
  for (const [line, count] of expected) assert.equal(kept.get(line) ?? 0, count, `line count differs: ${line}`);
  const addedHeadings = ['## Previous session', '## This session', '### Dropped open items', '- leftovers: none in the ledger'];
  for (const [line, count] of kept) if (!addedHeadings.includes(line)) assert.equal(expected.get(line) ?? 0, count, `line added: ${line}`);
}

const LEGACY = [
  'Status: running', '# Autopilot run 2026-10-18 17:53', '', '## Checks in use', 'check one', '', '## Known failures', 'failure one', '', '## Tasks in flight', '',
  '### 21 Legacy task', '- branch: ops/legacy', '', '## Handoff', 'old handoff', '',
  '## Session 2026-10-19', 'first body', '', '## Session 2026-10-20 relay (batch 1)', 'second body', 'second more', '', '## Session 2026-10-21 chat', 'third body', '',
].join('\n');

test('TC-journal-per-session-05 start splits a legacy journal once: head and newest session stay, the older sessions go to the history file in order', async () => {
  run = await startedRun();
  run.write(LEGACY);

  await run.start();

  const journal = run.read(run.journal);
  const history = run.read(run.historyPath);
  assert.ok(journal.startsWith('Status: running\n# Autopilot run 2026-10-18 17:53\n\n## Checks in use\ncheck one\n\n## Known failures\nfailure one\n\n## Tasks in flight\n\n### 21 Legacy task\n- branch: ops/legacy\n\n## Handoff\nold handoff\n'));
  assert.deepEqual(headingsOf(journal).slice(-2), ['Previous session', 'This session']);
  assert.match(journal, /## This session\n\nLegacy heading: Session 2026-10-21 chat\n\nthird body\n$/);
  assert.ok(!journal.includes('first body') && !journal.includes('second body'));
  assert.match(history, /^## Session 1\n\nLegacy heading: Session 2026-10-19\n\nfirst body\n\n## Session 2\n\nLegacy heading: Session 2026-10-20 relay \(batch 1\)\n\nsecond body\nsecond more\n$/);
  const after = [journal, history];
  await run.start();
  assert.deepEqual([run.read(run.journal), run.read(run.historyPath)], after);
  everyLineKept(LEGACY, journal, history);
});

test('TC-journal-per-session-05 a journal with a missing or reordered heading loses no line in the split or the rotation', async () => {
  run = await startedRun();
  const odd = journalWith([
    '## This session', '', 'T odd', '', '## Open items', '', '- [x] done odd', '', '## Session old one', 'old one', '', '## Session old two', 'old two', '', '## State', '', '### 31 Odd', '- branch: ops/odd', '',
  ]);
  run.write(odd);
  merged(run.journal, 31);

  await run.start();
  await run.handoff();
  await run.handoff();

  const journal = run.read(run.journal);
  everyLineKept(odd, journal, run.read(run.historyPath));
  assert.deepEqual(headingsOf(journal).filter((name) => /session/i.test(name)).sort(), ['Previous session', 'This session']);

  const bare = 'Status: running\n# Autopilot run 2026-10-20 09:00\n\n## State\n\n### 32 No sessions\n\n## Handoff\nnote\n';
  run.write(bare);
  await run.start();
  await run.handoff();
  assert.equal(run.read(run.journal), bare);
});
