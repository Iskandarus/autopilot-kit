import { numbers, inWorld, row } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { LIMIT_OUT } from '../../support/board/fake-board.mjs';

const ISSUE = 8601;
const BODY = 'Fix the typo';
const RELEASED_AT = '2026-12-15T10:00:00Z';
const EVENTS = `gh api --method GET repos/{owner}/{repo}/issues/${ISSUE}/events -F per_page=100 -F page=1`;
const HELD = { issue: ISSUE, title: `Task ${ISSUE}`, author: 'outsider', association: 'NONE' };

const releasedRow = (edit) => [row(ISSUE, 'todo', 'outsider', 'NONE', { body: BODY, labels: ['owner-released'], releasedAt: RELEASED_AT, ...edit })];
const at = (time) => `2026-12-15T${time}Z`;

test('TC-hold-untrusted-routes-05 an outsider\'s edit after the release holds the row, the body and begin until the label is set again', async () => {
  await inWorld(releasedRow({ editor: 'outsider', editedAt: at('11:00:00') }), async ({ context, github }) => {
    const listed = await steps.next(context);

    assert.deepEqual(listed.held, [HELD]);
    assert.deepEqual(numbers(listed.todo), []);

    const read = await steps.issue(context, [String(ISSUE)]);

    assert.equal(read.body, '');
    assert.equal(read.bodyHeld, true);

    const begun = await steps.begin(context, [String(ISSUE), 'author/x']);

    assert.equal(begun.ok, false);
    assert.match(begun.reason, /owner-released/);
    assert.match(begun.reason, /must be set again/);
    assert.equal(begun.retry, undefined);
    assert.deepEqual(github.commands.filter((line) => line.startsWith('git worktree add')), []);

    github.issues[ISSUE].releasedAt = at('12:00:00');
    const again = await steps.next(context);

    assert.deepEqual(numbers(again.todo), [ISSUE]);
    assert.equal(again.held, undefined);

    const shown = await steps.issue(context, [String(ISSUE)]);

    assert.equal(shown.body, BODY);
    assert.equal('bodyHeld' in shown, false);
  });
});

async function nextAndIssue(edit, github = {}) {
  return inWorld(releasedRow(edit), async ({ context }) => {
    return { listed: await steps.next(context), read: await steps.issue(context, [String(ISSUE)]) };
  }, github);
}

const RELEASED = {
  'never edited': { editedAt: null },
  'edited by the-owner at 11:00': { editor: 'the-owner', editedAt: at('11:00:00') },
  'edited by outsider at 09:00': { editor: 'outsider', editedAt: at('09:00:00') },
};

for (const [name, edit] of Object.entries(RELEASED)) {
  test(`TC-hold-untrusted-routes-06 the release stands when ${name}`, async () => {
    const { listed, read } = await nextAndIssue(edit);

    assert.deepEqual(numbers(listed.todo), [ISSUE]);
    assert.equal(listed.held, undefined);
    assert.equal(read.body, BODY);
    assert.equal('bodyHeld' in read, false);
  });
}

const HELD_AGAIN = {
  'edited by outsider in the second of the label': { editor: 'outsider', editedAt: at('10:00:00') },
  'edited by a deleted account at 11:00': { editor: null, editedAt: at('11:00:00') },
};

for (const [name, edit] of Object.entries(HELD_AGAIN)) {
  test(`TC-hold-untrusted-routes-06 the row is held when ${name}`, async () => {
    const { listed, read } = await nextAndIssue(edit);

    assert.deepEqual(listed.held, [HELD]);
    assert.deepEqual(numbers(listed.todo), []);
    assert.equal(read.body, '');
    assert.equal(read.bodyHeld, true);
  });
}

const warned = (text, refusal) => (text ?? '').includes(`Issue ${ISSUE} is held`) && text.slice(text.indexOf(`Issue ${ISSUE} is held`)).includes(refusal);
const EDITED = { editor: 'outsider', editedAt: at('11:00:00') };

test('TC-hold-untrusted-routes-06 a failed read of the events holds the row, the body and begin with a warning naming it and the refusal\'s first line', async () => {
  const refusal = 'gh: Server Error (HTTP 502)';
  const after = 'Try again in a moment.';
  const twoLines = `${refusal}\n${after}`;
  await inWorld(releasedRow(EDITED), async ({ context, github }) => {
    const listed = await steps.next(context);
    const read = await steps.issue(context, [String(ISSUE)]);
    const begun = await steps.begin(context, [String(ISSUE), 'author/x']);

    assert.deepEqual(listed.held, [HELD]);
    assert.equal(read.bodyHeld, true);
    for (const warning of [listed.warning, read.warning, begun.warning]) {
      assert.ok(warned(warning, refusal), warning);
      assert.equal(warning.includes(after), false, warning);
    }
    assert.equal(begun.ok, false);
    assert.equal(begun.held, true);
    assert.equal(begun.retry, true);
    assert.match(begun.reason, /could not be checked/);
    assert.doesNotMatch(begun.reason, /must be set again/);
    assert.deepEqual(github.commands.filter((line) => line.startsWith('git worktree add')), []);
  }, { restFailures: { [EVENTS]: [twoLines, twoLines, twoLines] } });
});

test('TC-hold-untrusted-routes-06 issue holds the body with a warning when GraphQL is refused', async () => {
  await inWorld(releasedRow(EDITED), async ({ context, github }) => {
    github.limitOut = true;

    const read = await steps.issue(context, [String(ISSUE)]);

    assert.equal(read.body, '');
    assert.equal(read.bodyHeld, true);
    assert.ok(warned(read.warning, LIMIT_OUT), read.warning);
  });
});

test('TC-hold-untrusted-routes-06 next holds the row with a warning when the rows read is refused', async () => {
  const refusal = 'gh: GraphQL refused by the test';
  await inWorld(releasedRow(EDITED), async ({ context }) => {
    const listed = await steps.next(context);

    assert.deepEqual(listed.held, [HELD]);
    assert.ok(warned(listed.warning, refusal), listed.warning);
  }, { rowsReadRefusal: refusal });
});
