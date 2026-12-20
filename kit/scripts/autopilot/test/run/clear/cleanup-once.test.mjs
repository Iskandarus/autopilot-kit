import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { sessionLayout, sessionWorld, snapshot, write } from '../../support/session/world.mjs';

let harness;
let s1;
let marker;

const ANALYZER_LOG = (file) => [process.execPath, '-e', `require('node:fs').appendFileSync(${JSON.stringify(file)}, 'ran')`];

beforeEach(async () => {
  harness = await sessionWorld();
  s1 = sessionLayout(harness, 'S1');
  write(s1);
  marker = join(harness.stateDir, 'analyzer-ran.txt');
});

afterEach(() => harness.service.close());

const context = (extra = {}) => ({ root: harness.root, stateDir: harness.stateDir, service: harness.service.client(), ...extra });
const everything = () => snapshot(harness.projects, harness.temp, harness.runs);
const clearable = () => Object.keys(snapshot(harness.projects, harness.temp)).filter((path) => /subagents|tool-results|tasks/.test(path.replace(harness.projects, '').replace(harness.temp, '')));

test('TC-report-once-01 cleanup S1 under a host refuses, starts no analyzer, sends nothing and deletes nothing', async () => {
  const before = everything();

  const result = await steps.cleanup(context({ host: '4242', analyzer: ANALYZER_LOG(marker) }), ['S1']);

  assert.equal(result.ok, false);
  assert.equal(result.cleared, false);
  assert.match(result.reason, /host reports and clears this session after it ends/);
  assert.equal(existsSync(marker), false);
  assert.deepEqual(harness.service.state.sessions, []);
  assert.deepEqual(harness.service.state.notices, []);
  assert.deepEqual(everything(), before);
});

test('TC-report-once-02 under a host the argument checks answer first and only a plain session id gets the refusal of a hosted session', async () => {
  const hosted = context({ host: '4242', analyzer: ANALYZER_LOG(marker) });

  const none = await steps.cleanup(hosted, []);
  const bad = await steps.cleanup(hosted, ['../x']);
  const plain = await steps.cleanup(hosted, ['S1']);

  assert.equal(none.reason, 'Name the session: cleanup <session id>.');
  assert.match(bad.reason, /not a plain session id/);
  assert.match(plain.reason, /host reports and clears this session after it ends/);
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
