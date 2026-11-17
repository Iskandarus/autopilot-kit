import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const ISSUE = 7401;
const PR = 7405;
const BRANCH = 'ops/demo-agent';
const MERGED = { ok: true, sha: 'abc1234', refusal: null, reason: null, trailer: false };

let journal;
let service;
let github;
let context;

async function arrange({ status = 'Todo', agent, ...options } = {}) {
  journal = [];
  service = await fakeService({ journal, rows: [{ issue: ISSUE, title: 'Demo', status: 'todo' }] });
  github = fakeGitHub({
    journal,
    issues: { [ISSUE]: { state: 'OPEN', labels: [] } },
    board: { [ISSUE]: status },
    agents: agent ? { [ISSUE]: agent } : {},
    pulls: { [PR]: { branch: BRANCH, closes: [ISSUE] } },
    ...options,
  });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
}

afterEach(() => service.close());

const agentOf = () => github.agents.get(ISSUE) ?? null;
const agentWrites = () => journal.filter((line) => line.startsWith('agent '));
const boardWrites = () => github.commands.filter((line) => /gh project (item-edit|item-add)/.test(line));
const fieldIdsWritten = () => github.commands.filter((line) => line.includes('item-edit')).map((line) => line.match(/--field-id (\S+)/)[1]);

test('TC-board-agent-field-01 begin sets Agent to the role of the branch prefix', async () => {
  await arrange();

  const result = await steps.begin(context, [String(ISSUE), BRANCH]);

  assert.equal(result.ok, true);
  assert.deepEqual(result.agent, { role: 'ops', ok: true });
  assert.equal(agentOf(), 'ops');
  assert.equal(github.board.get(ISSUE), 'In progress');
});

for (const role of ['flutter', 'supabase', 'design', 'docs']) {
  test(`TC-board-agent-field-01 begin sets Agent to ${role} for a ${role}/ branch`, async () => {
    await arrange();

    await steps.begin(context, [String(ISSUE), `${role}/demo-agent`]);

    assert.equal(agentOf(), role);
  });
}

test('TC-board-agent-field-01 begin leaves Agent unchanged for a prefix that is not an option', async () => {
  await arrange({ agent: 'fixer' });

  const result = await steps.begin(context, [String(ISSUE), 'hotfix/demo-agent']);

  assert.equal(result.ok, true);
  assert.equal(result.agent, undefined);
  assert.equal(agentOf(), 'fixer');
  assert.deepEqual(agentWrites(), []);
});

test('TC-board-agent-field-01 begin leaves an empty Agent empty for a prefix that is not an option, with no write', async () => {
  await arrange();

  const result = await steps.begin(context, [String(ISSUE), 'hotfix/demo-agent']);

  assert.equal(result.ok, true);
  assert.equal(result.agent, undefined);
  assert.equal(agentOf(), null);
  assert.deepEqual(agentWrites(), []);
  assert.equal(github.commands.filter((line) => line.includes('item-edit')).length, 1);
});

test('TC-board-agent-field-02 the agent step sets test-designer and fixer, and none clears the field', async () => {
  await arrange({ agent: 'ops' });

  const designer = await steps.agent(context, [String(ISSUE), 'test-designer']);
  const afterDesigner = agentOf();
  const fixer = await steps.agent(context, [String(ISSUE), 'fixer']);
  const afterFixer = agentOf();
  const cleared = await steps.agent(context, [String(ISSUE), 'none']);

  assert.deepEqual([designer, fixer, cleared], [{ ok: true, agent: 'test-designer' }, { ok: true, agent: 'fixer' }, { ok: true, agent: 'none' }]);
  assert.deepEqual([afterDesigner, afterFixer, agentOf()], ['test-designer', 'fixer', null]);
});

test('TC-board-agent-field-02 the agent step takes the author role back', async () => {
  await arrange({ agent: 'fixer' });

  await steps.agent(context, [String(ISSUE), 'flutter']);

  assert.equal(agentOf(), 'flutter');
});

for (const name of ['qa', 'reviewer', 'Fixer', '']) {
  test(`TC-board-agent-field-03 the agent step refuses the option "${name}" and changes nothing`, async () => {
    await arrange({ agent: 'ops' });

    const result = await steps.agent(context, [String(ISSUE), name]);

    assert.equal(result.ok, false);
    assert.match(result.reason, /Agent is one of/);
    assert.equal(agentOf(), 'ops');
    assert.deepEqual(agentWrites(), []);
    assert.deepEqual(boardWrites(), []);
  });
}

for (const column of ['review', 'test', 'blocked']) {
  test(`TC-board-agent-field-04 status ${column} keeps Agent`, async () => {
    await arrange({ agent: 'ops' });

    await steps.status(context, [String(ISSUE), column]);

    assert.equal(agentOf(), 'ops');
    assert.deepEqual(agentWrites(), []);
  });
}

test('TC-board-agent-field-04 handing the task to the owner keeps Agent', async () => {
  await arrange({ agent: 'ops' });

  await steps.ask(context, [String(ISSUE), 'Which way?']);

  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  assert.equal(agentOf(), 'ops');
});

test('TC-board-agent-field-04 a merge moves the card to Done and clears Agent', async () => {
  await arrange({ status: 'Waiting for owner', agent: 'ops' });
  service.addEvent('merge', { issue: ISSUE, pr: PR, data: MERGED });

  await steps.next(context);

  assert.equal(github.board.get(ISSUE), 'Done');
  assert.equal(agentOf(), null);
});

test('TC-board-agent-field-04 status cancelled moves the card to Cancelled and clears Agent', async () => {
  await arrange({ agent: 'docs' });

  const result = await steps.status(context, [String(ISSUE), 'cancelled']);

  assert.equal(result.ok, true);
  assert.equal(github.board.get(ISSUE), 'Cancelled');
  assert.equal(agentOf(), null);
});

test('TC-board-agent-field-05 start adds the Agent field with its options when the board has none', async () => {
  await arrange({ agentField: false });

  const result = await steps.start(context);

  assert.equal(result.warnings.filter((warning) => warning === 'Added the project field Agent.').length, 1);
  assert.ok(journal.includes('field created Agent flutter,supabase,ops,design,docs,test-designer,fixer,qa-desktop,qa-mobile,qa-both'));
  assert.equal(github.agentField, true);
});

test('TC-board-agent-field-05 start leaves an Agent field that exists as it is', async () => {
  await arrange();

  const result = await steps.start(context);

  assert.equal(result.warnings.filter((warning) => warning.includes('Agent')).length, 0);
  assert.equal(journal.some((line) => line.startsWith('field created')), false);
});

test('TC-board-agent-field-06 begin without an Agent field says so and still opens the task', async () => {
  await arrange({ agentField: false });

  const result = await steps.begin(context, [String(ISSUE), BRANCH]);

  assert.equal(result.ok, true);
  assert.equal(result.agent.ok, false);
  assert.match(result.agent.reason, /no Agent field/);
  assert.equal(github.board.get(ISSUE), 'In progress');
});

test('TC-board-agent-field-06 the agent step without an Agent field is refused with the reason', async () => {
  await arrange({ agentField: false });

  const result = await steps.agent(context, [String(ISSUE), 'fixer']);

  assert.equal(result.ok, false);
  assert.match(result.reason, /no Agent field/);
});

test('TC-board-agent-field-06 a merge still reaches Done when the Agent field is missing', async () => {
  await arrange({ status: 'Waiting for owner', agentField: false });
  service.addEvent('merge', { issue: ISSUE, pr: PR, data: MERGED });

  const result = await steps.next(context);

  assert.equal(github.board.get(ISSUE), 'Done');
  assert.equal(result.merged[0].agent.ok, false);
  assert.match(result.merged[0].agent.reason, /no Agent field/);
});

test('TC-board-agent-field-06 status cancelled without an Agent field still reaches Cancelled and says so', async () => {
  await arrange({ agentField: false });

  const result = await steps.status(context, [String(ISSUE), 'cancelled']);

  assert.equal(result.ok, true);
  assert.equal(result.agent.ok, false);
  assert.match(result.agent.reason, /no Agent field/);
  assert.equal(github.board.get(ISSUE), 'Cancelled');
});

const projectLines = (verb) => github.commands.filter((line) => line.startsWith(`gh project ${verb}`));

const lookups = {
  begin: () => steps.begin(context, [String(ISSUE), BRANCH]),
  agent: () => steps.agent(context, [String(ISSUE), 'docs']),
  status: () => steps.status(context, [String(ISSUE), 'cancelled']),
  next: async () => {
    service.addEvent('merge', { issue: ISSUE, pr: PR, data: MERGED });
    await steps.next(context);
  },
};

for (const [step, run] of Object.entries(lookups)) {
  test(`TC-board-agent-field-05 ${step} reads the field and the item from the board by name`, async () => {
    await arrange({ status: 'Waiting for owner' });

    await run();

    assert.ok(projectLines('field-list').length >= 1);
    assert.ok(projectLines('item-add').some((line) => line.endsWith(`/issues/${ISSUE}`)));
    assert.equal(agentWrites().length, 1);
  });
}

test('TC-board-agent-field-05 a field whose id changes between two steps is still found', async () => {
  await arrange();

  const first = await steps.agent(context, [String(ISSUE), 'docs']);
  const second = await steps.agent(context, [String(ISSUE), 'fixer']);

  assert.deepEqual([first.ok, second.ok], [true, true]);
  assert.equal(agentOf(), 'fixer');
  assert.equal(new Set(fieldIdsWritten()).size, 2);
});
