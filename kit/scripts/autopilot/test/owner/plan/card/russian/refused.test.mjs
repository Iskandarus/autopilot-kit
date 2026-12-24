process.env.TZ = 'Asia/Tashkent';
import { T2, W2, cardWorld, fileOf, russianText } from '../support.mjs';
import { D1, D2, PARENT, PLAN_PARTS, parentBody, planText, sha256, taskBody } from '../../support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const SOURCE = { plan: sha256(planText()), tasks: { 501: sha256(D1), 502: sha256(D2) } };
const incomplete = (missing) => `The Russian text of plan 500 is not complete, so nothing was sent. Missing: ${missing}.`;
const tooLong = (field) => `The service would refuse the card, so nothing was sent: ${field}`;

function without(path) {
  const given = russianText(SOURCE);
  const keys = path.split('/');
  const last = keys.pop();
  delete keys.reduce((entry, key) => entry[key], given)[last];
  return given;
}

const EXAMPLES = [
  { name: 'no --ru-file', args: () => [], reason: () => 'Plan 500 goes to the bot in Russian, so nothing was sent: give its text with --ru-file <file>. Missing: title, plan.hash, plan.Implementation, plan.Limits, plan.Decisions, plan.Trade-offs, tasks.501.hash, tasks.501.title, tasks.501.doneWhen, tasks.502.hash, tasks.502.title, tasks.502.doneWhen.' },
  { name: 'no plan.Limits and a blank tasks.502.doneWhen', given: () => { const given = without('plan/Limits'); given.tasks[502].doneWhen = ' \n\t'; return given; }, reason: () => incomplete('plan.Limits, tasks.502.doneWhen') },
  { name: 'a title with no Cyrillic letter', given: () => russianText(SOURCE, { title: 'Feature X' }), reason: () => incomplete('title') },
  { name: 'no tasks.502', given: () => without('tasks/502'), reason: () => incomplete('tasks.502.hash, tasks.502.title, tasks.502.doneWhen') },
  { name: 'an extra tasks.503', given: () => { const given = russianText(SOURCE); given.tasks[503] = given.tasks[502]; return given; }, reason: () => 'The Russian text holds tasks.503, which is not a task of plan 500, so nothing was sent.' },
  { name: 'a file that does not exist', args: () => ['--ru-file', join(world.context.root, 'none.json')], reason: () => `The file ${join(world.context.root, 'none.json')} of --ru-file is not readable: ENOENT.` },
  { name: 'a file that is not JSON', given: () => '# Plan', reason: (file) => `The file ${file} of --ru-file is not JSON, so nothing was sent.` },
  { name: 'a file in UTF-16', given: () => Buffer.from(`\ufeff${JSON.stringify(russianText(SOURCE))}`, 'utf16le'), reason: (file) => `The file ${file} of --ru-file is not JSON, so nothing was sent.` },
  { name: 'JSON that is no object', given: () => '[]', reason: () => incomplete('title, plan.hash, plan.Implementation, plan.Limits, plan.Decisions, plan.Trade-offs, tasks.501.hash, tasks.501.title, tasks.501.doneWhen, tasks.502.hash, tasks.502.title, tasks.502.doneWhen') },
  { name: 'a title and Done when of 3001 characters', given: () => russianText(SOURCE, { tasks: { 502: { doneWhen: W2.padEnd(3001 - T2.length - 1, 'x') } } }), reason: () => tooLong('tasks[1].doneWhen: the title and Done when of 502 in Russian have 3001 characters, and a card takes 1 to 3000.') },
  { name: 'a title of 101 characters', given: () => russianText(SOURCE, { tasks: { 502: { title: T2.padEnd(101, 'x') } } }), reason: () => tooLong('tasks[1].title: the Russian title of 502 has 101 characters, and a card shows 100.') },
];

for (const example of EXAMPLES) {
  test(`TC-plan-in-russian-02 ${example.name} is refused with its reason and the current hashes, sends nothing and leaves the card kept before`, async () => {
    world = await cardWorld();
    assert.equal((await world.propose()).ok, true);
    world.service.state.requests.length = 0;
    const state = readFileSync(world.stateFile, 'utf8');
    const args = example.args?.() ?? ['--ru-file', fileOf(example.given())];

    const answer = await world.plan(String(PARENT), '--propose', ...args);

    assert.deepEqual(answer, { ok: false, reason: example.reason(args[1]), source: SOURCE });
    assert.deepEqual(world.service.state.requests, []);
    assert.deepEqual(world.posted(), []);
    assert.equal(readFileSync(world.stateFile, 'utf8'), state);
  });
}

test('TC-plan-in-russian-03 a file made before the English Limits and D2 changed is refused naming both, with their new hashes', async () => {
  world = await cardWorld();
  const file = fileOf(russianText(SOURCE));
  const plan = planText({ ...PLAN_PARTS, Limits: PLAN_PARTS.Limits.replace('60', 'sixty') });
  const doneWhen = `${D2}\n- [ ] AC2: the docs name the limits.`;
  world.github.issues[PARENT].body = parentBody(plan);
  world.github.issues[502].body = taskBody({ role: 'docs', slug: 'x-docs', doneWhen });

  const answer = await world.proposeFile(file);

  assert.deepEqual(answer, {
    ok: false,
    reason: 'The Russian text was made for another version of plan, tasks.502, so nothing was sent: translate the changed text again and take its hash from source.',
    source: { plan: sha256(plan), tasks: { 501: sha256(D1), 502: sha256(doneWhen) } },
  });
  assert.deepEqual(world.service.state.requests, []);
});

test('TC-plan-in-russian-03 a file stays valid over a ticked box in D1 and CRLF line ends', async () => {
  world = await cardWorld();
  const file = fileOf(russianText(SOURCE));
  world.github.issues[501].body = taskBody({ role: 'core', slug: 'x-one', doneWhen: D1.replace('- [ ]', '- [x]') });
  for (const number of [PARENT, 501, 502]) world.github.issues[number].body = world.github.issues[number].body.replace(/\n/g, '\r\n');

  assert.deepEqual(await world.proposeFile(file), { ok: true, plan: 500, version: 1, card: 1 });
});

test('a plan that is not complete in English is refused with its own reason before the file is read', async () => {
  world = await cardWorld();
  world.github.issues[PARENT].body = '## Why\n\nNo plan.\n';

  assert.deepEqual(await world.proposeFile(join(world.context.root, 'none.json')), { ok: false, reason: 'Issue 500 has no Plan section' });
});
