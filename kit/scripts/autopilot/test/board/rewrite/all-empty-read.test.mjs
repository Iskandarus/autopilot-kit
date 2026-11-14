import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { AGENTS, STATUSES, arrange, closeService, heldGone } from './arrange.mjs';

const itemLists = (github) => github.commands.filter((line) => line.startsWith('gh project item-list')).length;
const rewritten = (github) => github.rewrites.map((rewrite) => rewrite.field);

afterEach(() => closeService());

for (const [field, valuesOf, expected] of [['Status', (github) => github.board, STATUSES], ['Agent', (github) => github.agents, AGENTS]]) {
  test(`TC-ready-for-test-status-08 a read of no value of ${field} while the item list shows values rewrites nothing and writes no file`, async () => {
    const { github, context } = await arrange(field);
    github.readShowsNoValues = true;

    const result = await steps.start(context);

    assert.deepEqual(github.rewrites, []);
    assert.equal(heldGone(context, field), true);
    assert.equal(itemLists(github), 1);
    assert.equal(result.valuesLeft, undefined);
    assert.ok(result.warnings.some((warning) => warning.includes(`The project field ${field} is left as it is`) && warning.includes('no value')));
    assert.deepEqual(Object.fromEntries(valuesOf(github)), Object.fromEntries(Object.entries(expected).map(([number, name]) => [Number(number), name])));
  });
}

test('TC-ready-for-test-status-08 an item list that fails after a read of no value stops the rewrite', async () => {
  const { github, context } = await arrange('Status');
  github.readShowsNoValues = true;
  github.failing.add('gh project item-list');

  const result = await steps.start(context);

  assert.deepEqual(github.rewrites, []);
  assert.equal(heldGone(context, 'Status'), true);
  assert.equal(result.ok, false);
  assert.ok(result.warnings.some((warning) => warning.includes('gh project item-list')));
});

const EMPTY_BOARDS = [
  ['an empty project', 'Status', {}, {}],
  ['cards with no status', 'Status', { 1: '', 2: '' }, {}],
  ['cards with statuses and no Agent', 'Agent', STATUSES, {}],
];

for (const [name, field, board, agents] of EMPTY_BOARDS) {
  test(`TC-ready-for-test-status-08 a read of no value and an item list of no value go on to the rewrite for ${name}`, async () => {
    const { github, context } = await arrange(field, { board, agents });

    await steps.start(context);

    assert.deepEqual(rewritten(github), [field]);
    assert.equal(itemLists(github), 1);
    assert.equal(heldGone(context, field), true);
  });
}
