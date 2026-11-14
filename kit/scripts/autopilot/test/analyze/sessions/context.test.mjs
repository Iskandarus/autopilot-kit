import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { caption } from '../../../analyze/report.mjs';
import { text as ru } from '../../../service/texts.mjs';
import { OPUS, SONNET, analyzeSessions, start, taskJournal } from './support.mjs';

const A = 'aaaaaaaa-0000-4000-8000-0000000000c1';
const B = 'bbbbbbbb-0000-4000-8000-0000000000c2';
const SYNTHETIC = '<synthetic>';

const request = (context, extra = {}) => ({ model: SONNET, input: 100, cacheWrite: 900, cacheRead: context - 1000, output: 10, ...extra });
const htmlCells = (values) => values.map((value) => `<td>${value}</td>`).join('');

const AGENTS_RUN = {
  sessions: [
    { id: A, lead: [request(10000, { model: OPUS })], agents: [{ id: 'g1', role: 'ops', messages: [request(10000), request(30000)] }, { id: 'g3', role: 'docs', messages: [request(50000), request(40000)] }] },
    { id: B, lead: [request(20000, { model: OPUS })], agents: [{ id: 'g2', role: 'flutter', messages: [request(20000), request(80000), request(60000)] }] },
  ],
  journal: taskJournal([{ issue: 7601, agents: ['g1'] }, { issue: 7602, agents: ['g2'] }]),
  events: [start(A, 0), start(B, 60)],
};

const contextsOf = ({ agentContexts }) => agentContexts.map(({ model, tokens, cost, runShare, ...kept }) => kept);

test('TC-context-in-report-01 the Lead context of a session is its first, peak, last and average request, shown in thousands in both reports', () => {
  const { metrics, md, html } = analyzeSessions({ sessions: [{ id: A, lead: [request(10000, { model: OPUS }), request(40000, { model: OPUS }), request(25000, { model: OPUS })] }], events: [start(A, 0)] });

  assert.deepEqual(metrics.sessions[0].leadContext, { start: 10000, peak: 40000, end: 25000, average: 25000 });
  assert.match(md, /\| Came back \| Lead context at start, k tokens \| Lead context peak, k tokens \| Lead context at end, k tokens \| Lead context average, k tokens \|/);
  assert.match(md, new RegExp(`\\| ${A} \\| ${OPUS} \\|.*\\| 10\\.0 \\| 40\\.0 \\| 25\\.0 \\| 25\\.0 \\|`));
  assert.ok(html.includes(`<td>${A}</td><td>${OPUS}</td>`));
  assert.ok(html.includes(`${htmlCells(['10.0', '40.0', '25.0', '25.0'])}</tr>`));
});

test('TC-context-in-report-02 a session with no Lead transcript shows n/a for the Lead context and keeps its other figures', () => {
  const { metrics, md, html } = analyzeSessions({ sessions: [{ id: A, lead: [request(10000, { model: OPUS })] }, { id: B }], events: [start(A, 0), start(B, 60), { ts: '2026-10-20T10:05:01.000Z', event: 'ready', issue: 7603 }] });

  assert.equal(metrics.sessions[1].leadContext, null);
  assert.equal(metrics.sessions[1].handed, 1);
  assert.match(md, new RegExp(`\\| ${B} \\| n/a \\| 1 \\|.*\\| n/a \\| n/a \\| n/a \\| n/a \\|`));
  assert.ok(html.includes(`<td>${B}</td><td>n/a</td><td>1</td>`));
  assert.ok(html.includes(`${htmlCells(['n/a', 'n/a', 'n/a', 'n/a'])}</tr>`));
});

test('TC-context-in-report-02 an agent kept from a report before contexts were kept shows n/a for its context and keeps its requests', () => {
  const old = { id: 'k1', role: 'ops', description: '', firstPrompt: 'Work.', folders: {}, interruptions: 0, skippedLines: 0, bookkeeping: 0, wakers: [], messages: [{ model: SONNET, input: 100, output: 10, cacheWrite5m: 900, cacheWrite1h: 0, cacheRead: 9000 }] };

  const { metrics, md, html } = analyzeSessions({ sessions: [{ id: A, lead: [request(10000, { model: OPUS })] }], events: [start(A, 0)], kept: { [A]: [old] } });

  assert.deepEqual(contextsOf(metrics), [{ id: 'k1', session: A, task: 'unassigned', role: 'ops', requests: 1, peak: null, last: null }]);
  assert.ok(md.includes(`| k1 | ${A} | unassigned | ops | 1 | n/a | n/a |`));
  assert.ok(html.includes(`<tr>${htmlCells(['k1', A, 'unassigned', 'ops', 1, 'n/a', 'n/a'])}</tr>`));
});

test('TC-context-in-report-03 the Per agent table lists every subagent with its session, task, role, requests, peak and last context, largest peak first', () => {
  const { metrics, md, html } = analyzeSessions(AGENTS_RUN);

  assert.deepEqual(contextsOf(metrics), [
    { id: 'g2', session: B, task: '7602', role: 'flutter', requests: 3, peak: 80000, last: 60000 },
    { id: 'g3', session: A, task: 'unassigned', role: 'docs', requests: 2, peak: 50000, last: 40000 },
    { id: 'g1', session: A, task: '7601', role: 'ops', requests: 2, peak: 30000, last: 30000 },
  ]);
  assert.match(md, /## Per agent\n\n\| Agent \| Session \| Task \| Role \| Requests \| Peak context, k tokens \| Context at last request, k tokens \|\n[|\- ]+\n/);
  const rows = [['g2', B, '7602', 'flutter', 3, '80.0', '60.0'], ['g3', A, 'unassigned', 'docs', 2, '50.0', '40.0'], ['g1', A, '7601', 'ops', 2, '30.0', '30.0']];
  assert.ok(md.includes(rows.map((cells) => `| ${cells.join(' | ')} |`).join('\n')));
  assert.ok(html.includes(`<summary>${ru('reportTablePerAgent')}</summary>`));
  assert.ok(html.includes(rows.map((cells) => `<tr>${htmlCells(cells)}</tr>`).join('')));
});

test('TC-context-in-report-04 requests count once per message id, a synthetic entry is no request and a sidechain entry is not the Lead context', () => {
  const lead = [
    request(20000, { model: OPUS, id: 'same' }),
    request(20000, { model: OPUS, id: 'same' }),
    request(500000, { model: OPUS, sidechain: true }),
    { model: SYNTHETIC, output: 0 },
    request(30000, { model: OPUS }),
  ];
  const agents = [{ id: 'r1', messages: [request(1000, { id: 'twice' }), request(1000, { id: 'twice' }), request(2000)] }];

  const { metrics } = analyzeSessions({ sessions: [{ id: A, lead, agents }], events: [start(A, 0)] });

  assert.deepEqual(metrics.sessions[0].leadContext, { start: 20000, peak: 30000, end: 30000, average: 25000 });
  assert.equal(metrics.agentContexts[0].requests, 2);
});

test('TC-context-in-report-05 the caption is the same text with and without the context figures', () => {
  const { metrics, caption: sent } = analyzeSessions(AGENTS_RUN);
  const without = { ...metrics, sessions: metrics.sessions.map(({ leadContext, ...row }) => row), agentContexts: [] };

  assert.equal(sent, caption(without));
  assert.ok(metrics.agentContexts.length > 0 && metrics.sessions.every((row) => row.leadContext !== null));
});
