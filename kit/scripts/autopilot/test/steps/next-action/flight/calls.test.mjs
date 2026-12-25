import { FLOW, ISSUE, LEAD, PR, begun, branchOf, historyOf, runFlight, task, verdict, worked } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const SECOND = 7302;
const SECOND_PR = 7206;
const WORKING = 7303;
const TO_TAKE = 7304;
const TWO_PULLS = { [PR]: {}, [SECOND_PR]: { branch: branchOf(SECOND) } };
const PASS = verdict('pass');
const SECOND_PASS = verdict('pass', { pr: SECOND_PR });
const COMMENTS = (pr) => `gh api --method GET repos/{owner}/{repo}/issues/${pr}/comments`;

const others = () => ({ [SECOND]: { ...task(SECOND), status: 'In review' }, [WORKING]: { ...task(WORKING), status: 'In progress' }, [TO_TAKE]: task(TO_TAKE) });
const history = (first) => [...first, ...historyOf(SECOND, SECOND_PR), ...[begun(6, WORKING), ...worked(7, 'a3')].map((one) => ({ ...one, issue: WORKING }))];
const team = (options = {}) => runFlight({ status: 'In review', events: history(historyOf(ISSUE, PR)), others: others(), atOnce: 9, pulls: TWO_PULLS, comments: [PASS, SECOND_PASS], ...options });
const namesOf = ({ actions }) => Object.fromEntries(Object.entries(actions).map(([issue, { name, by }]) => [issue, `${name}, ${by}`]));
const REST = { [SECOND]: 'ready, lead', [WORKING]: 'push, lead', [TO_TAKE]: 'begin, core' };

const UNREAD = [
  ['flow.review off and no verdict', { flow: { ...FLOW, review: false }, comments: [SECOND_PASS] }, /^flow\.review is off, so its review is not recorded: no review verdict on the pull request: review it$/, REST],
  ['its comments refused', { failing: [COMMENTS(PR)] }, /^its state could not be read: .*refused by the test/, REST],
  ['no open pull request', { events: history([begun(), ...worked(2)]), pulls: { [SECOND_PR]: TWO_PULLS[SECOND_PR] } }, /^core\/t7301 has no open pull request$/, REST],
  ['its pull request refused', { failing: [`gh api repos/{owner}/{repo}/pulls/${PR}`] }, /^its state could not be read/, REST],
  ['no begin event', { events: history([]) }, /has no begin event in the run journals/, REST],
];

for (const [name, options, reason, rest] of UNREAD) {
  test(`TC-next-action-flight-04 a row in In review with ${name} goes to the Lead and every other row keeps its action`, async () => {
    const run = await team(options);
    assert.deepEqual(namesOf(run), { [ISSUE]: 'lead, lead', ...rest });
    assert.match(run.reason, reason);
  });
}

test('TC-next-action-flight-04 with flow.launch off a row in In progress goes to the Lead and every other row keeps its action', async () => {
  const run = await runFlight({ events: [begun(), ...historyOf(SECOND, SECOND_PR)], others: { [SECOND]: others()[SECOND], [TO_TAKE]: task(TO_TAKE) }, pulls: TWO_PULLS, comments: [SECOND_PASS], flow: { next: true, review: true, launch: false } });
  assert.deepEqual(run.named, LEAD);
  assert.equal(run.reason, 'flow.launch is off, so whether an agent worked on it is not recorded');
  assert.deepEqual(namesOf(run), { [ISSUE]: 'lead, lead', [SECOND]: REST[SECOND], [TO_TAKE]: REST[TO_TAKE] });
});

test('next fetches origin and reads the signed-in account once, and each row in In review its pull request and its comments', async () => {
  const run = await team();
  assert.deepEqual(namesOf(run), { [ISSUE]: 'ready, lead', ...REST });
  const { commands } = run.model;
  assert.deepEqual(commands.filter((line) => line.startsWith('git fetch')), ['git fetch origin']);
  const own = commands.filter((line) => line.startsWith('gh api') && !line.includes('graphql') && !line.includes('milestones') && !line.includes('dependencies'));
  assert.deepEqual(own, [
    `gh api repos/{owner}/{repo}/pulls/${PR}`, 'gh api user', `${COMMENTS(PR)} -F per_page=100 -F page=1`,
    `gh api repos/{owner}/{repo}/pulls/${SECOND_PR}`, `${COMMENTS(SECOND_PR)} -F per_page=100 -F page=1`,
  ]);
});

test('rows in In progress and in the test columns ask GitHub and origin nothing', async () => {
  const columns = [['In progress', {}], ['Ready for test', { testOn: { [ISSUE]: 'Desktop' } }], ['In test', { agents: { [ISSUE]: 'qa-desktop' }, agentOptions: ['core', 'qa-desktop'] }]];
  for (const [status, options] of columns) {
    const setUp = { status, events: historyOf(ISSUE, PR), testers: { desktop: { agent: 'qa-desktop', description: 'Tests on Windows' } }, ...options };
    const [on, off] = [await runFlight(setUp), await runFlight({ ...setUp, flow: { ...FLOW, next: false } })];
    const calls = ({ model }) => model.commands.filter((line) => line.startsWith('gh ') || line.startsWith('git fetch'));
    assert.deepEqual(calls(on), calls(off), status);
    assert.notEqual(on.named[0], undefined);
  }
});

test('TC-next-action-flight-05 with flow.next off the answer holds no action and next reads neither a pull request nor origin', async () => {
  const off = await team({ flow: { next: false, review: true, launch: true } });
  assert.deepEqual(off.result, {
    reopened: [],
    todo: [{ issue: TO_TAKE, title: `Task ${TO_TAKE}`, status: 'Todo', overlaps: [], blockedBy: [] }],
    backlog: [],
    blocked: [],
    noCard: [],
    inFlight: [{ issue: ISSUE, title: `Task ${ISSUE}`, status: 'In review' }, { issue: SECOND, title: `Task ${SECOND}`, status: 'In review' }, { issue: WORKING, title: `Task ${WORKING}`, status: 'In progress' }],
    waiting: [],
    removed: [],
    warning: null,
    places: { atOnce: 9, source: 'configuration', held: 3, free: 6 },
    merged: [],
    failed: [],
    notes: [],
    notMerged: [],
    answered: [],
    skipped: [],
  });
  assert.equal(off.model.commands.some((line) => line.startsWith('git fetch') || line.includes('/pulls') || line.includes('/comments') || line === 'gh api user'), false);
});
