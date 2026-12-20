import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, utimesSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { clearLogs } from '../../../run/clear/logs.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { snapshot, write } from '../../support/session-world.mjs';

const SENT = [process.execPath, '-e', 'console.log(JSON.stringify({ ok: true, sent: true }))'];
const JOURNAL = 'Status: running\n# Autopilot run 2026-10-31 10:00\n\n## Open items\n\n## State\n\n### 101 Demo\n\n- branch: ops/demo\n\n## Previous session\n\n## This session\n';
const STARTS = ['S0', 'S1', 'S2', 'S4'].map((session, index) => JSON.stringify({ ts: `2026-10-31T10:0${index}:00.000Z`, event: 'session_start', session })).join('\n');
const WRITTEN_IN_ORDER = ['session-S0.jsonl', 'session-S1.jsonl', 'session-S2.jsonl', 'session-S3.jsonl', 'session-S4.jsonl', 'baseline-old.log', 'baseline-new.log'];
const KEPT = ['baseline-new.log', 'ready-101-a.log', 'ready-101-b.log', 'session-S3.jsonl', 'session-S4.jsonl'];

let root;
let runs;
let logs;
let journal;

beforeEach(() => {
  root = dirname(fakeGitHub().commonDir);
  runs = join(root, '.git', 'autopilot');
  logs = join(runs, 'logs');
  journal = join(runs, 'run-2026-10-31-1000.md');
  write({
    [journal]: JOURNAL,
    [join(runs, 'run-2026-10-31-1000.events.jsonl')]: `${STARTS}\n`,
    ...Object.fromEntries([...WRITTEN_IN_ORDER, 'ready-101-a.log', 'ready-101-b.log', 'ready-102-c.log'].map((name) => [join(logs, name), `content of ${name}`])),
  });
  WRITTEN_IN_ORDER.forEach((name, index) => {
    const at = new Date(Date.UTC(2026, 9, 31, 10, index));
    utimesSync(join(logs, name), at, at);
  });
});

const logNames = () => readdirSync(logs).sort();
const cleanup = (analyzer = SENT) => steps.cleanup({ root, analyzer }, ['S4']);

test('TC-logs-cleanup-01 cleanup keeps the two session copies written last, the check logs of the tasks in State and the newest baseline log', async () => {
  const result = await cleanup();

  assert.equal(result.ok, true, result.reason);
  assert.equal(result.logsRemoved, 5);
  assert.deepEqual(logNames(), KEPT);
  for (const name of KEPT) assert.equal(readFileSync(join(logs, name), 'utf8'), `content of ${name}`);
});

test('TC-logs-cleanup-02 log run_finished finishes the journal and keeps the same files in logs', async () => {
  const result = await steps.log({ root }, ['run_finished', '{}']);

  assert.equal(result.ok, true);
  assert.equal(result.logsRemoved, 5);
  assert.equal(readFileSync(journal, 'utf8').split('\n', 1)[0], 'Status: finished');
  assert.deepEqual(logNames(), KEPT);
});

const unsent = [
  { name: 'answers that the report was not sent', analyzer: [process.execPath, '-e', 'console.log(JSON.stringify({ ok: true, sent: false }))'] },
  { name: 'exits with code 1', analyzer: [process.execPath, '-e', 'process.exit(1)'] },
];

for (const example of unsent) {
  test(`TC-logs-cleanup-03 when the analyzer ${example.name}, cleanup deletes nothing from logs`, async () => {
    const before = snapshot(logs);

    const result = await cleanup(example.analyzer);

    assert.equal(result.ok, false);
    assert.equal(result.kind, 'report_failed');
    assert.deepEqual(snapshot(logs), before);
  });
}

test('TC-logs-cleanup-04 a session copy in use is skipped and listed as busy, and nothing but the rule\'s files in logs is touched', () => {
  write({
    [join(logs, 'notes.txt')]: 'not a log of the rule',
    [join(runs, 'prompts', 'p.md')]: 'a prompt',
    [join(runs, 'tmp', 't.txt')]: 'a temp file',
    [join(runs, 'ready-102-x.log')]: 'beside the logs',
  });
  const beside = Object.fromEntries(Object.entries(snapshot(runs)).filter(([path]) => dirname(path) !== logs));
  const inUse = join(logs, 'session-S1.jsonl');
  const unlink = (path) => {
    if (path === inUse) throw Object.assign(new Error('in use'), { code: 'EBUSY' });
    unlinkSync(path);
  };

  const result = clearLogs(root, journal, { unlink });

  assert.equal(result.ok, true);
  assert.deepEqual(result.busy, [inUse]);
  assert.deepEqual(result.removed.sort(), ['baseline-old.log', 'ready-102-c.log', 'session-S0.jsonl', 'session-S2.jsonl']);
  assert.deepEqual(logNames(), [...KEPT, 'notes.txt', 'session-S1.jsonl'].sort());
  assert.equal(readFileSync(join(logs, 'notes.txt'), 'utf8'), 'not a log of the rule');
  assert.deepEqual(Object.fromEntries(Object.entries(snapshot(runs)).filter(([path]) => dirname(path) !== logs)), beside);
});

test('TC-logs-cleanup-05 a logs folder that is a junction is refused after the report, and the folder behind it is unchanged', async () => {
  const outside = mkdtempSync(join(dirname(root), 'outside-'));
  write({ [join(outside, 'session-S1.jsonl')]: 'not the run', [join(outside, 'baseline-x.log')]: 'not the run' });
  rmSync(logs, { recursive: true });
  symlinkSync(outside, logs, 'junction');
  const before = snapshot(outside);

  const result = await cleanup();

  assert.equal(result.ok, false);
  assert.equal(result.kind, 'cleanup_refused');
  assert.ok(result.reason.includes(logs), result.reason);
  assert.deepEqual(snapshot(outside), before);
});

test('the checks logs and the checks records of a task not in State are removed, and those of a task in State kept', () => {
  const records = join(runs, 'checks');
  write({ [join(logs, 'checks-101-a.log')]: 'kept', [join(logs, 'checks-102-c.log')]: 'gone', [join(records, '101.json')]: '{}', [join(records, '102.json')]: '{}', [join(records, 'notes.txt')]: 'not a record' });

  const result = clearLogs(root, journal);

  assert.equal(result.ok, true);
  assert.ok(result.removed.includes('checks-102-c.log'));
  assert.ok(result.removed.includes('checks/102.json'));
  assert.ok(logNames().includes('checks-101-a.log'));
  assert.equal(logNames().includes('checks-102-c.log'), false);
  assert.deepEqual(readdirSync(records).sort(), ['101.json', 'notes.txt']);
});
