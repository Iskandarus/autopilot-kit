import { plantQuestion } from '../../steps/next-action/support.mjs';
import { bodyWith, editsOf, FLOW, issuesOf, LINK, otherReads, OUTSIDER, project, rowOf, waiting } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REST_CARD_WRITE } from '../../support/board/card-writes.mjs';

const LINE = `Blocked by: ${LINK}`;
const BLOCKERS_READ = 'gh api repos/{owner}/{repo}/issues/594/dependencies/blocked_by';
const EDITED = { ...OUTSIDER, labels: ['owner-released'], releasedAt: '2026-12-15T10:00:00Z', editor: 'outsider', editedAt: '2026-12-15T11:00:00Z' };
const MOVED = `Moved from Blocked to Todo: ${LINK} is closed as completed.`;

const IN_WAY = [
  { name: "an outsider's issue without the label", fields: OUTSIDER, silent: true },
  { name: 'an issue the outsider edited after the label', fields: EDITED, silent: true },
  { name: 'the link only in a comment', fields: { body: bodyWith() }, comment: LINE, silent: true },
  { name: 'the label on-hold', fields: { labels: ['on-hold'] } },
  { name: 'an unanswered question on the task', question: {} },
  { name: 'a question the owner has not seen', question: { asked: false }, warning: /issue 594 stays in Blocked .*not asked yet/ },
  { name: 'recorded blockers that cannot be read', options: { failing: [BLOCKERS_READ] }, warning: /issue 594 stays in Blocked .*blockers are not readable/ },
  { name: 'a recorded blocker closed as not planned', options: { blockers: { 594: [[8198, 'closed', 'not_planned']] } }, warning: /issue 594 stays in Blocked .*8198/ },
  { name: 'a refused read of the board', options: { rowsReadRefusal: 'GraphQL: API rate limit already exceeded' }, warning: /board is not readable/ },
  { name: 'an archived card', archived: true, warning: /its card is archived/ },
];

for (const { name, fields, comment, question, options, archived, silent, warning } of IN_WAY) {
  test(`TC-outside-waits-freed-04 a done link moves nothing with ${name}`, async () => {
    const { github, context, next } = await project({ issues: { 594: waiting([LINE], fields) }, ...options });
    const { body } = github.issues[594];
    if (comment) github.comments.push({ issue: 594, body: comment, text: comment });
    if (question) plantQuestion(context, 594, question);
    if (archived) github.archived.add(594);
    const said = github.comments.length;

    const answer = await next();

    assert.deepEqual(issuesOf(answer.blocked), [594]);
    assert.equal('freed' in answer, false);
    assert.equal(github.board.get(594), 'Blocked');
    assert.equal(github.comments.length, said);
    assert.equal(github.issues[594].body, body);
    assert.deepEqual(editsOf(github, 594), []);
    if (silent) assert.deepEqual(otherReads(github), []);
    if (warning) assert.match(answer.warning, warning);
  });
}

test('TC-outside-waits-freed-04 after a refused move of the card the next next frees the task and comments once', async () => {
  const { github, next, rowStatus } = await project({ issues: { 594: waiting([LINE]) }, failing: [REST_CARD_WRITE, 'gh project item-edit'] });
  const { body } = github.issues[594];

  const refused = await next();

  assert.deepEqual(issuesOf(refused.blocked), [594]);
  assert.equal('freed' in refused, false);
  assert.match(refused.warning, /issue 594 stays in Blocked .*did not move/);
  assert.equal(rowStatus(594), 'blocked');
  assert.deepEqual(github.comments, []);
  assert.equal(github.issues[594].body, body);

  github.failing.clear();
  const freed = await next();

  assert.deepEqual(issuesOf(freed.freed), [594]);
  assert.deepEqual(github.comments.map(({ text }) => text), [MOVED]);
});

test('a released issue nobody else edited since is freed', async () => {
  const { next } = await project({ issues: { 594: waiting([LINE], { ...OUTSIDER, labels: ['owner-released'], releasedAt: '2026-12-15T10:00:00Z' }) } });

  assert.deepEqual(issuesOf((await next()).freed), [594]);
});

const ACTIONS = [
  { name: 'a blocker that was dropped', options: { blockers: { 594: [[8198, 'closed', 'not_planned']] } }, action: { name: 'lead', by: 'lead', reason: 'a recorded blocker is closed and not done: 8198' } },
  { name: 'a card that did not move', options: { failing: [REST_CARD_WRITE, 'gh project item-edit'] }, action: { name: 'unblock', by: 'lead', reason: `what it waited for is done: ${LINK}` } },
];

for (const { name, options, action } of ACTIONS) {
  test(`with flow.next on a done link and ${name} give ${action.name}`, async () => {
    const { next } = await project({ issues: { 594: waiting([LINE]) }, flow: FLOW, ...options });

    assert.deepEqual(rowOf((await next()).blocked, 594).action, action);
  });
}
