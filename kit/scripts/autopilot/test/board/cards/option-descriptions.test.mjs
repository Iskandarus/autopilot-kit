import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { agentDescriptions, agentOptions, ensureAgentField } from '../../../parallel/agent.mjs';
import { TEST_ON_DESCRIPTIONS, TEST_ON_OPTIONS, ensureTestOnField } from '../../../parallel/fields/test-on.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const AGENT_OPTIONS = agentOptions();
const AGENT_DESCRIPTIONS = agentDescriptions();
const OLD_AGENTS = ['flutter', 'supabase', 'ops', 'design', 'docs', 'test-designer', 'fixer'];

let service;
let github;
let context;

async function arrange(options) {
  service = await fakeService({ rows: [] });
  github = fakeGitHub(options);
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
}

afterEach(() => service.close());

test('TC-pack-autopilot-steps-04 the qa options are added with their descriptions and an existing option keeps its own', async () => {
  await arrange({ board: { 1: 'Todo' }, agents: { 1: 'flutter' }, agentOptions: OLD_AGENTS });
  github.descriptions.agent = { flutter: 'Flutter work' };

  const result = ensureAgentField(context.root);

  assert.deepEqual(result.added, ['qa-desktop', 'qa-mobile', 'qa-both']);
  const sent = Object.fromEntries(github.rewrites[0].options.map(({ name, description }) => [name, description]));
  assert.equal(sent.flutter, 'Flutter work');
  for (const name of ['qa-desktop', 'qa-mobile', 'qa-both']) assert.equal(sent[name], AGENT_DESCRIPTIONS[name]);
  assert.equal(github.rewrites[0].options.some(({ name, description }) => name.startsWith('qa-') && description === ''), false);
});

test('TC-pack-autopilot-steps-04 an Agent field and a Test on field created from nothing carry the descriptions', async () => {
  await arrange({ agentField: false, testOnField: false });

  assert.equal(ensureAgentField(context.root).created, true);
  assert.equal(ensureTestOnField(context.root), true);

  const [agent, testOn] = github.created;
  assert.deepEqual(agent.options.map(({ name }) => name), AGENT_OPTIONS);
  assert.deepEqual(agent.options.map(({ description }) => description), AGENT_OPTIONS.map((name) => AGENT_DESCRIPTIONS[name]));
  assert.deepEqual(testOn.options.map(({ name }) => name), TEST_ON_OPTIONS);
  assert.deepEqual(testOn.options.map(({ description }) => description), TEST_ON_OPTIONS.map((name) => TEST_ON_DESCRIPTIONS[name]));
  for (const { description } of [...agent.options, ...testOn.options]) assert.notEqual(description, '');
});
