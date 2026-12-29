import { bodyWith, issuesOf, LINK, otherReads, project, readOf, rowOf, waiting } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const MOMENT = 'Blocked until: 2026-12-30T09:00:00Z';
const LINK_WHY = `${LINK} is closed as completed.`;
const MOMENT_WHY = '2026-12-30 09:00 (2026-12-30T09:00:00Z) has come.';

const EXAMPLES = [
  { name: 'a link closed as completed', lines: [`Blocked by: ${LINK}`], past: [`Was blocked by: ${LINK}`], why: LINK_WHY },
  { name: 'a moment that has just come', lines: [MOMENT], past: ['Was blocked until: 2026-12-30T09:00:00Z'], why: MOMENT_WHY },
  { name: 'both', lines: [`Blocked by: ${LINK}`, MOMENT], past: [`Was blocked by: ${LINK}`, 'Was blocked until: 2026-12-30T09:00:00Z'], why: `${LINK_WHY} ${MOMENT_WHY}` },
];

for (const { name, lines, past, why } of EXAMPLES) {
  test(`TC-outside-waits-freed-01 next puts a Blocked task into Todo after ${name}, says why once and marks the lines as past`, async () => {
    const { github, next, rowStatus } = await project({ issues: { 594: waiting(lines) } });

    const first = await next();

    assert.deepEqual(first.freed, [{ issue: 594, title: 'Task 594', why }]);
    assert.equal(rowOf(first.todo, 594).status, 'Todo');
    assert.equal('waitsFor' in rowOf(first.todo, 594), false);
    assert.deepEqual(first.blocked, []);
    assert.equal(first.warning, null);
    assert.equal(github.board.get(594), 'Todo');
    assert.equal(rowStatus(594), 'todo');
    assert.deepEqual(github.comments.map(({ issue, text }) => [issue, text]), [[594, `Moved from Blocked to Todo: ${why}`]]);
    assert.equal(github.issues[594].body, bodyWith(...past));

    const reads = otherReads(github).length;
    const second = await next();
    github.board.set(594, 'Blocked');
    const third = await next();

    for (const answer of [second, third]) assert.equal('freed' in answer, false);
    assert.deepEqual(issuesOf(third.blocked), [594]);
    assert.equal(github.board.get(594), 'Blocked');
    assert.equal(github.comments.length, 1);
    assert.equal(otherReads(github).length, reads);
  });
}

test('the list mark and the CRLF ends of a used line are kept, and a line of another kind stays', async () => {
  const body = `* Blocked by: ${LINK}/\r\nBlocked by: the types\r\n- Blocked by: ${LINK}`;
  const { github, next } = await project({ issues: { 594: waiting([], { body }) } });

  await next();

  assert.equal(github.issues[594].body, `* Was blocked by: ${LINK}/\r\nBlocked by: the types\r\n- Was blocked by: ${LINK}`);
  assert.deepEqual(otherReads(github), [readOf(593)]);
  assert.equal(github.comments[0].text, `Moved from Blocked to Todo: ${LINK_WHY}`);
});

test('freed tasks stand in the order of the roadmap beside the five others, and one with the label reopened in reopened', async () => {
  const line = `Blocked by: ${LINK}`;
  const todo = Object.fromEntries([601, 602, 604, 605, 606].map((number) => [number, waiting([], { status: 'Todo' })]));
  const { next } = await project({ issues: { ...todo, 603: waiting([line]), 607: waiting([line]), 608: waiting([line], { labels: ['reopened'] }) } });

  const answer = await next();

  assert.deepEqual(issuesOf(answer.freed), [603, 607, 608]);
  assert.deepEqual(issuesOf(answer.todo), [601, 602, 603, 604, 605, 606, 607]);
  assert.deepEqual(issuesOf(answer.reopened), [608]);
});
