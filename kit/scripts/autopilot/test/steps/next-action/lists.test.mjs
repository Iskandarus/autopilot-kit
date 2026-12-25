import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { ACTIONS } from '../../../parallel/rows/action/names.mjs';
import { closeService, f20, runNext } from '../next-read/fixture.mjs';

const LISTS = ['reopened', 'todo', 'backlog', 'blocked', 'inFlight'];
const COMMENTS = 'gh api repos/{owner}/{repo}/issues/901/comments';

afterEach(() => closeService());

async function withFlow(flow, options = {}) {
  const { flow: usual, ...rest } = config();
  const previous = useConfig({ ...rest, flow: flow ?? usual });
  try {
    return await runNext({ ...f20(), ...options });
  } finally {
    useConfig(previous);
    await closeService();
  }
}

const rowsOf = (result) => LISTS.flatMap((list) => result[list]);
const withoutActions = (result) => ({ ...result, ...Object.fromEntries(LISTS.map((list) => [list, result[list].map(({ action, ...row }) => row)])) });

test('TC-next-action-05 with flow.next false and with no section the answer and the GitHub calls are the same and no row has an action', async () => {
  const off = await withFlow({ review: false, next: false });
  const unset = await withFlow(null);

  assert.deepEqual(off.result, unset.result);
  assert.deepEqual(off.calls, unset.calls);
  assert.equal(off.calls.length, 7);
  assert.equal(rowsOf(off.result).some((row) => 'action' in row), false);
});

test('TC-next-action-05 with it on only the actions and the reads of the blocked rows come in addition', async () => {
  const off = await withFlow(null);
  const on = await withFlow({ review: false, next: true });

  assert.deepEqual(withoutActions(on.result), off.result);
  assert.deepEqual(on.calls.slice(0, off.calls.length), off.calls);
  assert.deepEqual(on.calls.slice(off.calls.length), [8014, 8015].map((issue) => `gh api repos/{owner}/{repo}/issues/${issue}/dependencies/blocked_by`));
});

test('TC-next-action-05 with a row without Files / modules and a refused read of the comments of a pull request every row still has an action', async () => {
  const off = await withFlow(null);
  const { issues } = f20();
  issues[8002].body = '## Test cases\n\nNone\n';

  const { result } = await withFlow({ review: false, next: true }, { issues, pulls: { 901: { branch: 'flutter/pause', closes: [8010] } }, failing: [COMMENTS] });

  const actionOf = (number) => rowsOf(result).find(({ issue }) => issue === number).action;
  assert.equal(result.ok, off.result.ok);
  assert.deepEqual(rowsOf(result).map(({ issue }) => issue), rowsOf(off.result).map(({ issue }) => issue));
  assert.ok(rowsOf(result).every(({ action }) => ACTIONS.includes(action?.name) && action.reason.length > 0));
  assert.deepEqual(actionOf(8002), { name: 'lead', by: 'lead', reason: 'it has no Files / modules, so what it overlaps is not known' });
  assert.deepEqual(actionOf(8010), { name: 'lead', by: 'lead', reason: 'issue 8010 has no begin event in the run journals' });
});
