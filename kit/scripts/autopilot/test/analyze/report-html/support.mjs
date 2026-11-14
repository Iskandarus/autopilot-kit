// The fixture run of the HTML report tests: plain metrics of run 2026-10-18-1753 with three sessions, no disk and no clock.

import { htmlReport } from '../../../analyze/report.mjs';

export const A = 'aaaaaaaa-0000-4000-8000-00000000000a';
export const B = 'bbbbbbbb-0000-4000-8000-00000000000b';
export const C = 'cccccccc-0000-4000-8000-00000000000c';
export const TITLES = { 7401: 'Add rename', 7402: 'Fix lock' };

const tokens = (input, output, cacheWrite, cacheRead) => ({ input, output, cacheWrite, cacheRead, total: input + output + cacheWrite + cacheRead });
const ZERO = tokens(0, 0, 0, 0);

const group = (extra) => ({ tokens: ZERO, cost: 0, share5h: 0, share7d: 0, runShare: 0, ...extra });
const task = (extra) => ({ ...group({}), rounds: 0, questions: 0, agents: 0, wakeUps: 0, pr: null, outcome: null, sentBack: 0, ...extra });

const session = (extra) => ({
  leadModel: 'claude-opus-5-5',
  leadShare5h: 2,
  leadShare7d: 1,
  journalRequests: { only: 3, of: 30 },
  rounds: 1,
  rejected: 0,
  cameBack: 0,
  leadContext: { start: 10000, peak: 40000, end: 30000, average: 25000 },
  ...extra,
});

const SESSIONS = [
  session({ id: A, startedAt: '2026-10-18T17:53:00.000Z', durationMin: 150, endReason: 'batch', used5h: 31, used7d: 30, runShare: 0.6, handed: 1, handedTasks: ['7402'] }),
  session({ id: B, startedAt: '2026-10-19T08:00:00.000Z', durationMin: 45, endReason: 'nothing_left', used5h: 4, used7d: 12, runShare: 0.1, handed: 0, handedTasks: [] }),
  session({ id: C, startedAt: '2026-10-31T09:10:00.000Z', durationMin: 50, endReason: 'stopped', used5h: 9, used7d: 40, runShare: 0.3, handed: 1, handedTasks: ['7401'] }),
];

const sample = (at, used7d, used5h) => ({ at, used7d, used5h });
export const SAMPLES = [
  sample('2026-10-18T18:00:00.000Z', 10, 20),
  sample('2026-10-18T20:00:00.000Z', 25, 60),
  sample('2026-10-19T08:30:00.000Z', 30, 15),
  sample('2026-10-31T09:30:00.000Z', 5, 10),
];

export function fixture(extra = {}) {
  return {
    run: '2026-10-18',
    handed: 2,
    merged: 1,
    limit5h: 44,
    limit7d: 82,
    limitSamples: SAMPLES,
    tokens: tokens(2542001654, 1500, 999, 64600000),
    totalCost: 123.456,
    leadCost: 38.27,
    leadShare: 0.31,
    journalRequests: { only: 33, of: 277 },
    tasks: {
      7401: task({ tokens: tokens(1000000, 500, 12, 64600000), cost: 61.7, share5h: 20, share7d: 40, runShare: 0.5, rounds: 2, questions: 2, agents: 3, wakeUps: 2, pr: 811, outcome: 'merged' }),
      7402: task({ tokens: tokens(500000, 300, 7, 100), cost: 37, share5h: 12, share7d: 22, runShare: 0.3, rounds: 1, questions: 1, agents: 2, wakeUps: 2, pr: 812, outcome: 'waiting', sentBack: 1 }),
      7403: task({}),
      7404: task({ questions: 1 }),
      unassigned: task({ tokens: tokens(10, 1, 0, 0), cost: null, share5h: null, share7d: null, runShare: 0.2, agents: 1 }),
    },
    questions: 5,
    repeatedQuestions: [],
    wakeUps: { agents: 4, other: 1 },
    attribution: { worktree: 1, journal: 2, prompt: 3, unassigned: 4 },
    unassignedAgents: [{ id: 'u1', role: 'docs', description: 'Tidy the docs' }],
    generalAgents: [],
    sessions: SESSIONS,
    agentContexts: [
      { id: 'k1', session: A, task: '7401', role: 'ops', model: 'claude-sonnet-5-5', tokens: 50000, cost: 4.2, runShare: 0.3, requests: 5, peak: 50000, last: 40000 },
      { id: 'k2', session: C, task: '7402', role: 'qa', model: 'claude-haiku-5', tokens: 9000, cost: 0.4, runShare: 0.1, requests: 3, peak: 20000, last: 15000 },
      { id: 'z0', session: B, task: '7403', role: 'ops', model: null, tokens: 0, cost: 0, runShare: 0, requests: 0, peak: null, last: null },
      { id: 'n1', session: null, task: 'unassigned', role: 'docs', model: 'claude-sonnet-5-5', tokens: 100, cost: null, runShare: null, requests: 1, peak: 1000, last: 1000 },
    ],
    roles: {
      lead: group({ tokens: tokens(1000, 100, 10, 50000), cost: 38.27, share5h: 14, share7d: 25, runShare: 0.31 }),
      ops: group({ tokens: tokens(5000, 400, 50, 60000), cost: 85.19, share5h: 30, share7d: 57, runShare: 0.69 }),
    },
    models: {
      'claude-opus-5-5': group({ tokens: tokens(2542001654, 1500, 999, 64600000), cost: 120, share5h: 40, share7d: 80, runShare: 0.97 }),
      'x-model': group({ tokens: tokens(100, 10, 0, 0), cost: null, share5h: 4, share7d: 2, runShare: 0.03 }),
    },
    interruptions: 2,
    cacheHits: { lead: 0.9, all: 0.95 },
    unpriced: ['x-model'],
    skippedLines: 4,
    ...extra,
  };
}

export const withoutLimits = () => fixture({
  limit5h: null,
  limit7d: null,
  limitSamples: [],
  sessions: SESSIONS.map((row) => ({ ...row, used5h: null, used7d: null })),
});

export const build = (metrics = fixture(), titles = TITLES) => htmlReport(metrics, { titles });
export const beforeDetails = (html) => html.slice(0, html.indexOf('<details>'));
export const afterDetails = (html) => html.slice(html.indexOf('<details>'));
export const between = (html, open, close) => html.slice(html.indexOf(open), html.indexOf(close, html.indexOf(open)));
