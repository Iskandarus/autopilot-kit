import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { relayHarness, sessionLayout, write } from '../support.mjs';

let harness;

const event = (clock, name, data = {}) => `${JSON.stringify({ ts: `2026-10-18T${clock}.000Z`, event: name, ...data })}\n`;
const EVENTS = [
  event('11:00:00', 'session_start', { session: 'S1' }),
  event('11:30:00', 'handoff', { reason: 'nothing_left', handedOver: 0 }),
  event('12:00:00', 'session_start', { session: 'S2' }),
  event('12:10:00', 'merged', { issue: 7001, pr: 1 }),
  event('12:20:00', 'handoff', { reason: 'batch', handedOver: 4 }),
].join('');

beforeEach(async () => {
  harness = await relayHarness({ ids: [], sessions: [] });
  write(sessionLayout(harness, 'S1'));
  writeFileSync(join(harness.runs, 'run-2026-10-18-1100.events.jsonl'), EVENTS);
});

afterEach(() => harness.service.close());

const context = (analyzer) => ({ root: harness.root, stateDir: harness.stateDir, service: connect({ url: harness.service.url, token: harness.service.token }), ...(analyzer ? { analyzer } : {}) });

test('TC-session-report-caption-04 cleanup S1 hands the analyzer --session S1 although the newest events are S2s', async () => {
  const seen = join(harness.runs, 'analyzer-arguments.json');
  const script = `require('node:fs').writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.argv.slice(1))); console.log(JSON.stringify({ ok: true, sent: true }));`;

  const result = await steps.cleanup(context([process.execPath, '-e', script]), ['S1']);

  assert.equal(result.ok, true);
  const argv = JSON.parse(readFileSync(seen, 'utf8'));
  assert.deepEqual(argv, [harness.journal, '--send', '--session', 'S1']);
});

test('TC-session-report-caption-04 the session data sent by cleanup S1 describes S1, not S2', async () => {
  const result = await steps.cleanup(context(), ['S1']);

  assert.equal(result.ok, true);
  const [{ body }] = harness.service.state.sessions;
  assert.equal(body.session_id, 'S1');
  assert.equal(body.started_at, '2026-10-18T11:00:00.000Z');
  assert.deepEqual([body.handed, body.merged, body.begun], [0, 0, 0]);
});
