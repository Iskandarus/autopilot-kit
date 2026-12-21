import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const OLD_STATUSES = ['Backlog', 'Todo', 'In progress', 'In review', 'In test', 'Waiting for owner', 'Blocked', 'Done', 'Cancelled'];
const OLD_AGENTS = ['flutter', 'supabase', 'ops', 'design', 'docs', 'test-designer', 'fixer'];

const projectCalls = () => github.commands.filter((line) => /^gh (project|api graphql)/.test(line));

let service;
let github;
let context;

async function arrange(options, rows = []) {
  service = await fakeService({ rows });
  github = fakeGitHub(options);
  context = { ...mainFolder(), service: service.client() };
}

afterEach(() => service.close());

test('TC-ready-for-test-status-01 a board of 378 cards is rewritten, restored and verified in 38 GraphQL requests and 5 gh project commands besides the one item list of the start', async () => {
  const CARDS = 378;
  const AGENT_CARDS = 12;
  const numbers = Array.from({ length: CARDS }, (_, index) => index + 1);
  await arrange({
    board: Object.fromEntries(numbers.map((number) => [number, 'Done'])),
    agents: Object.fromEntries(numbers.slice(0, AGENT_CARDS).map((number) => [number, 'flutter'])),
    statusOptions: OLD_STATUSES,
    agentOptions: OLD_AGENTS,
    testOnField: false,
  });

  await steps.start(context);

  assert.equal([...github.board.values()].filter((status) => status === 'Done').length, CARDS);
  assert.equal(github.agents.size, AGENT_CARDS);
  assert.deepEqual(projectCalls().filter((line) => line.includes('item-edit')), []);
  assert.equal(projectCalls().filter((line) => line.includes('item-list')).length, 1);
  const graphqlCalls = projectCalls().filter((line) => line.startsWith('gh api graphql')).length;
  const commands = projectCalls().filter((line) => !line.startsWith('gh api graphql') && !line.includes('item-list')).length;
  assert.deepEqual({ graphqlCalls, commands }, { graphqlCalls: 38, commands: 5 });
});
