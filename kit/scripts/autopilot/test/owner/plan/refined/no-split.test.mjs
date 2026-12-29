process.env.TZ = 'Asia/Tashkent';
import { T, T1, T2, W1, W2, fileOf } from '../card/support.mjs';
import { D1, PARENT, sha256, taskBody } from '../support.mjs';
import { JUDGED, S1, S3, WHY, WHY_RU, body501, body503, outside, splitFiles, splitWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../../skill.mjs';

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const NO_SOURCE = 'Issue 503 is split out of no agreed task, so there is no agreed text to compare it with: the owner agrees it with plan 500 --propose.';

async function assertNotJoined(answer, reason, standing = 'notInPlan') {
  assert.equal(answer.ok, false);
  if (typeof reason === 'string') assert.equal(answer.reason, reason);
  else assert.match(answer.reason, reason);
  assert.deepEqual(await world.task(503), outside(standing));
}

const EXAMPLES = [
  { name: 'it has no source', files: () => splitFiles({ entry: { with: undefined } }), reason: NO_SOURCE },
  { name: 'its role is docs and that of 501 is core', body: body503(S3, { role: 'docs' }), reason: /^Issue 503 has another role than issue 501/ },
  { name: 'it names an owner path 501 was not agreed with', body: body503(S3, { ownerPaths: 'kit/docs/' }), reason: /^Issue 503 has another role than issue 501 or an owner path that one was not agreed with/ },
  { name: 'it is not a sub-issue of 500', change: () => steps.subissue(world.context, [String(PARENT), '503', '--remove']), reason: /^Issue 503 is no sub-issue of issue 500/ },
];

for (const { name, body, change = () => {}, files = splitFiles, reason } of EXAMPLES) {
  test(`TC-refined-plan-tasks-05 503 does not join the plan when ${name}`, async () => {
    world = await splitWorld(body);
    await change();

    await assertNotJoined(await world.refine(files()), reason);

    assert.deepEqual([world.sent(), world.recorded()], [[], []]);
  });
}

test('TC-refined-plan-tasks-05 503 does not join the plan when its source 504 is itself split out of 501', async () => {
  world = await splitWorld();
  world.github.parents = { 501: PARENT, 502: PARENT, 504: PARENT };
  world.github.issues[504] = { state: 'OPEN', labels: [], title: 'X four', body: body503(S3, { slug: 'x-four' }) };
  assert.deepEqual((await world.refine(splitFiles({ others: { 504: S3 } }))).split, [504]);
  world.add(503, body503('- [ ] AC2: a part of the refusal.'));
  const judged = fileOf({ tasks: { 504: { was: S3, to: sha256(S3), same: true, why: WHY, with: [503] }, 503: { to: sha256('- [ ] AC2: a part of the refusal.') } } });

  await assertNotJoined(await world.refine({ ...splitFiles(), judged }), /^Issue 503 is split out of issue 504, which the owner did not agree itself/);

  assert.deepEqual([world.sent().length, world.recorded().length], [1, 1]);
});

const MORE = [
  { name: 'no task of the plan is reworded', change: () => world.setBody(501, body501(D1)), reason: NO_SOURCE },
  { name: '501 keeps its whole text', change: () => { world.setBody(501, body501(D1)); world.setBody(502, world.github.issues[502].body.replace('docs name', 'pages name')); }, files: () => splitFiles({ first: D1 }), reason: /^Issue 501 still reads as the owner agreed it/ },
  { name: 'its work has begun', change: () => { world.github.pulls[7] = { branch: 'core/x-three' }; }, reason: /^The work on issue 503 has begun/ },
  { name: 'the work on its source has begun', change: () => { world.github.pulls[7] = { branch: 'core/x-one' }; }, reason: /^The work on issue 501 has begun/ },
  { name: 'its source is closed', change: () => { world.github.issues[501].state = 'CLOSED'; }, reason: /^Issue 501 is closed and reads otherwise than agreed/ },
  { name: 'it is closed', change: () => { world.github.issues[503].state = 'CLOSED'; }, reason: /^Issue 503 is closed/ },
  { name: 'the reviewer read another text of it', change: () => world.setBody(503, body503(`${S3} Fast.`)), reason: /^The judgement of issue 501 does not hold in "to" of issue 503/ },
  { name: 'the reviewer judged no text of it', files: () => ({ ...splitFiles(), judged: fileOf({ tasks: { 501: { ...JUDGED, to: sha256(S1), with: [503] } } }) }), reason: /does not hold in "to" of issue 503/ },
  { name: 'the reviewer found the parts not the same', files: () => splitFiles({ entry: { same: false } }), reason: /did not find the new Done when of issue 501 the same/ },
  { name: 'the reviewer found its own text not the same', files: () => splitFiles({ part: { same: false, why: 'AC2 now refuses a good input.' } }), reason: /^The reviewer did not find the text of issue 503 .*: AC2 now refuses a good input\. .*plan 500 --propose/ },
  { name: 'the reviewer left "same" of it open', files: () => splitFiles({ part: { same: null } }), reason: /^The reviewer did not find the text of issue 503 / },
  { name: 'the parts together hold a criterion fewer', change: () => world.setBody(503, body503('It refuses.')), files: () => splitFiles({ others: { 503: 'It refuses.' } }), reason: /1 criteria where the owner agreed 2/ },
  { name: 'it is named twice', files: () => splitFiles({ entry: { with: [503, 503] } }), reason: /names issue 503 in "with" twice/ },
  { name: 'with is no list of numbers', files: () => splitFiles({ entry: { with: ['503'] } }), reason: /"with" that is no list/ },
  { name: 'with names a task the owner agreed itself', files: () => splitFiles({ entry: { with: [502, 503] } }), reason: /^Issue 502 is a task the owner agreed itself/ },
];

for (const { name, change = () => {}, files = splitFiles, reason } of MORE) {
  test(`503 does not join the plan when ${name}`, async () => {
    world = await splitWorld();
    change();

    await assertNotJoined(await world.refine(files()), reason);

    assert.deepEqual([world.sent(), world.recorded()], [[], []]);
  });
}

const LATER = `${S3}\n- [ ] AC3: the first part refuses an empty input.`;

const RENAMED = [
  { name: 'its Done when', doneWhen: LATER, standing: 'criteriaChanged' },
  { name: 'nothing else', doneWhen: S3, standing: 'taskChanged' },
];

for (const { name, doneWhen, standing } of RENAMED) {
  test(`503 split out and begun is not refined under another Slug that changes with ${name}`, async () => {
    world = await splitWorld();
    assert.equal((await world.refine(splitFiles())).ok, true);
    world.github.pulls[7] = { branch: 'core/x-three' };
    world.setBody(503, body503(doneWhen, { slug: 'x-four' }));

    await assertNotJoined(await world.refine(splitFiles({ others: { 503: doneWhen } })), /^The Role, Slug or Owner paths line of issue 503 changed/, standing);

    assert.deepEqual([world.sent().length, world.recorded().length], [1, 1]);
  });
}

test('503 split out of 501 does not move to 505, which would leave its criterion of 501 in no issue', async () => {
  const [F1, F2] = ['- [ ] AC1: the third part prints a line.', '- [ ] AC2: the third part stops on a signal.'];
  const body505 = (doneWhen) => taskBody({ role: 'core', slug: 'x-five', doneWhen });
  const agreed = `${F1}\n${F2}`;
  world = await splitWorld(body503(), { issues: { 505: { state: 'OPEN', labels: [], title: 'X five', body: body505(agreed) } }, parents: { 501: PARENT, 502: PARENT, 505: PARENT } });
  assert.equal((await world.refine(splitFiles())).ok, true);
  world.setBody(505, body505(F1));
  world.setBody(503, body503(F2));

  const answer = await world.refine({
    judged: fileOf({ tasks: { 505: { was: agreed, to: sha256(F1), same: true, why: WHY, with: [503] }, 503: { to: sha256(F2) } } }),
    russian: fileOf({ title: T, tasks: { 505: { agreed: sha256(agreed), to: sha256(F1), title: T1, was: W1, doneWhen: W1, why: WHY_RU }, 503: { to: sha256(F2), title: T2, doneWhen: W2 } } }),
  });

  await assertNotJoined(answer, /^Issue 503 was split out of issue 501 before.*not split out of issue 505 too/, 'criteriaChanged');
  assert.deepEqual([world.sent().length, world.recorded().length], [1, 1]);
});
