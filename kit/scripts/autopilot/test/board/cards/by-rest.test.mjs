import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { ISSUE, PR, cardWorld, oldWayCommands } from './support.mjs';

const worlds = [];

afterEach(async () => {
  for (const world of worlds.splice(0)) await world.close();
});

const made = async (options) => {
  const world = await cardWorld(options);
  worlds.push(world);
  return world;
};

const ASK = [String(ISSUE), 'Which name?', 'First (recommended)'];

const EXAMPLES = [
  { name: 'begin 7012 ops/demo from Todo', from: { board: 'Todo', worktree: false }, run: ({ context }) => steps.begin(context, [String(ISSUE), 'ops/demo']), to: { column: 'In progress', agent: 'ops', testOn: null, row: 'progress' } },
  { name: 'status 7012 review', from: { board: 'In progress' }, run: ({ context }) => steps.status(context, [String(ISSUE), 'review']), to: { column: 'In review', agent: 'flutter', testOn: null, row: 'review' } },
  { name: 'status 7012 readytest --test-on Mobile', from: {}, run: ({ context }) => steps.status(context, [String(ISSUE), 'readytest', '--test-on', 'Mobile']), to: { column: 'Ready for test', agent: null, testOn: 'Mobile', row: 'readytest' } },
  { name: 'status 7012 cancelled', from: {}, run: ({ context }) => steps.status(context, [String(ISSUE), 'cancelled']), to: { column: 'Cancelled', agent: null, testOn: null, row: 'cancelled' } },
  { name: 'agent 7012 ops', from: {}, run: ({ context }) => steps.agent(context, [String(ISSUE), 'ops']), to: { column: 'In review', agent: 'ops', testOn: null, row: 'review' } },
  { name: 'agent 7012 none', from: {}, run: ({ context }) => steps.agent(context, [String(ISSUE), 'none']), to: { column: 'In review', agent: null, testOn: null, row: 'review' } },
  { name: 'test-on 7012 Desktop, then test-on 7012', from: {}, run: async ({ context }) => [await steps['test-on'](context, [String(ISSUE), 'Desktop']), await steps['test-on'](context, [String(ISSUE)])], answers: [{ ok: true, testOn: 'Desktop' }, { ok: true, testOn: 'Desktop' }], to: { column: 'In review', agent: 'flutter', testOn: 'Desktop', row: 'review' } },
  { name: 'ask 7012', from: {}, run: ({ context }) => steps.ask(context, ASK), to: { column: 'Waiting for owner', agent: 'flutter', testOn: null, row: 'owner' } },
  { name: 'answered 7012 after ask', from: {}, run: async ({ context }) => [await steps.ask(context, ASK), await steps.answered(context, [String(ISSUE), 'First'])], to: { column: 'Todo', agent: 'flutter', testOn: null, row: 'todo' } },
  { name: 'reopen 7012 "bug"', from: {}, run: ({ context }) => steps.reopen(context, [String(ISSUE), 'bug']), reads: 'the testers read the card with the GraphQL query and go on when it is refused', to: { column: 'Todo', agent: null, testOn: null, row: 'todo' } },
];

for (const example of EXAMPLES) {
  test(`TC-card-catches-up-07 ${example.name} answers and moves the card as without a limit while GraphQL is refused`, async () => {
    const free = await made(example.from);
    const expected = await example.run(free);
    const limited = await made({ ...example.from, limitOut: true });

    const answer = await example.run(limited);

    assert.deepEqual(JSON.parse(JSON.stringify(answer), (key, value) => (key === 'path' ? undefined : value)), JSON.parse(JSON.stringify(expected), (key, value) => (key === 'path' ? undefined : value)));
    if (example.answers) assert.deepEqual(answer, example.answers);
    assert.deepEqual(limited.state(), example.to);
    assert.deepEqual(free.state(), example.to);
    assert.deepEqual(oldWayCommands(limited.github).filter((line) => !example.reads || !line.includes('query=@-')), []);
  });
}

test('TC-card-catches-up-07 a send_back event and next put the card in Todo, fail nothing and acknowledge the event while GraphQL is refused', async () => {
  const world = await made({ limitOut: true });
  const event = world.service.addEvent('send_back', { issue: ISSUE, pr: PR, data: { text: 'Rename the button.' } });

  const result = await steps.next(world.context);

  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.reopened.map((row) => row.issue), [ISSUE]);
  assert.equal(event.acked, true);
  assert.deepEqual(world.state(), { column: 'Todo', agent: 'flutter', testOn: null, row: 'todo' });
});

test('TC-card-catches-up-08 status readytest --test-on Mobile sends the issue read, three reads and three PATCHes, and touches no other card', async () => {
  const world = await made({ alsoOnBoard: { 70120: 'Todo', 7013: 'Todo' }, issues: { 7013: { state: 'OPEN', labels: [], title: 'After 7012' } } });
  world.github.extraItems.push({ number: ISSUE, repository: 'other/repo', title: 'Another repository' });
  const base = 'users/example-owner/projectsV2/1';

  const result = await steps.status(world.context, [String(ISSUE), 'readytest', '--test-on', 'Mobile']);

  assert.equal(result.ok, true);
  assert.deepEqual(world.github.commands.filter((line) => line.startsWith('gh ')), [
    `gh api repos/{owner}/{repo}/issues/${ISSUE}`,
    `gh api --method GET ${base}/fields -F per_page=100`,
    `gh api --method GET ${base}/items -F q=${ISSUE} -F per_page=100`,
    `gh api --method GET ${base}/items/${500000 + ISSUE} -F fields=101`,
    `gh api --method PATCH ${base}/items/${500000 + ISSUE} --input -`,
    `gh api --method PATCH ${base}/items/${500000 + ISSUE} --input -`,
    `gh api --method PATCH ${base}/items/${500000 + ISSUE} --input -`,
  ]);
  assert.deepEqual(world.github.restCalls.filter(({ line }) => line.includes('--method PATCH')).map(({ input }) => JSON.parse(input)), [
    { fields: [{ id: 101, value: 'OPTION Ready for test' }] },
    { fields: [{ id: 201, value: null }] },
    { fields: [{ id: 103, value: 'TEST-ON Mobile' }] },
  ]);
  assert.deepEqual([world.github.board.get(70120), world.github.board.get(7013)], ['Todo', 'Todo']);
  assert.deepEqual(world.journal.filter((line) => /^(board|agent|test on) \d+/.test(line)), [`board ${ISSUE} Ready for test`, `agent ${ISSUE} cleared`, `test on ${ISSUE} Mobile`]);
});
