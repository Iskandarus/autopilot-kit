import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { SETTINGS } from '../../../relay/session/run.mjs';
import { closing, relayHarness } from '../support.mjs';
import { MINUTE, closingText, drive, lead, turnEnd, typed } from './fake-window.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const FIRST = 'aaaaaaaa-1111-4111-8111-111111111111';
const SECOND = 'bbbbbbbb-2222-4222-8222-222222222222';
const LEAD_TEXT = 'Working on the batch now.';

let harness;

afterEach(() => harness.service.close());

const planned = (status, handedOver, extra = {}) => ({
  writes: [
    { at: 0, entries: [typed('the prompt'), lead(LEAD_TEXT, 'tool_use')] },
    { at: MINUTE, entries: [lead(closingText(status, handedOver)), turnEnd()] },
  ],
  ...extra,
});

function recordingOut(order) {
  const lines = [];
  const write = (text) => {
    for (const line of text.split('\n').filter(Boolean)) {
      lines.push(line);
      const header = line.match(/^== session (\d+) \| /);
      const footer = line.match(/^== session (\d+) ended /);
      if (header) order.push(`header ${header[1]}`);
      if (footer) order.push(`footer ${footer[1]}`);
    }
  };
  return { lines, out: { isTTY: false, write } };
}

test('TC-relay-remote-control-01 with interactive each session opens one named window with the interactive command and the relay env, and is reported and cleared in order', { timeout: CASE_TIMEOUT_MS }, async () => {
  harness = await relayHarness({
    ids: [FIRST, SECOND],
    windows: [planned('batch_done', 1), planned('stopped', 0, { onOpen: () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }) })],
  });
  const { host, order, root, journal, projects, runs, service } = harness;
  const { lines, out } = recordingOut(order);
  const env = { ...process.env, CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x' };

  const code = await drive(harness.sessionClock, harness.start({ out, env }));

  assert.equal(code, 0);
  assert.deepEqual(host.opened.map((window) => window.title), ['example-project relay 1 start aaaaaaaa', 'example-project relay 2 continue bbbbbbbb']);
  assert.deepEqual(host.opened.map((window) => window.cwd), [root, root]);
  const prompts = ['/autopilot batch=3 start', `/autopilot batch=3 continue from the journal ${journal}`];
  host.opened.forEach((window, index) => {
    assert.equal(window.command, 'claude');
    assert.deepEqual(window.args, ['--remote-control', window.title, '--session-id', [FIRST, SECOND][index], '--permission-mode', 'auto', '--settings', SETTINGS, prompts[index]]);
    assert.equal(window.env.AUTOPILOT_RELAY, String(process.pid));
    assert.equal(window.env.AUTOPILOT_STALL_MINUTES, '30');
    assert.equal(window.env.AUTOPILOT_API_URL, service.url);
    assert.equal('CLAUDECODE' in window.env, false);
    assert.equal('CLAUDE_CODE_SESSION_ID' in window.env, false);
    assert.equal(window.ends, 1);
  });
  for (const number of [1, 2]) assert.ok(order.indexOf(`end ${number}`) < order.indexOf(`footer ${number}`), `window ${number} is ended before its footer`);
  const steps = order.filter((entry) => /^(header|footer|session|report|cleared) /.test(entry));
  assert.deepEqual(steps.slice(0, 6).map((entry) => entry.replace(/^report .*/, 'report')), ['header 1', 'footer 1', `session ${FIRST}`, 'report', `cleared ${FIRST}`, 'header 2']);
  for (const id of [FIRST, SECOND]) {
    assert.deepEqual(readFileSync(join(runs, 'logs', `session-${id}.jsonl`)), readFileSync(join(projects, `${id}.jsonl`)));
  }
  assert.equal(lines.filter((line) => /^== session \d+ \| /.test(line)).length, 2);
  assert.equal(lines.filter((line) => /^== session \d+ ended /.test(line)).length, 2);
  assert.equal(lines.length, 4);
  assert.equal(lines.some((line) => line.includes(LEAD_TEXT) || line.includes('Batch over')), false);
});

test('TC-relay-remote-control-01 without interactive the relay runs claude -p and opens no window', { timeout: CASE_TIMEOUT_MS }, async () => {
  harness = await relayHarness({ sessions: [] });
  harness.plan([{ closing: closing('batch_done', 1), files: { [join(harness.stateDir, 'STOP')]: 'graceful' } }]);
  const { out } = recordingOut([]);

  const code = await harness.start({ out, window: harness.host, sessionClock: harness.sessionClock });

  assert.equal(code, 0);
  assert.equal(harness.calls().length, 1);
  assert.equal(harness.calls()[0].args[0], '-p');
  assert.equal(harness.host.opened.length, 0);
});
