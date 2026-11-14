import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OPUS, SONNET, analyzeSessions, at3, ready, start, taskJournal } from './support.mjs';

const S = 'cccccccc-0000-4000-8000-00000000000c';
const one = (role, id) => ({ id, role, messages: [{ model: SONNET, output: 10 }] });

const RUN = {
  sessions: [{ id: S, lead: [{ model: OPUS, output: 10 }], agents: [one('ops', 'a1'), one('ops', 'a2'), one('flutter', 'a3'), one('fixer', 'a4')] }],
  journal: taskJournal([{ issue: 7501, agents: ['a1', 'a2'] }, { issue: 7502, agents: ['a3'] }, { issue: 7503, agents: ['a4'] }]),
  events: [
    start(S, 0), at3('round', 1, { issue: 7501, kind: 'review' }), at3('round', 2, { issue: 7501, kind: 'qa' }), at3('round', 3, { issue: 7503, kind: 'fixer' }),
    ready(7501, 5), ready(7502, 6), ready(7503, 7),
    at3('triage', 8, { rejected: 2, accepted: 3 }), at3('triage', 9, { accepted: 3 }), at3('triage', 10, { rejected: '4' }),
    at3('review', 11, { findings: 2 }), at3('qa', 12, { bugs: 1 }), at3('qa', 13, { passed: true }), at3('qa', 14, { bugs: 2 }),
    at3('sent_back', 15, { issue: 7502 }), at3('round', 16, { issue: 7502, kind: 'owner' }),
  ],
};

test('TC-relay-lead-model-05 the task rounds are the round events of each task, whatever its agents', () => {
  const { metrics } = analyzeSessions(RUN);

  assert.deepEqual([7501, 7502, 7503].map((issue) => metrics.tasks[issue].rounds), [2, 1, 1]);
});

test('TC-relay-lead-model-05 the session holds its rounds per task, the numeric rejected of its triage events and the bugs plus the sent back as came back', () => {
  const [row] = analyzeSessions(RUN).metrics.sessions;

  assert.equal(row.handed, 3);
  assert.equal(row.rounds, 1.33);
  assert.equal(row.rejected, 2);
  assert.equal(row.cameBack, 4);
});

test('TC-relay-lead-model-05 events without the numeric field count 0', () => {
  const events = [start(S, 0), at3('triage', 1, { accepted: 3 }), at3('review', 2, { findings: 2 }), at3('qa', 3, { passed: true }), at3('qa', 4, { bugs: null }), at3('triage', 5, { rejected: Number.NaN })];

  const [row] = analyzeSessions({ sessions: [{ id: S, lead: [{ model: OPUS }] }], events }).metrics.sessions;

  assert.deepEqual([row.rejected, row.cameBack], [0, 0]);
});

test('the testers count one came back per issue and head that failed, beside the bugs of a qa event without a group', () => {
  const failed = (minute, group, head) => at3('qa', minute, { issue: 7501, group, result: 'fail', head });
  const events = [start(S, 0), failed(1, 'desktop', 'h1'), failed(2, 'mobile', 'h1'), at3('qa', 3, { issue: 7501, group: 'desktop', result: 'pass', head: 'h2' }), failed(4, 'mobile', 'h3'), at3('qa', 5, { bugs: 2 })];

  const [row] = analyzeSessions({ sessions: [{ id: S, lead: [{ model: OPUS }] }], events }).metrics.sessions;

  assert.equal(row.cameBack, 4);
});
