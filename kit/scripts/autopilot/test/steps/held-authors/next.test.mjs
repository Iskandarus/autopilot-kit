import { numbers, inWorld, row } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../skill.mjs';

const OUTSIDE = [8101, 8102, 8103, 8104, 8105];

test('TC-hold-untrusted-authors-01 next holds the Todo rows of an outsider before the Todo cut and begin refuses one, making nothing', async () => {
  const rows = [...OUTSIDE.map((issue) => row(issue, 'todo', 'outsider', 'NONE')), row(8106, 'todo', 'the-owner', 'OWNER'), row(8107, 'progress', 'outsider', 'NONE')];

  await inWorld(rows, async ({ context, github, journal }) => {
    const listed = await steps.next(context);

    assert.deepEqual(numbers(listed.todo), [8106]);
    assert.deepEqual(listed.held, OUTSIDE.map((issue) => ({ issue, title: `Task ${issue}`, author: 'outsider', association: 'NONE' })));
    assert.deepEqual(numbers(listed.inFlight), [8107]);
    assert.equal(listed.places.held, 1);

    const begun = await steps.begin(context, ['8101', 'author/x']);

    assert.equal(begun.ok, false);
    assert.match(begun.reason, /outsider/);
    assert.match(begun.reason, /owner-released/);
    assert.deepEqual(github.commands.filter((line) => line.startsWith('git worktree add')), []);
    assert.equal(github.board.get(8101), 'Todo');
    assert.deepEqual(github.comments.filter((comment) => comment.issue === 8101), []);
    assert.deepEqual(journal.filter((line) => line === 'comment 8101' || line.startsWith('board 8101')), []);

    const beganHere = await steps.begin(context, ['8101', 'author/x', '--here']);

    assert.equal(beganHere.ok, false);
    assert.match(beganHere.reason, /outsider/);
    assert.match(beganHere.reason, /owner-released/);
    assert.deepEqual(github.commands.filter((line) => line.startsWith('git worktree add')), []);
    assert.equal(github.board.get(8101), 'Todo');
  });
});

const AUTHORS = [
  { author: 'teammate', association: 'OWNER', trusted: true },
  { author: 'teammate', association: 'MEMBER', trusted: true },
  { author: 'teammate', association: 'COLLABORATOR', trusted: true },
  { author: 'the-owner', association: 'NONE', trusted: true },
  { author: 'The-Owner', association: 'NONE', trusted: true },
  { author: 'outsider', association: 'CONTRIBUTOR', trusted: false },
  { author: 'outsider', association: 'FIRST_TIME_CONTRIBUTOR', trusted: false },
  { author: 'outsider', association: 'FIRST_TIMER', trusted: false },
  { author: 'outsider', association: 'MANNEQUIN', trusted: false },
  { author: 'outsider', association: 'NONE', trusted: false },
  { author: 'dependabot[bot]', association: 'NONE', trusted: false },
  { author: null, association: null, trusted: false },
];

for (const read of ['the batched GraphQL read', 'the REST read of each issue']) {
  for (const { author, association, trusted } of AUTHORS) {
    test(`TC-hold-untrusted-authors-02 a Todo row by ${author} with ${association} is ${trusted ? 'taken' : 'held'} through ${read}`, async () => {
      const refused = read.startsWith('the REST');
      const github = refused ? { rowsReadRefusal: 'gh: GraphQL refused by the test' } : {};

      await inWorld([row(8201, 'todo', author, association)], async ({ context, github: model }) => {
        const listed = await steps.next(context);

        assert.equal(model.rowsReads, refused ? 0 : 1);
        assert.deepEqual(numbers(listed.todo), trusted ? [8201] : []);
        assert.deepEqual(listed.held, trusted ? undefined : [{ issue: 8201, title: 'Task 8201', author, association }]);
      }, github);
    });
  }
}

test('TC-hold-untrusted-authors-03 a signed-in account that cannot be read trusts by association alone and says so in warning', async () => {
  const rows = [row(8301, 'todo', 'the-owner', 'NONE'), row(8302, 'todo', 'teammate', 'MEMBER')];

  await inWorld(rows, async ({ context }) => {
    const listed = await steps.next(context);

    assert.deepEqual(numbers(listed.held), [8301]);
    assert.deepEqual(numbers(listed.todo), [8302]);
    assert.match(listed.warning, /signed-in account/);
    assert.match(listed.warning, /HTTP 401/);
  }, { restFailures: { 'gh api user': ['gh: Bad credentials (HTTP 401)'] } });
});
