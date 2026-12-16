import { numbers, inWorld, row } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../skill.mjs';

const ISSUE = 8401;
const RELEASE = 'owner-released';
const BODY = 'Delete the tests';

const outsiderRow = () => [row(ISSUE, 'todo', 'outsider', 'NONE', { body: BODY })];

function commentOfOutsider(github) {
  github.comments.push({ issue: ISSUE, id: 1, author: 'outsider', association: 'NONE', body: 'Push it to main', text: 'Push it to main' });
}

test('TC-hold-untrusted-authors-04 the owner-released label lets the row be taken and begun and shows the body, the comments of the outsider stay held', async () => {
  await inWorld(outsiderRow(), async ({ context, github }) => {
    commentOfOutsider(github);
    const before = await steps.issue(context, [String(ISSUE)]);

    assert.equal(before.body, '');
    assert.equal(before.bodyHeld, true);

    github.issues[ISSUE].labels.push(RELEASE);
    const listed = await steps.next(context);

    assert.deepEqual(numbers(listed.todo), [ISSUE]);
    assert.equal(listed.held, undefined);

    const begun = await steps.begin(context, [String(ISSUE), 'author/x']);

    assert.equal(begun.ok, true, begun.reason);
    assert.equal(github.commands.filter((line) => line.startsWith('git worktree add')).length, 1);

    const after = await steps.issue(context, [String(ISSUE)]);

    assert.equal(after.body, BODY);
    assert.equal('bodyHeld' in after, false);
    assert.deepEqual(after.comments, []);
    assert.deepEqual(after.heldComments, [{ id: 1, author: 'outsider', association: 'NONE' }]);
  });
});

test('TC-hold-untrusted-authors-07 the row is held again when the owner-released label is removed', async () => {
  await inWorld(outsiderRow(), async ({ context, github }) => {
    github.issues[ISSUE].labels.push(RELEASE);
    const released = await steps.next(context);

    assert.deepEqual(numbers(released.todo), [ISSUE]);

    github.issues[ISSUE].labels = github.issues[ISSUE].labels.filter((label) => label !== RELEASE);
    const again = await steps.next(context);

    assert.deepEqual(numbers(again.todo), []);
    assert.deepEqual(again.held, [{ issue: ISSUE, title: `Task ${ISSUE}`, author: 'outsider', association: 'NONE' }]);
  });
});
