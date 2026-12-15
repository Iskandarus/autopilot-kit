import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { RESET_LOCAL, SPENT } from '../support/rate-limit.mjs';
import { at, branchOf, eventsOf, headOf, testerRepos, writeEvents } from './support.mjs';

const BOTH = ['desktop', 'mobile'];
const PROJECT = 'users/example-owner/projectsV2/1';
const REST_REFUSED = 'gh: API rate limit exceeded for user ID 1. (HTTP 403)';

let repos;
let service;
let github;
let context;

async function arrange(issues, { rows, board, testOn = {}, agents = {}, needs = BOTH, withService = true, model = {}, ...options }) {
  repos = testerRepos(issues);
  writeEvents(repos, ...issues.map((issue) => ({ ts: at('10'), event: 'test_queue', issue, needs })));
  service = await fakeService({ rows });
  github = fakeGitHub({ realGit: true, board, testOn, agents, pulls: { 55: { branch: branchOf(issues[0]), closes: [issues[0]] } }, ...options });
  Object.assign(github, model);
  context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), ...(withService ? { service: service.client() } : {}) };
}

afterEach(async () => {
  await service?.close();
});

const take = (group) => steps['test-take'](context, [group]);
const done = (group, issue, result) => steps['test-done'](context, [group, String(issue), result]);
const ghCommands = () => github.commands.filter((line) => line.startsWith('gh '));
const graphqlCommands = () => ghCommands().filter((line) => line.startsWith('gh project ') || line.startsWith('gh api graphql'));
const cardOf = (issue) => ({ status: github.board.get(issue), agent: github.agents.get(issue) ?? null, testOn: github.testOn.get(issue) ?? null });

test('TC-tester-reads-by-rest-01 the testers take, finish and reopen a task while every GraphQL call is refused', async () => {
  await arrange([7405], { rows: [{ issue: 7405, title: 'Task 7405', status: 'readytest' }], board: { 7405: 'Ready for test' }, testOn: { 7405: 'Both' }, model: { limitOut: true } });

  const desktop = await take('desktop');

  assert.deepEqual(desktop, { ok: true, issue: 7405, head: headOf(repos, 7405) });
  assert.deepEqual(cardOf(7405), { status: 'In test', agent: 'qa-desktop', testOn: 'Both' });

  assert.equal((await done('desktop', 7405, 'pass')).ok, true);
  assert.deepEqual(cardOf(7405), { status: 'Ready for test', agent: null, testOn: 'Mobile' });

  assert.equal((await take('mobile')).issue, 7405);
  assert.deepEqual(cardOf(7405), { status: 'In test', agent: 'qa-mobile', testOn: 'Mobile' });

  assert.equal((await done('mobile', 7405, 'fail')).ok, true);
  const reopened = await steps.reopen(context, ['7405', 'The list does not scroll.']);

  assert.equal(reopened.ok, true);
  assert.deepEqual(cardOf(7405), { status: 'Todo', agent: null, testOn: 'Both' });
  assert.deepEqual(graphqlCommands(), []);
});

test('TC-tester-reads-by-rest-02 test-take reads the fields once and each card of a row in Ready for test or In test by one search and one read', async () => {
  const rows = [{ issue: 7401, status: 'readytest' }, { issue: 7402, status: 'test' }, { issue: 7403, status: 'todo' }];
  await arrange([7401, 7402, 7403], { rows, board: { 7401: 'Ready for test', 7402: 'In review', 7403: 'Todo' }, testOn: { 7401: 'Mobile' } });
  const before = Object.fromEntries([7401, 7402, 7403].map((issue) => [issue, cardOf(issue)]));

  const taken = await take('desktop');

  assert.deepEqual(taken, { ok: true, taken: null });
  assert.deepEqual(Object.fromEntries([7401, 7402, 7403].map((issue) => [issue, cardOf(issue)])), before);
  const lines = ghCommands();
  assert.equal(lines.length, 5);
  assert.equal(lines[0], `gh api --method GET ${PROJECT}/fields -F per_page=100`);
  for (const [index, issue] of [[1, 7401], [3, 7402]]) {
    assert.equal(lines[index], `gh api --method GET ${PROJECT}/items -F q=${issue} -F per_page=100`);
    assert.match(lines[index + 1], new RegExp(`^gh api --method GET ${PROJECT}/items/${500000 + issue} -F fields=101,\\d+,103$`));
  }
  assert.equal(lines.some((line) => line.includes('7403')), false);
});

const unreadable = [
  ['the search leaves the card out and GraphQL is spent', { model: { limitOut: true }, rateLimit: SPENT }, (world) => world.searchOmits.add(7405), new RegExp(`GraphQL limit is spent.*${RESET_LOCAL}`)],
  ['every REST call is refused', { model: { restRefusal: REST_REFUSED } }, () => {}, /tried 3 times/],
];

const ofStep = [['test-take', () => take('desktop')], ['test-done', () => done('desktop', 7405, 'pass')]];

for (const [name, options, shape, wanted] of unreadable) {
  for (const [step, run] of ofStep) {
    test(`TC-tester-reads-by-rest-03 ${step} ends with the board not readable and changes nothing when ${name}`, async () => {
      await arrange([7405], { rows: [{ issue: 7405, status: 'test' }], board: { 7405: 'In test' }, testOn: { 7405: 'Both' }, agents: { 7405: 'qa-desktop' }, ...options });
      shape(github);
      const eventsBefore = eventsOf(repos);
      const cardBefore = cardOf(7405);

      const result = await run();

      assert.equal(result.ok, false, JSON.stringify(result));
      assert.match(result.reason, /^The board is not readable: /);
      assert.match(result.reason, wanted);
      assert.deepEqual(cardOf(7405), cardBefore);
      assert.deepEqual(eventsOf(repos), eventsBefore);
    });
  }
}

const reachable = [
  ['REST does not show the card', {}, (world) => world.searchOmits.add(7405)],
  ['the roadmap cannot be read', {}, () => service.state.unanswered.add('GET /api/roadmap')],
  ['the context has no service', { withService: false }, () => {}],
];

for (const [name, options, shape] of reachable) {
  test(`TC-tester-reads-by-rest-04 test-take hands out the card by GraphQL when ${name}`, async () => {
    await arrange([7405], { rows: [{ issue: 7405, status: 'readytest' }], board: { 7405: 'Ready for test' }, testOn: { 7405: 'Desktop' }, needs: ['desktop'], ...options });
    shape(github);

    const taken = await take('desktop');

    assert.equal(taken.issue, 7405);
    assert.deepEqual(cardOf(7405), { status: 'In test', agent: 'qa-desktop', testOn: 'Desktop' });
  });
}
