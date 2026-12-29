import { hosted, task } from './support.mjs';
import { LINK, OUTSIDER, waiting } from '../../waits/next/support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const LINE = `Blocked by: ${LINK}`;
const OPEN = { 593: { state: 'open' } };
const CLOSED = [[8198, 'closed', 'completed']];
const numbered = (from, to, make) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, index) => [from + index, make()]));

const EXAMPLES = [
  { name: 'five Todo rows with open links and a sixth free', issues: { ...numbered(601, 605, () => waiting([LINE], { status: 'Todo' })), 606: task('Todo') }, takeable: [606] },
  { name: 'seven free Todo rows', issues: numbered(601, 607, () => task('Todo')), takeable: [601, 602, 603, 604, 605, 606, 607] },
  { name: 'rows of the three columns to take, in the order of the roadmap', issues: { 601: task('Backlog'), 602: task('Todo'), 603: task('Todo', { labels: ['reopened'] }) }, takeable: [601, 602, 603] },
  { name: 'Backlog with an open blocker', issues: { 601: task('Backlog') }, blockers: { 601: [[8199, 'open']] }, takeable: [] },
  { name: 'Todo with a closed blocker', issues: { 601: task('Todo') }, blockers: { 601: CLOSED }, takeable: [601] },
  { name: 'Todo with a link that is done', issues: { 601: waiting([LINE], { status: 'Todo' }) }, elsewhere: { 593: { state: 'closed', reason: 'completed' } }, takeable: [601] },
  { name: 'Todo with on-hold', issues: { 601: task('Todo', { labels: ['on-hold'] }) }, takeable: [] },
  { name: 'reopened with on-hold', issues: { 601: task('Todo', { labels: ['reopened', 'on-hold'] }) }, takeable: [] },
  { name: "an outsider's issue not released", issues: { 601: task('Todo', OUTSIDER) }, takeable: [] },
  { name: 'Blocked with its only recorded blocker closed', issues: { 601: task('Blocked') }, blockers: { 601: CLOSED }, takeable: [601] },
  { name: 'Blocked with one of its recorded blockers open', issues: { 601: task('Blocked') }, blockers: { 601: [...CLOSED, [8199, 'open']] }, takeable: [] },
  { name: 'Blocked with nothing recorded', issues: { 601: task('Blocked') }, takeable: [] },
  { name: 'Blocked with a closed blocker and an open link', issues: { 601: waiting([LINE]) }, blockers: { 601: CLOSED }, takeable: [] },
  { name: 'Blocked with a closed blocker and on-hold', issues: { 601: task('Blocked', { labels: ['on-hold'] }) }, blockers: { 601: CLOSED }, takeable: [] },
  { name: "an outsider's issue in Blocked with a closed blocker", issues: { 601: task('Blocked', OUTSIDER) }, blockers: { 601: CLOSED }, takeable: [] },
  { name: 'Waiting for owner', issues: { 601: task('Waiting for owner') }, takeable: [] },
  { name: 'the columns of the work', issues: { 601: task('In progress'), 602: task('In review'), 603: task('Ready for test'), 604: task('In test') }, takeable: [] },
  { name: 'a closed issue', issues: { 601: task('Todo', { state: 'CLOSED' }) }, takeable: [] },
];

for (const { name, issues, blockers, elsewhere = OPEN, takeable } of EXAMPLES) {
  test(`TC-host-waits-for-tasks-02 ${name} -> ${takeable.length > 0 ? takeable.join(', ') : 'not'}`, async () => {
    const { writes, hostTasks } = await hosted({ issues, elsewhere, blockers });

    const answer = await hostTasks();

    assert.deepEqual(answer.takeable, takeable);
    assert.deepEqual(answer.warnings, []);
    assert.deepEqual(writes(), []);
  });
}
