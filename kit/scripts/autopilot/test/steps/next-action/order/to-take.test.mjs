import { at, inProgress, plantQuestion, runNext, task } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const X = ['app/lib/x.dart'];
const OPEN = { blockers: { 8001: [[8199, 'open']] } };
const REFUSED = { failing: ['gh api repos/{owner}/{repo}/issues/8001/dependencies'] };
const ASKED = { prepare: ({ context }) => plantQuestion(context, 8001) };
const round = (minute, kind) => at(minute, 'round', { issue: 8001, kind });
const SPENT = [round(1, 'review'), round(2, 'review'), round(3, 'fixer')];
const TORN = '{"ts":"2026-12-01T09:04:00.000Z","event":"rou';
const AGENT = ['### 8001', '- agent: a1 | core | sonnet'];
const NO_PLACE = { atOnce: 1, flight: { 8010: inProgress(8010) } };

const WAIT_OWNER = ['wait', 'owner'];
const NOBODY = ['wait', null];
const LEAD = ['lead', 'lead'];

const PAIRS = [
  ['the label on-hold and unreadable blockers', { labels: ['on-hold'], ...REFUSED }, WAIT_OWNER, /label on-hold/],
  ['the label on-hold and an open blocker', { labels: ['on-hold'], ...OPEN }, WAIT_OWNER, /label on-hold/],
  ['a blocker that cannot be told open and an open one', { blockers: { 8001: [[8198, 'unknown'], [8199, 'open']] } }, LEAD, /8198/],
  ['an open blocker and an open question', { ...OPEN, ...ASKED }, ['block', 'lead'], /8199/],
  ['an open question and an agent not ended', { ...ASKED, state: AGENT }, WAIT_OWNER, /question/],
  ['an agent not ended and an indented agent line', { state: [...AGENT, '  - agent: a2 | docs'] }, ['wait', 'core'], /a1/],
  ['an indented agent line and no Files / modules', { state: ['### 8001', '  - agent: a2 | docs'], parts: { files: null } }, LEAD, /a2/],
  ['an agent not ended and no Files / modules', { state: AGENT, parts: { files: null } }, ['wait', 'core'], /a1/],
  ['no Files / modules and only its sub-issues', { parts: { files: null, doneWhen: '- Every sub-issue is closed.' } }, LEAD, /no Files \/ modules/],
  ['an overlap in flight and one with a row that begins', { first: { files: X }, parts: { files: ['app/lib/x.dart', 'app/lib/y.dart'] }, flight: { 8010: inProgress(8010, { files: ['app/lib/y.dart'] }) } }, NOBODY, /app\/lib\/y\.dart with 8010, in flight$/],
  ['an overlap with a row that begins and only its sub-issues', { first: { files: X }, parts: { files: X, doneWhen: '- Every sub-issue is closed.' } }, NOBODY, /with 8000/],
  ['an overlap and 3 used rounds', { parts: { files: X }, flight: { 8010: inProgress(8010, { files: X }) }, events: SPENT }, NOBODY, /with 8010/],
  ['an overlap with a row that begins and no free place', { atOnce: 1, first: { files: X }, parts: { files: X } }, NOBODY, /with 8000/],
  ['only its sub-issues and a torn line of the event log', { parts: { doneWhen: '- Every sub-issue is closed.' }, events: [round(1, 'review'), TORN] }, LEAD, /sub-issues/],
  ['only its sub-issues and 3 used rounds', { parts: { doneWhen: '- Every sub-issue is closed.' }, events: SPENT }, LEAD, /sub-issues/],
  ['a torn line of the event log and 3 used rounds', { events: [...SPENT, TORN] }, LEAD, /cannot be read/],
  ['3 used rounds and no free place', { events: SPENT, ...NO_PLACE }, ['ask', 'lead'], /3 rounds/],
  ['no free place and a task in flight with no readable files', { atOnce: 1, flight: { 8010: inProgress(8010, { files: null }) } }, NOBODY, /no free place/],
  ['no free place and no cases', { ...NO_PLACE, parts: { cases: null, files: ['app/x/'] } }, NOBODY, /no free place/],
  ['a task in flight with no readable files and a Slug line in another form', { flight: { 8010: inProgress(8010, { files: null }) }, parts: { slug: 'Pause It' } }, LEAD, /8010/],
  ['a task in flight with no readable files and no cases', { flight: { 8010: inProgress(8010, { files: null }) }, parts: { cases: null, files: ['app/x/'] } }, LEAD, /8010/],
  ['a Slug line in another form and no cases', { parts: { slug: 'Pause It', cases: null, files: ['app/x/'] } }, LEAD, /Pause It/],
  ['no cases and no role that fits', { parts: { role: null, cases: null, files: ['tools/x/'] } }, ['design', 'test-designer'], /no test cases/],
];

for (const [name, { labels = [], parts, first, flight = {}, state, events, ...rest }, [action, by], reason] of PAIRS) {
  test(`TC-next-action-06 of ${name} the first line wins: ${action}, ${by}`, async () => {
    const issues = { ...(first ? { 8000: task(8000, first) } : {}), 8001: task(8001, parts, labels), ...flight };
    const { actions } = await runNext({ issues, run: { state, events }, ...rest });
    if (first) assert.equal(actions[8000].name, 'begin');
    assert.deepEqual([actions[8001].name, actions[8001].by], [action, by]);
    assert.match(actions[8001].reason, reason);
  });
}
