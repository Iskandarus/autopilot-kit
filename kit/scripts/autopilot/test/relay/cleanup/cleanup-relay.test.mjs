import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { closing, relayHarness, sessionLayout, snapshot, until, write } from '../support.mjs';

let harness;
let s1;
let marker;

const ANALYZER_LOG = (file) => [process.execPath, '-e', `require('node:fs').appendFileSync(${JSON.stringify(file)}, 'ran')`];

beforeEach(async () => {
  harness = await relayHarness({ ids: ['S1', 'S2'], sessions: [] });
  s1 = sessionLayout(harness, 'S1');
  harness.plan([{ closing: closing('nothing_left', 0), files: s1 }]);
  write(s1);
  marker = join(harness.stateDir, 'analyzer-ran.txt');
});

afterEach(() => harness.service.close());

const context = (extra = {}) => ({ root: harness.root, stateDir: harness.stateDir, service: connect({ url: harness.service.url, token: harness.service.token }), ...extra });
const everything = () => snapshot(harness.projects, harness.temp, harness.runs);
const clearable = () => Object.keys(snapshot(harness.projects, harness.temp)).filter((path) => /subagents|tool-results|tasks/.test(path.replace(harness.projects, '').replace(harness.temp, '')));

test('TC-report-once-01 cleanup S1 under the relay refuses, starts no analyzer, sends nothing and deletes nothing', async () => {
  const before = everything();

  const result = await steps.cleanup(context({ relay: 'R1', analyzer: ANALYZER_LOG(marker) }), ['S1']);

  assert.equal(result.ok, false);
  assert.equal(result.cleared, false);
  assert.match(result.reason, /relay reports and clears this session after it ends/);
  assert.equal(existsSync(marker), false);
  assert.deepEqual(harness.service.state.sessions, []);
  assert.deepEqual(harness.service.state.notices, []);
  assert.deepEqual(everything(), before);
});

test('TC-report-once-02 under the relay the argument checks answer first and only a plain session id gets the relay refusal', async () => {
  const relay = context({ relay: 'R1', analyzer: ANALYZER_LOG(marker) });

  const none = await steps.cleanup(relay, []);
  const bad = await steps.cleanup(relay, ['../x']);
  const plain = await steps.cleanup(relay, ['S1']);

  assert.equal(none.reason, 'Name the session: cleanup <session id>.');
  assert.match(bad.reason, /not a plain session id/);
  assert.match(plain.reason, /relay reports and clears this session after it ends/);
  assert.equal(existsSync(marker), false);
});

test('TC-report-once-03 cleanup S1 in the editor chat sends one report and clears the session', async () => {
  const result = await steps.cleanup(context(), ['S1']);

  assert.equal(result.ok, true);
  assert.equal(result.cleared, true);
  assert.equal(harness.service.state.sessions.length, 1);
  const left = clearable();
  assert.deepEqual(left, []);
});

test('TC-report-once-04 the relay sends one report after the session, before it clears S1', async () => {
  const finished = harness.start();
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);

  assert.equal(harness.service.state.sessions.length, 1);
  const reported = harness.order.findIndex((entry) => /^report /.test(entry));
  assert.ok(reported >= 0 && reported < harness.order.indexOf('cleared S1'));
  const left = clearable();
  assert.deepEqual(left, []);
});
