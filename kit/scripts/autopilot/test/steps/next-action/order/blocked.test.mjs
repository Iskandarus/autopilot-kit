import { inBlocked, plantQuestion, runNext } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const READ = 'gh api repos/{owner}/{repo}/issues/8014/dependencies/blocked_by';
const ASKED = { prepare: ({ context }) => plantQuestion(context, 8014) };

const PAIRS = [
  ['the label on-hold and unreadable blockers', { labels: ['on-hold'], failing: [READ] }, { name: 'wait', by: 'owner', reason: "the owner's label on-hold is on it" }],
  ['unreadable blockers and an open question', { failing: [READ], ...ASKED }, { name: 'lead', by: 'lead', reason: 'the blockers are not readable' }],
  ['a blocker that cannot be told open and an open one', { blockers: { 8014: [[8198, 'unknown'], [8199, 'open']] } }, { name: 'lead', by: 'lead', reason: 'the blockers are not readable: 8198 is neither open nor closed' }],
  ['an open blocker and an open question', { blockers: { 8014: [[8199, 'open']] }, ...ASKED }, { name: 'wait', by: null, reason: 'blocked by the open 8199' }],
  ['an open question and no blocker recorded', ASKED, { name: 'wait', by: 'owner', reason: 'the owner has not answered its question' }],
  ['an open question and every blocker closed', { blockers: { 8014: [[8198, 'closed']] }, ...ASKED }, { name: 'wait', by: 'owner', reason: 'the owner has not answered its question' }],
];

for (const [name, { labels, ...rest }, expected] of PAIRS) {
  test(`TC-next-action-06 in Blocked, of ${name} the first line wins: ${expected.name}, ${expected.by}`, async () => {
    const { actions } = await runNext({ issues: { 8014: inBlocked(8014, labels) }, ...rest });
    assert.deepEqual(actions[8014], expected);
  });
}
