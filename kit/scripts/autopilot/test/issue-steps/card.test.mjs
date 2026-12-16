import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const ISSUE = 7012;
const PLAIN = { ok: true, number: ISSUE, title: 'Pause an upload', state: 'open', labels: ['reopened'], author: 'the-owner', association: 'OWNER', trusted: true, body: 'Goal: pause', comments: [], heldComments: [] };

function arrange({ board = { [ISSUE]: 'In progress' }, ...options } = {}) {
  const github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', title: 'Pause an upload', labels: ['reopened'], body: 'Goal: pause' } }, board, ...options });
  github.limitOut = true;
  return { github, context: mainFolder() };
}

const graphqlCommands = (github) => github.commands.filter((line) => line.startsWith('gh api graphql') || line.startsWith('gh project '));
const withoutCard = ({ card, ...answer }) => answer;

function assertNoGraphql(github) {
  assert.deepEqual(graphqlCommands(github), []);
  assert.equal(github.graphqlCardReads, 0);
  assert.equal(github.itemLists, 0);
}

test('TC-issue-card-01 issue --card adds the column, Agent and Test on read by the fields, the search and the item', async () => {
  const { github, context } = arrange({ agents: { [ISSUE]: 'core' }, testOn: { [ISSUE]: 'Mobile' } });

  const result = await steps.issue(context, [String(ISSUE), '--card']);

  assert.deepEqual(result.card, { column: 'In progress', agent: 'core', testOn: 'Mobile' });
  assert.deepEqual(withoutCard(result), PLAIN);
  const lines = github.restCalls.map(({ line }) => line);
  assert.equal(lines.filter((line) => line.includes('/fields')).length, 1);
  assert.equal(lines.filter((line) => /projectsV2\/1\/items -F/.test(line) && line.includes(`q=${ISSUE}`)).length, 1);
  assert.equal(lines.filter((line) => /projectsV2\/1\/items\/\d+ /.test(line)).length, 1);
  assertNoGraphql(github);
});

test('TC-issue-card-02 a card with no Agent and no Test on answers null for both', async () => {
  const { github, context } = arrange();

  const result = await steps.issue(context, [String(ISSUE), '--card']);

  assert.deepEqual(result.card, { column: 'In progress', agent: null, testOn: null });
  assertNoGraphql(github);
});

test('TC-issue-card-03 a board without the field Test on answers no testOn key and still reads the Agent', async () => {
  const { github, context } = arrange({ agents: { [ISSUE]: 'core' }, testOnField: false });

  const result = await steps.issue(context, [String(ISSUE), '--card']);

  assert.deepEqual(result.card, { column: 'In progress', agent: 'core' });
  assert.equal('testOn' in result.card, false);
  assertNoGraphql(github);
});

for (const [name, setup] of [['has no card', () => {}], ['has an archived card', (github) => github.archived.add(ISSUE)]]) {
  test(`TC-issue-card-04 an issue that ${name} answers card null and every issue field as without the flag`, async () => {
    const { github, context } = arrange({ board: {} });
    setup(github);
    if (name !== 'has no card') github.board.set(ISSUE, 'Done');

    const result = await steps.issue(context, [String(ISSUE), '--card']);

    assert.equal(result.card, null);
    assert.deepEqual(withoutCard(result), PLAIN);
    assertNoGraphql(github);
  });
}

const refusals = {
  'the item read answers 403': (github) => {
    github.restFailures = new Proxy({}, { get: (_, line) => (/projectsV2\/1\/items\/\d+ /.test(line) ? Array(5).fill('gh: Forbidden (HTTP 403)') : undefined) });
  },
  'neither the user nor the organization project answers': (github) => {
    github.projectsOn = null;
  },
};

for (const [name, setup] of Object.entries(refusals)) {
  test(`TC-issue-card-05 when ${name} the issue fields stay and card is ok false with a reason`, async () => {
    const { github, context } = arrange({ agents: { [ISSUE]: 'core' } });
    setup(github);

    const result = await steps.issue(context, [String(ISSUE), '--card']);

    assert.equal(result.ok, true);
    assert.deepEqual(withoutCard(result), PLAIN);
    assert.equal(result.card.ok, false);
    assert.match(result.card.reason, name.includes('403') ? /HTTP 403/ : /project/);
    assertNoGraphql(github);
  });
}

test('TC-issue-card-06 issue with no flag answers as before: no card key and only the issue read and the comments page', async () => {
  const { github, context } = arrange({ agents: { [ISSUE]: 'core' } });

  const result = await steps.issue(context, [String(ISSUE)]);

  assert.deepEqual(result, PLAIN);
  assert.equal('card' in result, false);
  assert.deepEqual(github.commands, [`gh api repos/{owner}/{repo}/issues/${ISSUE}`, `gh api --method GET repos/{owner}/{repo}/issues/${ISSUE}/comments -F per_page=100 -F page=1`]);
  assertNoGraphql(github);
});

test('TC-issue-card-06 an unknown flag is refused with the usage and makes no call', async () => {
  const { github, context } = arrange();

  const result = await steps.issue(context, [String(ISSUE), '--cards']);

  assert.equal(result.ok, false);
  assert.match(result.reason, /issue <issue> \[--card\]/);
  assert.deepEqual(github.restCalls, []);
});
