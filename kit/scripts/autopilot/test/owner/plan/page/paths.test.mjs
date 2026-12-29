process.env.TZ = 'Asia/Tashkent';
import { S2, T } from '../card/support.mjs';
import { LETTER, SOURCE } from '../notices/support.mjs';
import { SVC } from '../paths/support.mjs';
import { D1, PARENT, sha256, taskBody } from '../support.mjs';
import { russianFor } from '../chat/support.mjs';
import { foldedIn, linesIn, markedIn, pagePathsWorld, pageWorld, textOf, withPaths } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { captionOf } from '../../../../owner/plan/page/caption.mjs';
import { text } from '../../../../service/texts.mjs';

const SKILLS = 'kit/.claude/skills/';
const FILE = 'kit/.github/pr.md';
const BOTH = { line: `${SVC}, ${SKILLS}`, other: FILE };
const OWNER_PATHS = { 501: [SVC, SKILLS], 502: [FILE] };
const folder = (path) => text('planOwnerFolder', { path });

let world;

afterEach(async () => {
  await world?.close();
  world = null;
});

test('TC-plan-as-page-03 the page names every path merged without a press in the marked block and inside its task, and the caption the tasks with security paths', async () => {
  world = await pagePathsWorld(BOTH);

  assert.equal((await world.send('--propose', withPaths(OWNER_PATHS))).ok, true);

  const [{ html, caption }] = world.files();
  assert.deepEqual(linesIn(markedIn(html)), [text('planPageSecurity', { tasks: '501' }), text('planPageOwner', { tasks: '501, 502' })]);
  const [first, second] = foldedIn(html);
  assert.deepEqual(linesIn(first.inside), [text('planTaskSecurityPaths', { paths: folder(SVC) }), text('planTaskOwnerPaths', { paths: folder(SKILLS) })]);
  assert.deepEqual(linesIn(second.inside), [text('planTaskOwnerPaths', { paths: text('planOwnerFile', { path: FILE }) })]);
  assert.ok(caption.split('\n\n').includes(text('planPageSecurity', { tasks: '501' })));
  assert.ok(!caption.includes('502'));
});

test('TC-plan-as-page-03 a point that names a path changes neither the marked block nor the caption', async () => {
  world = await pagePathsWorld(BOTH);

  assert.equal((await world.send('--propose', withPaths(OWNER_PATHS))).ok, true);
  assert.equal((await world.send('--propose', withPaths(OWNER_PATHS, { short: { tasks: { 502: { points: [`${S2.points[0]} ${SVC}`] } } } }))).ok, true);

  const [plain, named] = world.files();
  assert.ok(textOf(foldedIn(named.html)[1].inside).includes(SVC));
  assert.equal(markedIn(named.html), markedIn(plain.html));
  assert.equal(named.caption, plain.caption);
  assert.deepEqual(linesIn(foldedIn(named.html)[1].inside), linesIn(foldedIn(plain.html)[1].inside));
});

test('TC-plan-as-page-03 a plan with no owner paths has no marked block and no such line in its caption', async () => {
  world = await pageWorld();

  assert.equal((await world.send('--propose')).ok, true);

  const [{ html, caption }] = world.files();
  assert.equal(markedIn(html), null);
  assert.equal(caption.split('\n\n').length, 3);
});

test('TC-plan-as-page-03 a caption with no room for the whole lead cuts only the lead, after a whole word', async () => {
  const numbers = Array.from({ length: 20 }, (_, at) => 501 + at);
  const bodies = Object.fromEntries(numbers.map((number) => [number, taskBody({ role: 'core', slug: number === 501 ? 'x-one' : `x-${number}`, doneWhen: D1, ownerPaths: SVC })]));
  world = await pagePathsWorld({ bodies, parents: Object.fromEntries(numbers.map((number) => [number, PARENT])) });
  const title = T.padEnd(256, LETTER);
  const word = LETTER.repeat(4);
  const lead = `${`${word} `.repeat(99)}${word}${LETTER}`;
  assert.equal(lead.length, 500);

  const source = { plan: SOURCE.plan, tasks: Object.fromEntries(numbers.map((number) => [number, sha256(D1)])), ownerPaths: Object.fromEntries(numbers.map((number) => [number, [SVC]])) };

  const answer = await world.send('--propose', russianFor(source, { title, short: { lead } }));

  assert.equal(answer.ok, true, answer.reason);
  const [{ caption }] = world.files();
  assert.ok(caption.length > 1000 && caption.length <= 1024, String(caption.length));
  const [head, cut, ...rest] = caption.split('\n\n');
  assert.equal(head, text('planPageProposed', { plan: 500, title, tasks: 20 }));
  assert.match(cut, new RegExp(`^(?:${word} )+${word}\\.\\.\\.$`));
  assert.deepEqual(rest, [text('planPageSecurity', { tasks: numbers.join(', ') }), text('planPageOpenCard')]);
});

const plannedWith = (count, lead) => ({ number: 500, title: T, tasks: Array.from({ length: count }, (_, at) => ({ number: 100001 + at, ownerPaths: [SVC], securityPaths: [SVC] })), given: { short: { lead } } });

test('a caption with no room for the numbers of its tasks with security paths is refused, and a lead of one long word is left out', () => {
  assert.deepEqual(captionOf(plannedWith(200, LETTER), 1), { reason: 'The caption of plan 500 has no room for all its tasks with security paths, so nothing was sent: split the plan.' });

  const { caption } = captionOf(plannedWith(80, LETTER.repeat(500)), null);
  assert.deepEqual(caption.split('\n\n').length, 3);
  assert.ok(!caption.includes('...'));
});

test('a caption leaves the backticks of the title and the lead out', () => {
  const { caption } = captionOf({ ...plannedWith(1, `${LETTER} \`b\``), title: `${T} \`plan\`` }, null);

  assert.ok(caption.includes(`${T} plan`));
  assert.ok(caption.includes(`${LETTER} b`));
  assert.ok(!caption.includes('`'));
});
