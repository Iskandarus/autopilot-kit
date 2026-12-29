import { hosted, task } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const CARD = 'projectItems.nodes.0';
const LOST = [['the status', `${CARD}.status`], ['the card', CARD]];
const cardRead = (number) => `gh api graphql -F query=@- -F owner=owner -F name=repo -F number=${number}`;
const cardReads = ({ commands }) => commands.filter((line) => line.startsWith('gh api graphql -F'));

for (const [what, path] of LOST) {
  for (const status of ['In progress', 'Waiting for owner', 'Blocked', 'Done']) {
    test(`a row in ${status} is not taken when the batch came back without ${what} of it`, async () => {
      const { github, writes, hostTasks } = await hosted({ issues: { 600: task(status, { nulled: [path] }), 601: task('Todo') } });

      const answer = await hostTasks();

      assert.deepEqual(answer, { ok: true, takeable: [601], freed: [], waiting: [], nextUntil: null, warnings: [] });
      assert.deepEqual(cardReads(github), [cardRead(600)]);
      assert.deepEqual(writes(), []);
    });
  }

  test(`a Todo row is taken by the read of its own when the batch came back without ${what} of it`, async () => {
    const { hostTasks } = await hosted({ issues: { 600: task('Todo', { nulled: [path] }) } });

    const answer = await hostTasks();

    assert.deepEqual([answer.takeable, answer.warnings], [[600], []]);
  });

  test(`a row is named in one warning when neither the batch nor the read of its own answers ${what} of it`, async () => {
    const { hostTasks } = await hosted({ issues: { 600: task('Todo', { nulled: [path] }), 601: task('Todo') }, failing: [cardRead(600)] });

    const answer = await hostTasks();

    assert.deepEqual([answer.ok, answer.takeable, answer.waiting], [true, [601], []]);
    assert.deepEqual(answer.warnings, ['issue 600 is not counted as a task that can be taken: its card could not be read']);
  });
}

test('a whole own card counts from the batch that lost the card of another project beside it, and no read of the row alone is sent', async () => {
  const beside = (status) => task(status, { nulled: [CARD] });
  const issues = { 600: beside('Todo'), 601: beside('In progress'), 602: beside('Ready for test') };
  const foreignCards = Object.fromEntries(Object.keys(issues).map((number) => [number, [{ project: 7, status: 'Done' }]]));
  const { github, hostTasks } = await hosted({ issues, foreignCards, failing: Object.keys(issues).map(cardRead) });

  const answer = await hostTasks();

  assert.deepEqual(answer, { ok: true, takeable: [600], freed: [], waiting: [], nextUntil: null, warnings: [] });
  assert.deepEqual(cardReads(github), []);
});

test('a card that has no status counts as one in Todo, read whole or on its own', async () => {
  const whole = await hosted({ issues: { 600: task('') } });
  const partial = await hosted({ issues: { 600: task(''), 601: task('Done', { nulled: ['labels'] }) } });

  assert.deepEqual((await whole.hostTasks()).takeable, [600]);
  assert.deepEqual(cardReads(whole.github), []);
  assert.deepEqual((await partial.hostTasks()).takeable, [600]);
});
