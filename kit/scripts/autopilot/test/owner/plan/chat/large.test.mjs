process.env.TZ = 'Asia/Tashkent';
import { T2, W2, carriedText, fileOf, judgedFile, taskShown } from '../card/support.mjs';
import { D1, PARENT, planWorld, sha256, taskBody } from '../support.mjs';
import { SOURCE } from '../notices/support.mjs';
import { agreedShown, russianFor } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const ADDED = Array.from({ length: 19 }, (_, at) => 503 + at);
const CARD = 'The service would refuse the card, so nothing was sent: ';

const EXAMPLES = [
  { name: '21 tasks', added: ADDED, refused: `${CARD}tasks: the plan has 21 tasks, and a card takes at most 20.` },
  { name: 'a title of 101 characters', more: { tasks: { 502: { title: T2.padEnd(101, 'x') } } }, refused: `${CARD}tasks[1].title: the Russian title of 502 has 101 characters, and a card shows 100.` },
  { name: 'a title and Done when of 3,001 characters', more: { tasks: { 502: { doneWhen: W2.padEnd(3001 - T2.length - 1, 'x') } } }, refused: `${CARD}tasks[1].doneWhen: the title and Done when of 502 in Russian have 3001 characters, and a card takes 1 to 3000.` },
];

function worldWith(added) {
  const issues = Object.fromEntries(added.map((number) => [number, { state: 'OPEN', labels: [], title: `Task ${number}`, body: taskBody({ role: 'core', slug: `x-${number}`, doneWhen: D1 }) }]));
  return planWorld({ issues, parents: Object.fromEntries([501, 502, ...added].map((number) => [number, PARENT])) });
}

for (const { name, added = [], more, refused } of EXAMPLES) {
  test(`TC-chat-plan-in-russian-05 a plan with ${name}, too large for the card, is agreed in the chat and reaches the bot whole`, async () => {
    world = await worldWith(added);
    const given = russianFor({ ...SOURCE, tasks: { ...SOURCE.tasks, ...Object.fromEntries(added.map((number) => [number, sha256(D1)])) } }, more);
    const file = fileOf(given);
    const tasks = 2 + added.length;

    const proposed = await world.plan(String(PARENT), '--propose', '--ru-file', file);
    assert.equal(proposed.reason, refused);
    assert.deepEqual(world.service.state.requests, []);

    const answer = await world.plan(String(PARENT), '--agreed-in-chat', '--ru-file', file, '--judged', judgedFile(given));

    assert.deepEqual(answer, { ok: true, plan: 500, version: 1, tasks, told: true });
    assert.equal(world.posted().length, 1);
    assert.deepEqual(world.posted()[0].split('\n').slice(4).map((line) => Number(line.split(' ')[1])), [501, 502, ...added]);
    const whole = [carriedText(given), ...added.map((number) => taskShown(number, `core/x-${number}`, given.tasks[number]))].join('\n\n');
    assert.equal(agreedShown(world.notices(), { tasks }), whole);
  });
}
