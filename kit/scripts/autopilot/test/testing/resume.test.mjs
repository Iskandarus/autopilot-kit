import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { testersOfNext } from '../../parallel/testing/resume.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { at, headOf, patchIdAt, testerRepos, writeEvents } from './support.mjs';

const [LEFT, HALF, ALIVE] = [7406, 7407, 7408];
const BOTH = ['desktop', 'mobile'];

let repos;
let service;
let github;
let context;

const take = (issue, group, time) => ({ ts: at(time), event: 'test_take', issue, group, head: headOf(repos, issue) });

async function arrange(rowStatus = 'test') {
  repos = testerRepos([LEFT, HALF, ALIVE]);
  const pass = { ts: at('07:30'), event: 'qa', issue: HALF, group: 'desktop', result: 'pass', head: headOf(repos, HALF), patchId: patchIdAt(repos, HALF, headOf(repos, HALF)) };
  writeEvents(
    repos,
    { ts: at('06:00'), event: 'test_queue', issue: HALF, needs: BOTH },
    { ts: at('06:00'), event: 'test_queue', issue: ALIVE, needs: ['desktop'] },
    take(LEFT, 'mobile', '07:00'),
    take(HALF, 'desktop', '07:00'),
    take(HALF, 'mobile', '07:00'),
    pass,
    take(ALIVE, 'desktop', '09:00'),
  );
  service = await fakeService({ rows: [LEFT, HALF, ALIVE].map((issue) => ({ issue, title: `Task ${issue}`, status: rowStatus })) });
  github = fakeGitHub({
    realGit: true,
    board: { [LEFT]: 'In test', [HALF]: 'In test', [ALIVE]: 'In test' },
    agents: { [LEFT]: 'qa-mobile', [HALF]: 'qa-both', [ALIVE]: 'qa-desktop' },
    testOn: { [LEFT]: 'Mobile', [HALF]: 'Both', [ALIVE]: 'Desktop' },
  });
  context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: connect({ url: service.url, token: service.token }) };
}

afterEach(async () => {
  await service?.close();
});

test('TC-testers-take-tasks-06 a card a tester of an earlier session left in In test goes back to Ready for test with what is left', async () => {
  await arrange();

  const lists = await steps.next(context);

  assert.equal(github.board.get(LEFT), 'Ready for test');
  assert.equal(github.agents.has(LEFT), false);
  assert.equal(github.testOn.get(LEFT), 'Mobile');
  assert.deepEqual(lists.requeued.map(({ issue, testOn }) => ({ issue, testOn })), [{ issue: LEFT, testOn: 'Mobile' }, { issue: HALF, testOn: 'Mobile' }]);
});

test('TC-testers-take-tasks-06 a card with a desktop verdict at its current head comes back with only Mobile left', async () => {
  await arrange();

  await steps.next(context);

  assert.equal(github.board.get(HALF), 'Ready for test');
  assert.equal(github.agents.has(HALF), false);
  assert.equal(github.testOn.get(HALF), 'Mobile');
});

test('TC-testers-take-tasks-06 a card whose test_take is newer than the session start is left alone', async () => {
  await arrange();

  await steps.next(context);

  assert.equal(github.board.get(ALIVE), 'In test');
  assert.equal(github.agents.get(ALIVE), 'qa-desktop');
  assert.equal(github.testOn.get(ALIVE), 'Desktop');
});

test('next reads no board for the testers when no roadmap row is in Ready for test or In test', async () => {
  await arrange('progress');

  const lists = await steps.next(context);

  assert.equal(lists.requeued, undefined);
  assert.equal(github.board.get(LEFT), 'In test');
  assert.equal(github.agents.get(LEFT), 'qa-mobile');
  github.commands.length = 0;
  assert.deepEqual(await testersOfNext(context, [LEFT, HALF, ALIVE].map((issue) => ({ issue, status: 'progress' }))), {});
  assert.deepEqual(github.commands.filter((line) => line.startsWith('gh ')), []);
});
