import { runNext, task } from '../next-action/support.mjs';
import { FLOW, issuesOf, LINK, project, waiting } from '../../waits/next/support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const BLOCKED = [[8199, 'open']];
const OPEN = { 593: { state: 'open' } };
const todo = (number, labels = []) => waiting([], { status: 'Todo', labels, body: `## Files / modules\n\n- \`app/lib/f${number}.dart\`\n` });
const rows = (from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, index) => [from + index, todo(from + index)]));
const blockersOf = (...numbers) => Object.fromEntries(numbers.map((number) => [number, BLOCKED]));
const blockerReads = (github) => github.commands.filter((line) => line.endsWith('/dependencies/blocked_by')).map((line) => Number(/issues\/(\d+)/.exec(line)[1]));

for (const flow of [null, FLOW]) {
  const mode = `flow.next ${flow ? 'on' : 'off'}`;

  test(`next shows rows beyond the first five until five that can start are shown, ${mode}`, async () => {
    const { github, next } = await project({ issues: rows(601, 612), blockers: blockersOf(602, 604, 606, 608), flow });

    assert.deepEqual(issuesOf((await next()).todo), [601, 602, 603, 604, 605, 607, 609]);
    assert.deepEqual(blockerReads(github), [601, 602, 603, 604, 605, 606, 607, 608, 609]);
  });

  test(`next shows and reads the first five alone when all of them can start, ${mode}`, async () => {
    const { github, next } = await project({ issues: rows(601, 607), flow });

    assert.deepEqual(issuesOf((await next()).todo), [601, 602, 603, 604, 605]);
    assert.deepEqual(blockerReads(github), [601, 602, 603, 604, 605]);
  });

  test(`backlog stays empty when only a Todo row beyond the first five can start, and is filled when none can, ${mode}`, async () => {
    const issues = { ...rows(601, 606), 607: { ...todo(607), status: 'Backlog' } };
    const some = await (await project({ issues, blockers: blockersOf(601, 602, 603, 604, 605), flow })).next();
    const none = await (await project({ issues, blockers: blockersOf(601, 602, 603, 604, 605, 606), flow })).next();

    assert.deepEqual([issuesOf(some.todo), issuesOf(some.backlog)], [[601, 602, 603, 604, 605, 606], []]);
    assert.deepEqual([issuesOf(none.todo), issuesOf(none.backlog)], [[601, 602, 603, 604, 605], [607]]);
  });

  test(`a row beyond the first five with on-hold, an open link, a shared file in flight or unread blockers is not shown, ${mode}`, async () => {
    const issues = {
      ...rows(601, 605),
      606: todo(606, ['on-hold']),
      607: waiting([`Blocked by: ${LINK}`], { status: 'Todo' }),
      608: todo(620),
      609: todo(609),
      610: todo(610),
      620: { ...todo(620), status: 'In progress' },
    };
    const { next } = await project({ issues, blockers: blockersOf(601, 602, 603, 604, 605), elsewhere: OPEN, failing: ['gh api repos/{owner}/{repo}/issues/609/dependencies'], flow });

    const answer = await next();

    assert.deepEqual(issuesOf(answer.todo), [601, 602, 603, 604, 605, 610]);
    assert.match(answer.warning, /dependencies of issue 609 not readable/);
  });
}

test('a freed task counts among the five that can start', async () => {
  const { next } = await project({ issues: { ...rows(601, 605), 606: todo(606), 607: waiting([`Blocked by: ${LINK}`]) }, blockers: blockersOf(603) });

  assert.deepEqual(issuesOf((await next()).todo), [601, 602, 603, 604, 605, 607]);
});

test('with flow.next on the row beyond the first five gets begin', async () => {
  const issues = Object.fromEntries([601, 602, 603, 604, 605, 606].map((number) => [number, task(number)]));

  const { actions } = await runNext({ issues, blockers: blockersOf(601, 602, 603, 604, 605) });

  assert.deepEqual(Object.values(actions).map(({ name }) => name), [...Array(5).fill('block'), 'begin']);
});

for (const [flow, shown] of [[null, [601, 602, 603, 604, 605]], [FLOW, [601, 602, 603, 604, 605, 606, 607]]]) {
  test(`an on-hold row ${flow ? 'does not count' : 'counts'} as one that can start, flow.next ${flow ? 'on' : 'off'}`, async () => {
    const { next } = await project({ issues: { ...rows(601, 608), 601: todo(601, ['on-hold']) }, blockers: flow ? blockersOf(602) : {}, flow });

    assert.deepEqual(issuesOf((await next()).todo), shown);
  });
}
