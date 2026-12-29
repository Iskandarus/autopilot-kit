import { hosted, task } from './support.mjs';
import { linkOf, LINK, OUTSIDER, readOf, waiting } from '../../waits/next/support.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const LINE = `Blocked by: ${LINK}`;
const SPENT = 'gh: API rate limit already exceeded for user ID 1. (HTTP 403)';
const blockersRead = (number) => `gh api repos/{owner}/{repo}/issues/${number}/dependencies/blocked_by`;
const oneWaitOver = () => ({ 594: waiting([LINE]), 600: task('Todo') });

const UNREAD = [
  { name: 'the roadmap of the service', spoil: ({ service }) => service.state.unanswered.add('GET /api/roadmap'), reason: /^The rows of the roadmap are not readable: / },
  { name: 'the board and the issues', spoil: ({ github }) => Object.assign(github, { rowsReadRefusal: 'GraphQL: API rate limit already exceeded', restRefusal: { status: 403, message: 'API rate limit exceeded' } }), reason: /^The project board and the issues of the roadmap rows are not readable: / },
  { name: 'the board alone', spoil: ({ github }) => Object.assign(github, { rowsReadRefusal: 'GraphQL: Something went wrong.\nTry again.' }), reason: /Something went wrong$/ },
  { name: 'one issue of the roadmap', spoil: ({ github }) => { github.issues[600].missing = true; github.failing.add('gh api repos/{owner}/{repo}/issues/600'); }, reason: /^The rows of the roadmap are not readable: / },
  { name: 'the branch of the main folder, which is off main,', spoil: ({ github }) => Object.assign(github, { branch: 'other' }), reason: /^The main folder is on other, not main/ },
];

for (const { name, spoil, reason } of UNREAD) {
  test(`TC-host-waits-for-tasks-03 ${name} not readable gives a reason, no list and no move`, async () => {
    const run = await hosted({ issues: oneWaitOver() });
    spoil(run);

    const answer = await run.hostTasks();

    assert.deepEqual(Object.keys(answer), ['ok', 'reason']);
    assert.equal(answer.ok, false);
    assert.match(answer.reason, reason);
    assert.doesNotMatch(answer.reason, /\n|[.\s]$/);
    assert.deepEqual(run.writes(), []);
    assert.equal(run.github.board.get(594), 'Blocked');
  });
}

const LOST = [
  { name: 'a 404 on one link', elsewhere: {}, why: 'gh: Not Found (HTTP 404)' },
  { name: 'a spent limit on one link', restFailures: { [readOf(593)]: [{ stderr: SPENT }] }, why: SPENT },
];

for (const { name, why, ...options } of LOST) {
  test(`TC-host-waits-for-tasks-03 ${name} leaves its task waiting as unknown and the free row takeable`, async () => {
    const { writes, hostTasks } = await hosted({ issues: oneWaitOver(), ...options });

    const answer = await hostTasks();

    assert.deepEqual(answer, { ok: true, takeable: [600], freed: [], waiting: [{ issue: 594, title: 'Task 594', waitsFor: [{ link: LINK, state: 'unknown', reason: why }] }], nextUntil: null, warnings: [] });
    assert.deepEqual(writes(), []);
  });
}

for (const [status, extra] of [['Todo', {}], ['Blocked', { blockers: { 601: [[8198, 'closed', 'completed']] } }]]) {
  test(`TC-host-waits-for-tasks-03 a ${status} row whose blockers are not readable is only named in warnings`, async () => {
    const { hostTasks } = await hosted({ issues: { 600: task('Todo'), 601: task(status) }, failing: [blockersRead(601)], ...extra });

    const answer = await hostTasks();

    assert.deepEqual(answer.takeable, [600]);
    assert.deepEqual(answer.waiting, []);
    assert.deepEqual(answer.warnings, ['issue 601 is not counted as a task that can be taken: the blockers are not readable']);
  });
}

test('a Blocked row whose link is done and whose recorded blocker is open waits for that blocker, with no warning', async () => {
  const { writes, hostTasks } = await hosted({ issues: { 594: waiting([LINE]) }, blockers: { 594: [[8198, 'closed', 'completed'], [8199, 'open']] } });

  const answer = await hostTasks();

  assert.deepEqual(answer, { ok: true, takeable: [], freed: [], waiting: [{ issue: 594, title: 'Task 594', waitsFor: [{ link: 'https://github.com/owner/repo/issues/8199', state: 'open' }] }], nextUntil: null, warnings: [] });
  assert.deepEqual(writes(), []);
});

test('a Blocked row whose link is done and whose blockers are not readable is named in one warning', async () => {
  const { hostTasks } = await hosted({ issues: { 594: waiting([LINE]) }, failing: [blockersRead(594)] });

  const answer = await hostTasks();

  assert.deepEqual([answer.takeable, answer.freed, answer.waiting], [[], [], []]);
  assert.deepEqual(answer.warnings, ['issue 594 stays in Blocked though what its lines name is done: the blockers are not readable']);
});

const cardRead = (number) => `gh api graphql -F query=@- -F owner=owner -F name=repo -F number=${number}`;
const CARDLESS = [
  { name: 'whose card could not be read', failing: [cardRead(594), cardRead(600)], why: 'its card could not be read' },
  { name: 'with no card', status: null, why: 'it has no card on the project board' },
];

for (const { name, failing, status, why } of CARDLESS) {
  test(`each row missing from the batch ${name} is named in warnings`, async () => {
    const { github, writes, hostTasks } = await hosted({ issues: { 594: { ...waiting([LINE]), missing: true }, 600: { ...task('Todo'), missing: true } }, elsewhere: { 593: { state: 'open' } }, failing });
    if (status === null) github.board.clear();

    const answer = await hostTasks();

    assert.deepEqual([answer.ok, answer.takeable, answer.waiting], [true, [], []]);
    assert.deepEqual(answer.warnings, [594, 600].map((number) => `issue ${number} is not counted as a task that can be taken: ${why}`));
    assert.deepEqual(writes(), []);
  });
}

for (const [name, issues] of [['in Blocked', {}], ['in Blocked beside one in Todo', { 603: task('Todo', OUTSIDER) }]]) {
  test(`rows of an author who is not known ${name} are explained by one warning when the signed-in account cannot be read`, async () => {
    const { hostTasks } = await hosted({ issues: { 601: task('Blocked', OUTSIDER), 602: task('Blocked', OUTSIDER), ...issues }, blockers: { 601: [[8198, 'closed', 'completed']], 602: [[8198, 'closed', 'completed']] }, failing: ['gh api user'] });

    const answer = await hostTasks();

    assert.deepEqual([answer.takeable, answer.waiting], [[], []]);
    assert.equal(answer.warnings.length, 1);
    assert.match(answer.warnings[0], /^The signed-in account could not be read, .*every other author is held: /);
    assert.equal(answer.warnings[0].split('The signed-in account').length, 2);
  });
}

test('blockers past the page that is read are not taken for closed ones', async () => {
  const { hostTasks } = await hosted({ issues: { 601: task('Todo') }, blockers: { 601: Array.from({ length: 30 }, (_, index) => [8100 + index, 'closed', 'completed']) } });

  const answer = await hostTasks();

  assert.deepEqual(answer.takeable, []);
  assert.match(answer.warnings[0], /^issue 601 .*past the first 30$/);
});

test('a Blocked row whose link is done and whose blocker was dropped is not freed, not taken and named once', async () => {
  const { writes, hostTasks } = await hosted({ issues: { 594: waiting([LINE]) }, blockers: { 594: [[8198, 'closed', 'not_planned']] } });

  const answer = await hostTasks();

  assert.deepEqual([answer.takeable, answer.freed, answer.waiting], [[], [], []]);
  assert.equal(answer.warnings.length, 1);
  assert.match(answer.warnings[0], /^issue 594 stays in Blocked .*8198$/);
  assert.deepEqual(writes(), []);
});

const RELEASED = { ...OUTSIDER, labels: ['owner-released'], releasedAt: '2026-12-15T10:00:00Z', editor: 'outsider', editedAt: '2026-12-14T10:00:00Z' };
const eventsRead = ({ commands }) => commands.find((line) => line.includes('/issues/601/events'));

test('a Blocked row held because its release cannot be read is named and not taken', async () => {
  const { github, hostTasks } = await hosted({ issues: { 601: task('Blocked', RELEASED) }, blockers: { 601: [[8198, 'closed', 'completed']] } });
  assert.deepEqual((await hostTasks()).takeable, [601]);
  github.failing.add(eventsRead(github));

  const answer = await hostTasks();

  assert.deepEqual(answer.takeable, []);
  assert.match(answer.warnings[0], /^issue 601 .*could not be read/);
});

test('a Todo row with an open link is not taken when the read that lets the link count fails after the sort', async () => {
  const { github, hostTasks } = await hosted({ issues: { 601: waiting([LINE], { status: 'Todo', ...RELEASED }) }, elsewhere: { 593: { state: 'open' } } });
  assert.equal((await hostTasks()).waiting.length, 1);
  github.restFailures[eventsRead(github)] = [null, { stderr: 'gh: Not Found (HTTP 404)' }];

  const answer = await hostTasks();

  assert.deepEqual(answer.takeable, []);
  assert.deepEqual(answer.warnings, ['issue 601 is not counted as a task that can be taken: whether the lines of its body count could not be read']);
});

test('under a stop a Blocked row whose link is done and whose blockers are not readable is named in one warning', async () => {
  const { context, writes, hostTasks } = await hosted({ issues: { 594: waiting([LINE]) }, failing: [blockersRead(594)] });
  mkdirSync(context.stateDir, { recursive: true });
  writeFileSync(join(context.stateDir, 'STOP'), '');

  const answer = await hostTasks();

  assert.deepEqual([answer.takeable, answer.freed, answer.waiting], [[], [], []]);
  assert.deepEqual(answer.warnings, ['issue 594 is not counted as a task that can be taken: the blockers are not readable']);
  assert.deepEqual(writes(), []);
});

test('TC-host-waits-for-tasks-03 a stop is carried in the answer and no card moves', async () => {
  const { github, context, writes, hostTasks } = await hosted({ issues: { ...oneWaitOver(), 595: waiting([`Blocked by: ${linkOf(700)}`]) }, elsewhere: { 593: { state: 'closed', reason: 'completed' }, 700: { state: 'open' } } });
  mkdirSync(context.stateDir, { recursive: true });
  writeFileSync(join(context.stateDir, 'STOP'), '');

  const answer = await hostTasks();

  assert.equal(answer.stop, 'graceful');
  assert.deepEqual(answer.freed, []);
  assert.deepEqual(answer.waiting.map(({ issue }) => issue), [595]);
  assert.equal(answer.takeable.includes(594), false);
  assert.deepEqual(writes(), []);
  assert.equal(github.board.get(594), 'Blocked');
});
