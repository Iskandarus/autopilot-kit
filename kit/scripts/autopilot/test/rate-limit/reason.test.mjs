import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { queue } from '../../parallel/rows/queue.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { NORMAL, RESET_LOCAL, SPENT } from '../support/rate-limit.mjs';
import { mainFolder } from '../support/sandbox.mjs';

const ISSUE = 7501;
const REFUSED = 'API rate limit exceeded';
const NAMED = new RegExp(`GraphQL limit is spent.*${RESET_LOCAL}`);

function arrange({ projectsOn = 'users', ...options }) {
  fakeGitHub({ board: { [ISSUE]: 'In test' }, issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, ...options }).projectsOn = projectsOn;
  const folder = mainFolder();
  return { ...folder, stateDir: join(folder.root, '.autopilot') };
}

const takeWith = (options) => steps['test-take'](arrange({ itemListRefusal: REFUSED, ...options }), ['desktop']);
const doneWith = (options) => steps['test-done'](arrange({ projectsOn: null, itemReadRefusal: REFUSED, agents: { [ISSUE]: 'qa-desktop' }, ...options }), ['desktop', String(ISSUE), 'pass']);
const nextWith = (options) => queue(arrange({ rowsReadRefusal: REFUSED, ...options }).root, [{ issue: ISSUE, title: 'Task', status: 'todo' }]).warning;

test('TC-rate-limit-step-05 test-take refused on the limit keeps the old text and names the spent limit with the reset', async () => {
  const result = await takeWith({ rateLimit: SPENT });

  assert.equal(result.ok, false);
  assert.match(result.reason, /^The board is not readable: /);
  assert.match(result.reason, NAMED);
});

test('TC-rate-limit-step-05 test-done and the warning of next get the same sentence', async () => {
  const done = await doneWith({ rateLimit: SPENT });

  assert.match(done.reason, /^The board is not readable: /);
  assert.match(done.reason, NAMED);
  assert.match(nextWith({ rateLimit: SPENT }), /^The project board is not readable/);
  assert.match(nextWith({ rateLimit: SPENT }), NAMED);
});

for (const [name, rateLimit] of [['points left', NORMAL], ['the lookup failing', { exit: 1, stderr: 'gh: down' }]]) {
  test(`TC-rate-limit-step-05 with ${name} the three reasons are the old text alone`, async () => {
    const take = await takeWith({ rateLimit });
    const done = await doneWith({ rateLimit });
    const warning = nextWith({ rateLimit });

    for (const text of [take.reason, done.reason, warning]) {
      assert.match(text, /not readable/);
      assert.doesNotMatch(text, /GraphQL limit/);
    }
  });
}
