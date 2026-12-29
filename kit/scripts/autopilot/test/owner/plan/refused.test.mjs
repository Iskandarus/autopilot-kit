process.env.TZ = 'Asia/Tashkent';
import { D2, PARENT, PLAN_PARTS, parentBody, planText, planWorld, taskBody } from './support.mjs';
import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, test } from 'node:test';
import { config } from '../../../config/active.mjs';
import { hostOfRun } from '../../../run/launch.mjs';
import { childEnvironment } from '../../support/cli-shim.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const SKILL = fileURLToPath(new URL('../../../skill.mjs', import.meta.url));
const HOSTED = "The kit cannot tell the owner's words in a hosted session from the prompt of its host, so no agreement is recorded from this chat: send the plan with plan 500 --propose, and the owner agrees it in the bot.";
const { 'Trade-offs': _, ...WITHOUT_TRADE_OFFS } = PLAN_PARTS;

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const parent = (body) => ({ [PARENT]: { state: 'OPEN', labels: [], title: 'Feature X', body } });
const task502 = (fields) => ({ 502: { state: 'OPEN', labels: [], title: 'X docs', body: taskBody({ role: 'docs', slug: 'x-docs', doneWhen: D2, ...fields }) } });

const EXAMPLES = [
  { name: 'no Plan section', world: { issues: parent('## Why\n\nA feature in parts.\n') }, reason: 'Issue 500 has no Plan section' },
  { name: 'no Trade-offs', world: { issues: parent(parentBody(planText(WITHOUT_TRADE_OFFS))) }, reason: 'The plan of issue 500 has no Trade-offs' },
  { name: '502 without its Slug line', world: { issues: task502({ slug: null }) }, reason: 'Issue 502 has no Slug line' },
  { name: '502 without Done when', world: { issues: task502({ doneWhen: null }) }, reason: 'Issue 502 has no Done when section' },
  { name: 'no sub-issues', world: { parents: {} }, reason: 'Issue 500 has no sub-issues: a plan holds its tasks as sub-issues' },
  { name: 'AUTOPILOT_HOST=4242 set', world: {}, host: hostOfRun({ AUTOPILOT_HOST: '4242' }), reason: HOSTED },
];

for (const example of EXAMPLES) {
  test(`TC-feature-plan-in-chat-02 ${example.name} is refused with its reason, and no comment and no notice is sent`, async () => {
    world = await planWorld(example.world);
    if (example.host) world.context.host = example.host;

    const answer = await world.plan(String(PARENT), '--agreed-in-chat');

    assert.deepEqual(answer, { ok: false, reason: example.reason });
    assert.deepEqual(world.posted(), []);
    assert.deepEqual(world.notices(), []);
    assert.deepEqual(world.service.state.requests, []);
  });
}

const MORE = [
  { name: 'a second Plan section', world: { issues: parent(`${parentBody()}\n## Plan\n\n${planText()}\n`) }, reason: 'Issue 500 has more than one Plan section' },
  { name: 'nothing under Limits', world: { issues: parent(parentBody(planText({ ...PLAN_PARTS, Limits: '   ' }))) }, reason: 'The plan of issue 500 has nothing under Limits' },
  { name: 'a Role line of 502 that is not a role name', world: { issues: task502({ role: 'Docs team' }) }, reason: 'Issue 502 has a Role line that is not a role name: "Docs team"' },
  { name: 'a Slug line of 502 that is not a slug', world: { issues: task502({ slug: 'x_docs' }) }, reason: 'Issue 502 has a Slug line that is not a slug of lowercase words joined by hyphens: "x_docs"' },
  { name: 'two Done when sections in 502', world: { issues: task502({ doneWhen: `${D2}\n\n## Done when\n\n- [ ] AC2: more.` }) }, reason: 'Issue 502 has more than one Done when section' },
  { name: 'an empty Done when section in 502', world: { issues: task502({ doneWhen: '' }) }, reason: 'Issue 502 has an empty Done when section' },
];

for (const example of MORE) {
  test(`a plan with ${example.name} is refused with its reason, and no comment and no notice is sent`, async () => {
    world = await planWorld(example.world);

    const answer = await world.plan(String(PARENT), '--agreed-in-chat');

    assert.deepEqual(answer, { ok: false, reason: example.reason });
    assert.deepEqual(world.posted(), []);
    assert.deepEqual(world.service.state.requests, []);
  });
}

test('TC-feature-plan-in-chat-02 the step run with AUTOPILOT_HOST=4242 in its environment is refused before it reads or sends anything', async () => {
  const service = await fakeService();
  try {
    const log = join(TEMP, 'gh-calls.log');
    const { urlVariable, tokenVariable } = config().service;
    const { cwd, env } = childEnvironment({ AUTOPILOT_HOST: '4242', FAKE_GH_LOG: log, [urlVariable]: service.url, [tokenVariable]: service.token, NODE_NO_WARNINGS: '1' });

    const child = spawnSync(process.execPath, [SKILL, 'plan', '500', '--agreed-in-chat'], { cwd, env, encoding: 'utf8' });

    assert.deepEqual(JSON.parse(child.stdout), { ok: false, reason: HOSTED });
    assert.equal(existsSync(log) ? readFileSync(log, 'utf8') : '', '');
    assert.deepEqual(service.state.requests, []);
  } finally {
    await service.close();
  }
});
