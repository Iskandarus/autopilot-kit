import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { main as analyzer } from '../../../analyze/analyze.mjs';
import { connect } from '../../../service/api.mjs';
import { text } from '../../../service/texts.mjs';
import { steps } from '../../../skill.mjs';
import { closing, listed, relayHarness, sessionLayout, snapshot, until, write } from '../support.mjs';

let harness;
let s1;

const CLEARED = ['S1/subagents/agent-a.jsonl', 'S1/subagents/agent-a.meta.json', 'S1/tool-results/x.txt', 'S1/tasks/b.output'];

function runFiles({ runs }) {
  writeFileSync(join(runs, 'run-2026-10-18-1100.events.jsonl'), '{"ts":"2026-10-18T11:00:00.000Z","event":"session_start","session":"S2"}\n{"ts":"2026-10-18T11:30:00.000Z","event":"session_start","session":"S1"}\n{"ts":"2026-10-18T11:45:00.000Z","event":"handoff","reason":"batch"}\n');
  writeFileSync(join(runs, 'run-2026-10-18-1100.metrics.json'), '{"run":"2026-10-18"}\n');
}

async function setUp(sessions = [{ closing: closing('nothing_left', 0) }]) {
  harness = await relayHarness({ ids: ['S1', 'S2'], sessions: [] });
  s1 = sessionLayout(harness, 'S1');
  write(sessionLayout(harness, 'S2'));
  runFiles(harness);
  harness.plan(sessions.map((session) => ({ ...session, files: s1 })));
}

const everything = () => snapshot(harness.projects, harness.temp, harness.runs);
const sessionFiles = () => snapshot(harness.projects, harness.temp);
const shortNames = (files) => [...listed(harness.projects, files), ...listed(harness.temp, files)].filter((path) => !path.startsWith('..')).sort();

function assertClearedS1(before, after) {
  for (const path of Object.keys(before)) {
    const short = [harness.projects, harness.temp].map((folder) => listed(folder, { [path]: '' })[0]).find((name) => !name.startsWith('..'));
    if (short && CLEARED.includes(short)) assert.equal(after[path], undefined, `${short} is gone`);
    else assert.equal(after[path], before[path], `${short ?? path} is unchanged`);
  }
}

const metricsPath = () => join(harness.runs, 'run-2026-10-18-1100.metrics.json');

function metricsAtReport() {
  const seen = {};
  const push = harness.order.push.bind(harness.order);
  harness.order.push = (entry, ...rest) => {
    if (/^report /.test(entry)) seen.text = readFileSync(metricsPath(), 'utf8');
    return push(entry, ...rest);
  };
  return seen;
}

beforeEach(() => setUp());

afterEach(() => harness.service.close());

test('TC-batch-sessions-02 the relay sends the report of S1 first and then clears only its subagents, tool results and task outputs', async () => {
  const before = { ...everything(), ...s1 };
  const atReport = metricsAtReport();
  const finished = harness.start();
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);

  const reported = harness.order.findIndex((entry) => /^report S1$/.test(entry));
  assert.ok(reported >= 0, 'the report reached the service');
  assert.ok(reported < harness.order.indexOf('cleared S1'), 'the report came before the clearing');
  const after = everything();
  assert.deepEqual(shortNames(after), shortNames(before).filter((name) => !CLEARED.includes(name)));
  for (const path of Object.keys(s1).filter((file) => /S1\.jsonl$|scratchpad/.test(file))) assert.equal(after[path], s1[path]);
  for (const [path, content] of Object.entries(sessionLayout(harness, 'S2'))) assert.equal(after[path], content);
  assert.equal(after[harness.journal], before[harness.journal]);
  assert.equal(after[join(harness.runs, 'run-2026-10-18-1100.events.jsonl')], before[join(harness.runs, 'run-2026-10-18-1100.events.jsonl')]);
  assert.equal(JSON.parse(atReport.text).run, '2026-10-18');
  assert.equal(after[metricsPath()], atReport.text);
});

test('TC-batch-sessions-02 the next report still counts the subagents of S1 after S1 was cleared', async () => {
  const finished = harness.start();
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  await finished;
  const reported = JSON.parse(readFileSync(join(harness.runs, 'run-2026-10-18-1100.metrics.json'), 'utf8'));

  const next = await analyzer([harness.journal]);

  const metrics = JSON.parse(readFileSync(next.metrics, 'utf8'));
  assert.equal(reported.tokens.total, 300);
  assert.equal(metrics.tokens.total, reported.tokens.total);
  assert.equal(metrics.roles.flutter.tokens.total, 300);
});

const refuseTheReport = () => harness.service.state.sessionAnswers.push([502, { detail: 'Telegram did not take the session report: refused by the test' }]);
const chatContext = () => ({ root: harness.root, stateDir: harness.stateDir, service: connect({ url: harness.service.url, token: harness.service.token }) });
const keptRunFiles = () => Object.fromEntries([harness.journal, join(harness.runs, 'run-2026-10-18-1100.events.jsonl')].map((path) => [path, readFileSync(path, 'utf8')]));

test('TC-batch-sessions-02 cleanup S1 as the editor chat step sends the report itself first, then clears the same folders and keeps the rest unchanged', async () => {
  write(s1);
  const before = { ...sessionFiles(), ...keptRunFiles() };
  const atReport = metricsAtReport();

  const result = await steps.cleanup(chatContext(), ['S1']);

  assert.equal(result.ok, true);
  assert.equal(readFileSync(metricsPath(), 'utf8'), atReport.text);
  assert.equal(harness.service.state.sessions.length, 1);
  assert.equal(result.removed.length, 3);
  assertClearedS1(before, { ...sessionFiles(), ...keptRunFiles() });
});

test('TC-batch-sessions-03 cleanup S1 as the editor chat step deletes nothing when the report fails', async () => {
  write(s1);
  refuseTheReport();
  const before = sessionFiles();

  const result = await steps.cleanup(chatContext(), ['S1']);

  assert.equal(result.ok, false);
  assert.equal(result.kind, 'report_failed');
  assert.match(result.reason, /POST \/api\/sessions answered 502/);
  assert.deepEqual(sessionFiles(), before);
});

for (const id of ['../S2', '..\\S2', 'S1/../S2', '..']) {
  test(`TC-batch-sessions-02 a session id of ${id} is refused and deletes nothing`, async () => {
    write(s1);
    const before = everything();

    const result = await steps.cleanup({ root: harness.root, stateDir: harness.stateDir }, [id]);

    assert.equal(result.ok, false);
    assert.match(result.reason, /not a plain session id: nothing was deleted/);
    assert.deepEqual(everything(), before);
  });
}

const failures = [
  { name: 'an analyzer that exits non-zero', analyzer: [process.execPath, '-e', 'process.exit(3)'], reason: /the analyzer exited with code 3/ },
  { name: 'a service that answers 502 to the report', refuse: true, reason: /POST \/api\/sessions answered 502/ },
];

for (const example of failures) {
  test(`TC-batch-sessions-03 with ${example.name} nothing is deleted, the owner is told, the relay stops and the journal says S1 was not cleared`, async () => {
    if (example.refuse) refuseTheReport();
    const before = sessionFiles();

    const code = await harness.start(example.analyzer ? { analyzer: example.analyzer } : {});

    const after = sessionFiles();
    assert.equal(code, 0);
    assert.deepEqual(Object.keys(after).sort(), [...Object.keys(before), ...Object.keys(s1)].sort());
    assert.equal(harness.calls().length, 1);
    assert.equal(harness.service.state.notices.length, 1);
    assert.match(harness.service.state.notices[0].text, /S1/);
    assert.match(harness.service.state.notices[0].text, example.reason);
    assert.match(readFileSync(harness.journal, 'utf8'), /session S1 was not cleared: /);
    assert.equal(harness.order.includes('cleared S1'), false);
  });
}

test('TC-batch-sessions-03 a refused cleanup after a sent report gets its own notice, and the relay stops', async () => {
  const outside = mkdtempSync(join(dirname(harness.root), 'outside-'));
  writeFileSync(join(outside, 'keep.txt'), 'not the session');
  symlinkSync(outside, join(harness.projects, 'S1'), 'junction');
  harness.plan([{ closing: closing('nothing_left', 0) }]);

  const code = await harness.start();

  assert.equal(code, 0);
  assert.equal(harness.service.state.sessions.length, 1);
  assert.equal(harness.service.state.notices.length, 1);
  assert.ok(harness.service.state.notices[0].text.startsWith(text('notClearedCleanup', { session: 'S1', reason: 'A link or not a plain folder on the way' }).slice(0, -2)));
  assert.equal(readFileSync(join(outside, 'keep.txt'), 'utf8'), 'not the session');
  assert.match(readFileSync(harness.journal, 'utf8'), /session S1 was not cleared: /);
});
