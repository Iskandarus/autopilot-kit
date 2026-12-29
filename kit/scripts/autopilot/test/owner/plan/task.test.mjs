process.env.TZ = 'Asia/Tashkent';
import { D1, PARENT, PLAN_PARTS, parentBody, planText, planWorld, taskBody } from './support.mjs';
import { agreeInChat } from './chat/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

let world;

beforeEach(async () => {
  world = await planWorld();
  assert.equal((await agreeInChat(world.plan)).version, 1);
});

afterEach(async () => {
  await world.service.close();
});

const IN_PLAN = { ok: true, inPlan: true, plan: 500, version: 1, by: 'chat' };
const outside = (reason) => ({ ok: true, inPlan: false, reason, plan: 500, version: 1 });
const setBody = (number, body) => { world.github.issues[number].body = body; };
const body501 = (doneWhen) => taskBody({ role: 'core', slug: 'x-one', doneWhen });

test('TC-feature-plan-in-chat-03 a task of the agreed version is in the plan, the same with its boxes ticked or its line ends CRLF', async () => {
  assert.deepEqual(await world.plan('--task', '501'), IN_PLAN);

  setBody(501, body501(D1.replace(/- \[ \]/g, '- [x]')));
  assert.deepEqual(await world.plan('--task', '501'), IN_PLAN);

  setBody(501, body501(D1).replace(/\n/g, '\r\n'));
  assert.deepEqual(await world.plan('--task', '501'), IN_PLAN);

  setBody(501, `${body501(D1).replace('first part answers ok.', 'first part answers ok.   ')}`);
  assert.deepEqual(await world.plan('--task', '501'), IN_PLAN);
});

const EXAMPLES = [
  { name: 'a line added to D1', change: () => setBody(501, body501(`${D1}\n- [ ] AC3: the first part is fast.`)), task: 501, answer: outside('criteriaChanged') },
  { name: "one word of 500's Plan edited", change: () => setBody(PARENT, parentBody(planText({ ...PLAN_PARTS, Limits: PLAN_PARTS.Limits.replace('60', 'sixty') }))), task: 501, answer: outside('planChanged') },
  {
    name: '503 linked under 500 after the agreement',
    change: () => {
      world.github.issues[503] = { state: 'OPEN', labels: [], title: 'X three', body: taskBody({ role: 'core', slug: 'x-three', doneWhen: '- [ ] AC1: the third part works.' }) };
      world.github.parents[503] = PARENT;
    },
    task: 503,
    answer: outside('notInPlan'),
  },
  {
    name: '504 with no parent',
    change: () => { world.github.issues[504] = { state: 'OPEN', labels: [], title: 'Alone', body: taskBody({ role: 'core', slug: 'alone', doneWhen: '- [ ] AC1: it works.' }) }; },
    task: 504,
    answer: { ok: true, inPlan: false, reason: 'noPlan' },
  },
];

for (const example of EXAMPLES) {
  test(`TC-feature-plan-in-chat-03 ${example.name} answers ${example.answer.reason}`, async () => {
    example.change();

    assert.deepEqual(await world.plan('--task', String(example.task)), example.answer);
  });
}

test('TC-feature-plan-in-chat-07 501 whose Role line changed to docs answers taskChanged', async () => {
  setBody(501, taskBody({ role: 'docs', slug: 'x-one', doneWhen: D1 }));

  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: false, reason: 'taskChanged', plan: 500, version: 1 });
});

test('TC-feature-plan-in-chat-07 501 whose Slug line changed to x-two answers taskChanged', async () => {
  setBody(501, taskBody({ role: 'core', slug: 'x-two', doneWhen: D1 }));

  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: false, reason: 'taskChanged', plan: 500, version: 1 });
});

test('a task whose Done when section is gone, and a parent whose Plan section is gone, are out of the plan', async () => {
  setBody(501, body501(null));
  assert.deepEqual(await world.plan('--task', '501'), outside('criteriaChanged'));

  setBody(PARENT, '## Why\n\nNo plan any more.\n');
  assert.deepEqual(await world.plan('--task', '501'), outside('planChanged'));
});

test('plan --task takes one issue number', async () => {
  for (const args of [['--task'], ['--task', 'x'], ['--task', '501', '502'], ['501'], ['501', '--agreed'], []]) {
    assert.deepEqual(await world.plan(...args), { ok: false, reason: 'Usage: plan <parent> --agreed-in-chat --ru-file <file> --judged <file>, plan <parent> --propose --ru-file <file> --judged <file>, plan <parent> --refined --judged <file> --ru-file <file>, or plan --task <issue>.' }, args.join(' '));
  }
});
