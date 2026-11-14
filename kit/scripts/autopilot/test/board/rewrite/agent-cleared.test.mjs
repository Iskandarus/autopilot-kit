import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { finishTask } from '../../../parallel/tasks.mjs';
import { steps } from '../../../skill.mjs';
import { apiBack, arrange, closeService, heldGone, heldNow } from './arrange.mjs';

const CLEARS = {
  'agent N none': (context) => steps.agent(context, ['3', 'none']),
  'status N cancelled': (context) => steps.status(context, ['3', 'cancelled']),
  Done: (context) => finishTask(context, 3),
};

afterEach(() => closeService());

for (const [name, clear] of Object.entries(CLEARS)) {
  test(`TC-ready-for-test-status-04 ${name} while Agent values wait takes the card out of the file, so the restore does not bring the old Agent back`, async () => {
    const { github, context } = await arrange('Agent');
    github.refuseRestoresFrom = 1;
    await steps.start(context);
    apiBack(github);

    await clear(context);

    assert.equal(heldNow(context, 'Agent')['ITEM-3'], undefined);
    assert.equal(Object.keys(heldNow(context, 'Agent')).length, 4);

    await steps.start(context);

    assert.equal(github.agents.get(3), undefined);
    assert.equal(github.agents.get(2), 'docs');
    assert.equal(heldGone(context, 'Agent'), true);
  });
}

test('TC-ready-for-test-status-04 clearing the last waiting card removes the file', async () => {
  const { github, context } = await arrange('Agent', { board: { 3: 'Todo' }, agents: { 3: 'ops' } });
  github.refuseRestoresFrom = 1;
  await steps.start(context);
  apiBack(github);

  await steps.agent(context, ['3', 'none']);

  assert.equal(heldGone(context, 'Agent'), true);
});
