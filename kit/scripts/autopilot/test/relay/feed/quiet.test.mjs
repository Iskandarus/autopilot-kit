import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { call, closeHarness, closing, lead, runFeed } from './support.mjs';

let run;

afterEach(() => closeHarness(run));

const IDS = ['S1', 'S2', 'S3', 'S4', 'S5'];
const EVENTS = [lead('Taking the next task'), call('Bash', { description: 'Run the tests' })];
const SESSIONS = [{ closing: closing('batch_done', 1), events: EVENTS }, { closing: closing('batch_done', 1), events: EVENTS }, { closing: closing('nothing_left', 0) }];
const jsonLines = (lines) => lines.filter((line) => line.startsWith('{'));

const waitingRun = (options) => runFeed({ sessions: SESSIONS, ids: IDS, options, endWith: true });

const QUIET_EVENTS = ['session', 'cleared', 'session', 'cleared', 'session', 'cleared', 'waiting', 'stopped'];
const SESSION_KEYS = ['event', 'session', 'code', 'closing', 'handedOver', 'cut', 'limitHit', 'minutes'];

test('TC-relay-live-view-03 with --quiet only the JSON event lines are printed, in the known order, and without it they come with the feed around them', async () => {
  run = await waitingRun({ quiet: true });
  const quiet = run.lines;
  await closeHarness(run);
  assert.equal(quiet.every((line) => line.startsWith('{')), true);
  const parsed = quiet.map((line) => JSON.parse(line));
  assert.deepEqual(parsed.map((entry) => entry.event), QUIET_EVENTS);
  assert.deepEqual(Object.keys(parsed[0]), SESSION_KEYS);
  assert.equal(parsed[0].session, 'S1');
  assert.equal(parsed[0].closing.status, 'batch_done');

  run = await waitingRun({});
  assert.deepEqual(jsonLines(run.lines), quiet);
  assert.ok(run.lines.some((line) => line.startsWith('== session 1')));
  assert.ok(run.lines.some((line) => line.includes('Run the tests')));
});

const CHUNKS = [
  '{"type":"system","subtype":"init","session_id":"S1"}\n{"type":"assistant","message":{"content":[{"type":"te',
  'xt","text":"Cut in the middle"}]}}\n',
  '{"type":"result","subtype":"success","is_error":false,"result":"Over.\\n{\\"status\\":\\"nothing_left\\",\\"handedOver\\":0,\\"agentsRunning\\":0}"}',
];

for (const quiet of [true, false]) {
  test(`TC-relay-live-view-04 the saved stream is the raw stdout of claude, byte for byte, ${quiet ? 'with' : 'without'} --quiet`, async () => {
    run = await runFeed({ sessions: [{ chunks: CHUNKS }], ids: IDS, options: { quiet }, endWith: true });
    const saved = readFileSync(join(run.harness.github.commonDir, 'autopilot', 'logs', 'session-S1.jsonl'), 'utf8');
    assert.equal(saved, CHUNKS.join(''));
    assert.equal(run.text.includes('Cut in the middle'), !quiet);
  });
}
