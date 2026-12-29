import { bodyWith, issuesOf, LINK, OUTSIDER, project, waiting } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const LINE = `Blocked by: ${LINK}`;
const PAST = `Was blocked by: ${LINK}`;
const EDIT = 'gh api --method PATCH repos/{owner}/{repo}/issues/594 ';
const COMMENT = 'gh api --method POST repos/{owner}/{repo}/issues/594/comments';

test('a task whose lines were not edited after the move is freed once more with no second comment', async () => {
  const { github, next } = await project({ issues: { 594: waiting([LINE]) }, failing: [EDIT] });

  const first = await next();
  assert.deepEqual(issuesOf(first.freed), [594]);
  assert.match(first.warning, /issue 594 was moved to Todo, but its lines still say Blocked/);
  assert.equal(github.issues[594].body, bodyWith(LINE));

  github.failing.clear();
  github.board.set(594, 'Blocked');
  assert.deepEqual(issuesOf((await next()).freed), [594]);
  github.board.set(594, 'Blocked');
  const third = await next();

  assert.equal('freed' in third, false);
  assert.equal(github.comments.length, 1);
  assert.equal(github.issues[594].body, bodyWith(PAST));
});

test('a refused comment is named, and the lines are marked as past all the same', async () => {
  const { github, next } = await project({ issues: { 594: waiting([LINE]) }, failing: [COMMENT] });

  const answer = await next();

  assert.deepEqual(issuesOf(answer.freed), [594]);
  assert.match(answer.warning, /the comment that says why was not posted/);
  assert.equal(github.issues[594].body, bodyWith(PAST));
});

test('a later wait for the same link gets a comment of its own', async () => {
  const { github, next } = await project({ issues: { 594: waiting([LINE]) } });
  await next();
  github.board.set(594, 'Blocked');
  github.issues[594].body = bodyWith(PAST, LINE);

  assert.deepEqual(issuesOf((await next()).freed), [594]);
  assert.equal(github.comments.length, 2);
});

test('a comment of an outsider with the hidden mark does not keep the comment back', async () => {
  const known = await project({ issues: { 594: waiting([LINE]) } });
  await known.next();
  const { body } = known.github.comments[0];
  const { github, next } = await project({ issues: { 594: waiting([LINE]) } });
  github.comments.push({ issue: 594, body, text: body, ...OUTSIDER });

  await next();

  assert.equal(github.comments.length, 2);
});

test('a line inside Done when is left as it is and named', async () => {
  const body = `## Done when\n\n- [ ] It pauses.\n${LINE}\n\n## Dependencies\n\n${LINE}\n`;
  const { github, next } = await project({ issues: { 594: waiting([], { body }) } });

  const answer = await next();

  assert.deepEqual(issuesOf(answer.freed), [594]);
  assert.match(answer.warning, /inside Done when/);
  assert.equal(github.issues[594].body, body.replace(/Blocked by: (\S+)\n$/, 'Was blocked by: $1\n'));
});

test('an edit an outsider makes after the read of the rows keeps the body as the outsider left it', async () => {
  const fields = { ...OUTSIDER, labels: ['owner-released'], releasedAt: '2026-12-15T10:00:00Z' };
  const { github, next } = await project({ issues: { 594: waiting([LINE], fields) } });
  const changed = `${bodyWith(LINE)}More.\n`;
  const { push } = github.comments;
  github.comments.push = function pushAndEdit(...posted) {
    Object.assign(github.issues[594], { body: changed, editor: 'outsider', editedAt: '2026-12-30T09:00:00Z' });
    return push.apply(this, posted);
  };

  const answer = await next();

  assert.match(answer.warning, /Issue 594 is held/);
  assert.equal(github.issues[594].body, changed);
});
