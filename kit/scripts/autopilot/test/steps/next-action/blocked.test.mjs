import { runNext, task } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const READ = 'gh api repos/{owner}/{repo}/issues/8014/dependencies/blocked_by';
const CLOSED = [8198, 'closed'];
const OPEN = [8199, 'open'];

const EXAMPLES = [
  ['every recorded blocker closed', { blockers: { 8014: [CLOSED] } }, { name: 'unblock', by: 'lead', reason: 'every recorded blocker is closed: 8198' }],
  ['one blocker closed and one open', { blockers: { 8014: [CLOSED, OPEN] } }, { name: 'wait', by: null, reason: 'blocked by the open 8199' }],
  ['no blocker recorded', {}, { name: 'lead', by: 'lead', reason: 'no blocker is recorded, so what it waits for is not known' }],
  ['a refused read of the blockers', { failing: [READ] }, { name: 'lead', by: 'lead', reason: 'the blockers are not readable' }],
  ['the label on-hold over a closed blocker', { labels: ['on-hold'], blockers: { 8014: [CLOSED] } }, { name: 'wait', by: 'owner', reason: "the owner's label on-hold is on it" }],
];

for (const [name, { labels = [], ...github }, expected] of EXAMPLES) {
  test(`TC-next-action-03 a blocked row with ${name} gets ${expected.name}, ${expected.by}`, async () => {
    const { result, actions } = await runNext({ issues: { 8014: { ...task(8014, {}, labels), status: 'Blocked' } }, ...github });
    assert.deepEqual(result.blocked.map(({ issue }) => issue), [8014]);
    assert.deepEqual(actions[8014], expected);
  });
}
