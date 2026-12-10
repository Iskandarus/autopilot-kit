import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { NORMAL } from '../support/rate-limit.mjs';
import { mainFolder } from '../support/sandbox.mjs';

const ISSUE = 7601;

test('TC-gh-burst-retry-02 a step whose board read stays refused says the call was tried 3 times', async () => {
  fakeGitHub({ board: { [ISSUE]: 'In test' }, issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, itemListRefusal: 'GraphQL: API rate limit already exceeded', rateLimit: NORMAL });
  const folder = mainFolder();
  const result = await steps['test-take']({ ...folder, stateDir: join(folder.root, '.autopilot') }, ['desktop']);

  assert.equal(result.ok, false);
  assert.match(result.reason, /^The board is not readable: .*failed \(tried 3 times\)/);
});
