import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { heldFile } from '../../../parallel/fields/held-values.mjs';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const ISSUE = 7601;
const OLD_AGENTS = ['flutter', 'supabase', 'ops', 'design', 'docs', 'test-designer', 'fixer'];

let service;
let github;
let context;

async function arrange(options, rows = []) {
  service = await fakeService({ rows });
  github = fakeGitHub(options);
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
}

afterEach(() => service.close());

test('TC-ready-for-test-status-04 start adds the qa options to the existing Agent field, every card keeps its value and agent N qa-desktop works', async () => {
  await arrange({ board: { 1: 'Todo', 2: 'Todo', 3: 'Todo' }, agents: { 1: 'flutter', 2: 'docs' }, agentOptions: OLD_AGENTS });

  const result = await steps.start(context);

  assert.deepEqual(github.options.agent, [...OLD_AGENTS, 'qa-desktop', 'qa-mobile', 'qa-both']);
  assert.deepEqual(Object.fromEntries(github.agents), { 1: 'flutter', 2: 'docs' });
  assert.ok(result.warnings.includes('Added options of the project field Agent: qa-desktop, qa-mobile, qa-both.'));
  assert.equal(existsSync(heldFile(context.root, 'Agent')), false);

  const set = await steps.agent(context, ['3', 'qa-desktop']);

  assert.deepEqual(set, { ok: true, agent: 'qa-desktop' });
  assert.equal(github.agents.get(3), 'qa-desktop');
});

test('TC-ready-for-test-status-04 a qa option clears on Cancelled like every other Agent value', async () => {
  await arrange({ board: { [ISSUE]: 'Ready for test' }, agents: { [ISSUE]: 'qa-both' } });

  await steps.status(context, [String(ISSUE), 'cancelled']);

  assert.equal(github.agents.get(ISSUE), undefined);
});

test('TC-ready-for-test-status-05 an Agent field with every option is not rewritten by two starts and no warning says it was added', async () => {
  await arrange({ board: { 1: 'Todo' }, agents: { 1: 'docs' } });

  const first = await steps.start(context);
  const second = await steps.start(context);

  assert.deepEqual(github.rewrites, []);
  assert.deepEqual([...first.warnings, ...second.warnings].filter((warning) => /Agent|added/i.test(warning)), []);
  assert.equal(github.agents.get(1), 'docs');
});
