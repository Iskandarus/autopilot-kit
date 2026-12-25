import { CHANGE, HEAD, ISSUE, LEAD, OLD_HEAD, PR, PUSHED, begun, branchOf, ended, launched, pushed, round, runFlight, started, stateOf, verdict, worked } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const REVIEW = ['review', 'reviewer'];
const READY = ['ready', 'lead'];
const reviewed = (options) => runFlight({ status: 'In review', events: PUSHED, ...options });
const REVIEWER = [started(6, 'r1', 'reviewer')];
const MORE = [{ path: 'app/lib/x.dart', lines: 9 }];
const DOCS = { [HEAD]: [{ path: 'docs/a.md', lines: 2 }] };

const STATES = [
  ['no verdict and a change of core', {}, REVIEW, /^no review verdict on the pull request: review it; app\/lib\/x\.dart belongs to the role core, whose review is reviewer \(tier main\)$/],
  ['a pass on the head and nothing to test', { comments: [verdict('pass')] }, READY, /^the review passed and nothing is left to test$/],
  ['a pass and one more commit', { comments: [verdict('pass', { head: OLD_HEAD, change: MORE })] }, REVIEW, /^the change differs from the reviewed one: review it again; /],
  ['the newest verdict a fail', { comments: [verdict('pass'), verdict('fail')] }, LEAD, /^triage: the newest verdict is fail/],
  ['a reviewer started and not ended', { events: [...PUSHED, launched(6, 'reviewer'), started(7, 'r1', 'reviewer')] }, ['wait', 'reviewer'], /r1$/],
  ['a reviewer at work by its line', { state: stateOf('- agent: r1 | reviewer | opus') }, ['wait', 'reviewer'], /r1$/],
  ['a pass after a fail', { comments: [verdict('fail'), verdict('pass')] }, READY, /passed/],
  ['a pass and a plain rebase', { comments: [verdict('pass', { head: OLD_HEAD })] }, READY, /passed/],
  ['no verdict and a small change of docs', { changes: DOCS }, ['review', 'lead'], /no path the reviewer reviews and no security path$/],
  ['a pass of the Lead on a small change of docs', { changes: DOCS, comments: [verdict('pass', { change: DOCS[HEAD], by: 'lead' })] }, READY, /passed/],
  ['a pass of the Lead on a change of core', { comments: [verdict('pass', { by: 'lead' })] }, REVIEW, /needs the reviewer/],
  ['a pass and the reviewer ended', { events: [...PUSHED, ...REVIEWER, ended(7, 'r1', 'done', 'reviewer')], comments: [verdict('pass')] }, READY, /passed/],
  ['a reviewer that was cut', { events: [...PUSHED, ...REVIEWER, ended(7, 'r1', 'cut', 'reviewer')] }, REVIEW, /no review verdict/],
  ['a pass of a round whose work is pushed', { events: [...PUSHED, round(6), ...worked(7, 'a2'), pushed(9)], comments: [verdict('pass')] }, READY, /passed/],
];

for (const [name, options, action, reason] of STATES) {
  test(`TC-next-action-flight-02 a row in In review with ${name}: ${action.join(', ')}`, async () => {
    const run = await reviewed(options);
    assert.deepEqual(run.named, action);
    assert.match(run.reason, reason);
  });
}

const NO_LOG = [begun(), ...worked(2)];
const listed = (pulls) => ({ events: NO_LOG, pulls });

const UNKNOWN = [
  ['no open pull request', listed({}), /^core\/t7301 has no open pull request$/],
  ['only a closed pull request', listed({ [PR]: { state: 'CLOSED' } }), /has no open pull request$/],
  ['two open pull requests', listed({ [PR]: {}, 7206: {} }), /has several open pull requests: 720[56], 720[56]$/],
  ['the pull requests of its branch refused', { ...listed({ [PR]: {} }), failing: ['gh api --method GET repos/{owner}/{repo}/pulls'] }, /the pull requests of core\/t7301 cannot be listed$/],
  ['the logged pull request closed', { pulls: { [PR]: { state: 'CLOSED' } } }, /^the pull request 7205 is closed$/],
  ['the logged pull request from another branch', { pulls: { [PR]: { branch: branchOf(9) } } }, /^the pull request 7205 comes from core\/t9, not from core\/t7301$/],
  ['the logged pull request from a fork', { pulls: { [PR]: { headRepo: 99 } } }, /comes from a fork/],
  ['the logged pull request into another branch', { pulls: { [PR]: { base: 'release/v1' } } }, /goes into release\/v1, not into main$/],
  ['the logged pull request refused', { failing: [`gh api repos/{owner}/{repo}/pulls/${PR}`] }, /^its state could not be read: /],
  ['a worktree at another commit than the pull request', { pulls: { [PR]: { head: OLD_HEAD } } }, /^its worktree is at feedfee and the pull request 7205 at a1a1a1a: push 7301$/],
  ['a round after the last push', { events: [...PUSHED, round(6)] }, /^no push is recorded after the event round of its work: finish that work, then push 7301$/],
  ['a second begin after the last push', { events: [...PUSHED, begun(6)] }, /after the event begin/],
  ['an author that worked after the last push', { events: [...PUSHED, ...worked(6, 'a2')] }, /after the event launch_started/],
  ['a reviewer that ended and no verdict', { events: [...PUSHED, ...REVIEWER, ended(7, 'r1', 'done', 'reviewer')] }, /^the reviewer r1 handed its review back and no verdict covers the change/],
  ['origin not fetched', { comments: [verdict('pass')], failing: ['git fetch'] }, /^origin could not be fetched, so what the verdict covers is not known: /],
  ['the signed-in account refused', { failing: ['gh api user'] }, /^its review could not be read: the signed-in account cannot be read/],
  ['an empty change', { changes: { [HEAD]: [] } }, /is empty or cannot be read, so no verdict can cover it$/],
  ['a change that cannot be read', { changes: {} }, /is empty or cannot be read, so no verdict can cover it$/],
  ['a round and no push recorded', { events: [...NO_LOG, round(4)] }, /after the event round/],
  ['its worktree gone', { gone: [ISSUE] }, /^The worktree .* of issue 7301 does not exist\.$/],
  ['a torn line of the event log', { events: [...PUSHED, '{"ts":"2026-12-01T09:06:00.000Z","event":"laun'] }, /^one line of run-2026-12-01-0900\.events\.jsonl cannot be read, so what was done on it is not known$/],
];

for (const [name, options, reason] of UNKNOWN) {
  test(`TC-next-action-flight-04 a row in In review with ${name} goes to the Lead`, async () => {
    const run = await reviewed(options);
    assert.deepEqual(run.named, LEAD);
    assert.match(run.reason, reason);
  });
}

test('an edited verdict is no verdict that covers the change', async () => {
  const run = await reviewed({ comments: [verdict('pass', { editedAt: '2026-12-16T10:00:00Z' })] });
  assert.deepEqual(run.named, REVIEW);
  assert.match(run.reason, /names no patch/);
});

test('the verdict of another account does not count', async () => {
  const run = await reviewed({ comments: [verdict('pass', { author: 'stranger' })] });
  assert.deepEqual(run.named, REVIEW);
});

test('a pass of one path does not cover the change of two', async () => {
  const change = [...CHANGE, { path: 'docs/a.md', lines: 1 }];
  assert.deepEqual((await reviewed({ changes: { [HEAD]: change }, comments: [verdict('pass', { head: OLD_HEAD })] })).named, REVIEW);
  assert.deepEqual((await reviewed({ changes: { [HEAD]: change }, comments: [verdict('pass', { change, head: OLD_HEAD })] })).named, READY);
});
