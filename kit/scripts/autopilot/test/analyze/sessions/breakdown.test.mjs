import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { text as ru } from '../../../service/texts.mjs';
import { OPUS, SONNET, analyzeSessions, limits, ready, start } from './support.mjs';

const A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const B = 'bbbbbbbb-0000-4000-8000-00000000000b';

const TWO_SESSIONS = {
  sessions: [
    { id: A, lead: [...Array(3).fill({ model: OPUS, output: 1000 }), { model: SONNET, output: 0 }], agents: [{ id: 'a1', messages: [{ model: SONNET, output: 10000 }] }] },
    { id: B, lead: [{ model: SONNET, output: 100 }, { model: SONNET, output: 100 }, { model: OPUS, output: 100 }] },
  ],
  events: [start(A, 0), ready(7401, 10), ready(7402, 20), limits(1, 20, 50), limits(30, 38, 53), start(B, 60), ready(7403, 70)],
};

test('TC-relay-lead-model-04 the metrics hold one row per session in start order with the Lead model, the handed count and the Lead share per task handed', () => {
  const { metrics } = analyzeSessions(TWO_SESSIONS);

  assert.deepEqual(metrics.sessions.map((row) => [row.id, row.leadModel, row.handed]), [[A, OPUS, 2], [B, SONNET, 1]]);
  assert.equal(metrics.sessions[0].leadShare5h, 4.5);
  assert.equal(metrics.sessions[0].leadShare7d, 0.8);
  assert.equal(metrics.sessions[1].leadShare5h, null);
  assert.equal(metrics.sessions[1].leadShare7d, null);
});

test('TC-relay-lead-model-04 the Markdown and the HTML report have a Per session table with both rows and a note that the shares are estimates', () => {
  const { md, html, metrics } = analyzeSessions(TWO_SESSIONS);

  assert.match(md, /## Per session\n\n\| Session \| Lead model \| Handed \| Lead share of 5h limit per task handed \| Lead share of week limit per task handed \| Lead requests spent only on the journal \| Rounds per task \| Rejected by the Lead \| Came back \|/);
  assert.match(md, new RegExp(`\| ${A} \| ${OPUS} \| 2 \| 4\.5% \| 0\.8% \| `));
  assert.match(md, new RegExp(`\| ${B} \| ${SONNET} \| 1 \| n/a \| n/a \| `));
  assert.ok(html.includes(`<summary>${ru('reportTablePerSession')}</summary>`));
  assert.ok(html.includes(`<td>${A}</td><td>${OPUS}</td><td>2</td><td>4.5%</td><td>0.8%</td>`));
  assert.ok(html.includes(`<td>${B}</td><td>${SONNET}</td><td>1</td><td>n/a</td>`));
  assert.match(md, /per-session shares are estimates/);
  assert.ok(html.includes(ru('reportNoteEstimate')));
  assert.match(md, /## Per task/);
  assert.equal(metrics.handed, 3);
  assert.equal(metrics.limit5h, 18);
});

test('TC-relay-lead-model-04 an event belongs to the session with the latest start at or before it, and a ready with a session field to that session', () => {
  const events = [start(A, 0), ready(7401, 10), start(B, 30), ready(7402, 40), ready(7403, 45, { session: A }), ready(7404, 50, { session: 'unknown' })];
  const { metrics } = analyzeSessions({ sessions: [{ id: A, lead: [{ model: OPUS }] }, { id: B, lead: [{ model: OPUS }] }], events });

  assert.deepEqual(metrics.sessions.map((row) => row.handed), [2, 2]);
});

test('TC-relay-lead-model-04 rounds the per-task share as the run shares', () => {
  const spec = {
    sessions: [{ id: A, lead: [{ model: SONNET, output: 100 }], agents: [{ id: 'a1', messages: [{ model: SONNET, output: 200 }] }] }],
    events: [start(A, 0), ready(7401, 10), limits(1, 20, 50), limits(30, 30, 53)],
  };
  const { metrics } = analyzeSessions(spec);

  assert.equal(metrics.sessions[0].leadShare5h, 3.3);
});
