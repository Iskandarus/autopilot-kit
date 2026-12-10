import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { at, headOf, testerRepos, writeEvents } from '../../testing/support.mjs';

const LEFT = 8601;

let service = null;

afterEach(async () => {
  await service?.close();
  service = null;
});

test('TC-batched-next-read-09 a card the testers move back to Ready for test is read again, so next answers its new status', async () => {
  const repos = testerRepos([LEFT]);
  writeEvents(repos, { ts: at('07:00'), event: 'test_take', issue: LEFT, group: 'mobile', head: headOf(repos, LEFT) });
  const journal = [];
  service = await fakeService({ journal, rows: [{ issue: LEFT, title: `Task ${LEFT}`, status: 'test' }] });
  const github = fakeGitHub({ journal, realGit: true, issues: { [LEFT]: { state: 'OPEN', labels: [], body: '## Files / modules\n\n- `app/lib/task_8601.dart`\n' } }, board: { [LEFT]: 'In test' }, agents: { [LEFT]: 'qa-mobile' }, testOn: { [LEFT]: 'Mobile' } });
  const context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: connect({ url: service.url, token: service.token }) };

  const lists = await steps.next(context);

  assert.deepEqual(lists.requeued, [{ issue: LEFT, status: 'readytest', testOn: 'Mobile' }]);
  assert.deepEqual(lists.inFlight, [{ issue: LEFT, title: `Task ${LEFT}`, status: 'Ready for test' }]);
  assert.deepEqual(journal.filter((line) => line.startsWith('row ')), [`row ${LEFT} readytest`]);
  assert.equal(github.rowsReads, 2);
});
