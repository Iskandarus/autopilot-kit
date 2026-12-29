process.env.TZ = 'Asia/Tashkent';
import { W2, fileOf } from '../card/support.mjs';
import { MAY_AGREE, SVC, body501 as withPaths, pathsWorld, recordWith } from '../paths/support.mjs';
import { D1, D2, PARENT, sha256 } from '../support.mjs';
import { D1R, HEAD_OF_503, RECORD, S1, S3, SPLIT_LINE, WHY, body501, body503, inPlan, noticeOf, outside, refineWith, splitFiles, splitWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../../service/texts.mjs';
import { steps } from '../../../../skill.mjs';

let world = null;

afterEach(async () => {
  await (world?.close ?? world?.service.close)?.();
  world = null;
});

const WHOLE = `${RECORD.replace(sha256(D1R), sha256(S1))}\n${SPLIT_LINE}`;
const DONE = { ok: true, plan: 500, version: 1, change: 1, reworded: [501], split: [503], told: true };
const SHOWN = `${text('planRefinedSplit', { from: 501 })} ${HEAD_OF_503}\n${W2}`;

test('TC-refined-plan-tasks-04 503 split out of 501 joins the plan through the same record, and the notice names it and its source', async () => {
  world = await splitWorld();

  assert.deepEqual(await world.refine(splitFiles()), DONE);

  assert.deepEqual(world.recorded(), [WHOLE]);
  assert.deepEqual(world.sent(), [noticeOf(1, { split: [SHOWN] })]);
  assert.deepEqual(await world.task(503), inPlan({ change: 1 }));
  assert.deepEqual(await world.task(501), inPlan({ change: 1 }));
  assert.deepEqual(await world.task(502), inPlan());
});

test('503 joins when the reviewer judged its own text the same too', async () => {
  world = await splitWorld();

  assert.deepEqual(await world.refine(splitFiles({ part: { same: true, why: WHY } })), DONE);
});

test('the refusal over a missing file names the hash of every text the files need', async () => {
  world = await splitWorld();

  const answer = await world.refine({ judged: null, russian: null });

  assert.match(answer.reason, /issue 501, 503 .*--judged <file>/);
  assert.deepEqual(answer.source, { version: 1, tasks: { 501: { agreed: sha256(D1), to: sha256(S1) }, 503: { to: sha256(S3) } } });
  assert.match((await world.refine({ ...splitFiles(), russian: null })).reason, /tasks\.501\.why, tasks\.503\.to, tasks\.503\.title, tasks\.503\.doneWhen\.$/);
});

test('comment refuses the text of a record with a task split out', async () => {
  world = await splitWorld();

  const answer = await steps.comment(world.context, [String(PARENT), '--body-file', fileOf(WHOLE)]);

  assert.equal(answer.ok, false);
  assert.deepEqual(world.recorded(), []);
});

const AFTER = [
  { name: 'its own Done when changes', change: () => world.setBody(503, body503(`${S3} Fast.`)), standing: outside('criteriaChanged') },
  { name: 'its Slug changes', change: () => world.setBody(503, body503(S3, { slug: 'x-four' })), standing: outside('taskChanged') },
  { name: 'it names an owner path', change: () => world.setBody(503, body503(S3, { ownerPaths: 'kit/docs/' })), standing: outside('taskChanged') },
  { name: 'the agreed text is back in 501', change: () => world.setBody(501, body501(D1)), standing: outside('notInPlan') },
  { name: '501 reads otherwise than the record holds it', change: () => world.setBody(501, body501(D1R)), standing: outside('notInPlan') },
  { name: 'the Slug of 501 changes', change: () => world.setBody(501, body501(S1, { slug: 'x-two' })), standing: outside('notInPlan') },
  { name: 'the comment is edited', change: () => { world.github.comments.at(-1).editedAt = '2026-12-21T10:00:01Z'; }, standing: outside('notInPlan') },
];

for (const { name, change, standing } of AFTER) {
  test(`503 split out of 501 is out of the plan when ${name}`, async () => {
    world = await splitWorld();
    assert.equal((await world.refine(splitFiles())).ok, true);

    change();

    assert.deepEqual(await world.task(503), standing);
  });
}

test('501 made more exact again is judged with 503, whose work may have begun with its text unchanged, and both hold as change 2', async () => {
  world = await splitWorld();
  assert.equal((await world.refine(splitFiles())).ok, true);
  world.github.pulls[7] = { branch: 'core/x-three' };
  const first = S1.replace('ok', 'ok with exit code 0');
  world.setBody(501, body501(first));

  assert.match((await world.refine(splitFiles({ first, others: {} }))).reason, /^Issue 503 is split out of no agreed task/);
  assert.deepEqual(await world.refine(splitFiles({ first })), { ...DONE, change: 2 });
  assert.deepEqual([await world.task(501), await world.task(503)], [inPlan({ change: 2 }), inPlan({ change: 2 })]);
});

test('503 divided further with 504 keeps 501 as it is, and leaving 503 out of the judgement is refused', async () => {
  world = await splitWorld();
  assert.equal((await world.refine(splitFiles())).ok, true);
  const [half, rest] = ['- [ ] AC2: the first part refuses an empty input.', '- [ ] AC3: the first part refuses a wrong type.'];
  world.add(504, body503(rest, { slug: 'x-four' }));

  assert.match((await world.refine(splitFiles({ others: { 504: rest } }))).reason, /^Issue 503 was split out of issue 501 before/);
  assert.match((await world.refine(splitFiles({ others: { 503: S3, 504: rest } }))).reason, /^Issue 501 still reads as its refinement holds it/);
  world.setBody(503, body503(half));
  assert.deepEqual(await world.refine(splitFiles({ others: { 503: half, 504: rest } })), { ...DONE, change: 2, split: [503, 504] });
  assert.deepEqual([await world.task(501), await world.task(503), await world.task(504)], Array(3).fill(inPlan({ change: 2 })));
});

test('source names a task that stands as recorded only when a part split out of it reads otherwise', async () => {
  const [half, rest, docs] = ['- [ ] AC2: the first part refuses an empty input.', '- [ ] AC3: the first part refuses a wrong type.', '- [ ] AC1: the page x.md names the first part.'];
  world = await splitWorld();
  world.add(504, body503(rest, { slug: 'x-four' }));
  assert.equal((await world.refine(splitFiles({ others: { 503: S3, 504: rest } }))).ok, true);
  world.setBody(502, world.github.issues[502].body.replace(D2, docs));
  world.add(505, body503(rest, { role: 'docs', slug: 'x-five' }));
  const listed = async () => Object.keys((await world.refine({ judged: null, russian: null })).source.tasks);

  assert.deepEqual(await listed(), ['502', '505']);
  world.setBody(503, body503(half));
  assert.deepEqual(await listed(), ['501', '502', '503', '504', '505']);
  world.setBody(504, body503(`${rest} Fast.`, { slug: 'x-four' }));
  world.github.issues[504].state = 'CLOSED';
  assert.deepEqual(await listed(), ['501', '502', '503', '505']);
});

const SKILLS = 'kit/.claude/skills/';

async function pathsSplit({ line, record, paths }) {
  world = await pathsWorld({ setting: MAY_AGREE, line, agreed: record === undefined, branch: 'core/another' });
  if (record) world.say(record);
  world.setBody(501, withPaths(line).replace(D1, S1));
  world.github.issues[503] = { state: 'OPEN', labels: [], title: 'X three', body: body503(S3, { ownerPaths: paths }) };
  world.github.parents[503] = PARENT;
  return refineWith(world.plan, splitFiles());
}

test('503 takes over only the owner paths of 501 it names, and a security path as the owner was shown it', async () => {
  assert.equal((await pathsSplit({ line: `${SKILLS}, ${SVC}`, paths: SVC })).ok, true);

  assert.equal(world.records().at(-1).split('\n').at(-1), `${SPLIT_LINE} ${SVC}`);
  assert.deepEqual(await world.plan('--task', 503), inPlan({ change: 1, ownerPaths: [SVC], securityPaths: [SVC] }));
  assert.ok(world.notices().at(-1).includes(`${HEAD_OF_503.replace(': ', `: ${text('planTaskSecurityTitle')} `)}\n${text('planTaskSecurityPaths', { paths: text('planOwnerFolder', { path: SVC }) })}\n${W2}`));
});

test('a path of 501 the owner was not shown as a security path is none for 503 either', async () => {
  assert.equal((await pathsSplit({ line: SVC, record: recordWith(` ${SVC}`), paths: SVC })).ok, true);

  assert.deepEqual(await world.plan('--task', 503), inPlan({ change: 1, ownerPaths: [SVC] }));
});

test('a record that gives 503 a path 501 was not agreed with, another role or no reworded source counts for nothing', async () => {
  for (const line of [`${SPLIT_LINE} kit/svc/`, SPLIT_LINE.replace('core/', 'docs/'), SPLIT_LINE.replace('from 501', 'from 502'), SPLIT_LINE.replace('core/', 'docs/').replace('from 501', 'from 502'), SPLIT_LINE.replace('503', '502')]) {
    world = await splitWorld(line.includes('kit/svc/') ? body503(S3, { ownerPaths: 'kit/svc/' }) : body503());
    world.say(WHOLE.replace(SPLIT_LINE, line));

    assert.deepEqual([await world.task(501), await world.task(503)], [outside('criteriaChanged'), outside('notInPlan')], line);
    await world.service.close();
  }
  world = await splitWorld();
  world.say(WHOLE);
  assert.deepEqual(await world.task(503), inPlan({ change: 1 }));
});
