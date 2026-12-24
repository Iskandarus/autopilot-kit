process.env.TZ = 'Asia/Tashkent';
import { TEMP } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { PARENT, parentBody, planWorld, recordOfVersion1 } from '../owner/plan/support.mjs';
import { agreeInChat } from '../owner/plan/chat/support.mjs';

const NO_PLAN = { ok: true, inPlan: false, reason: 'noPlan' };
const COMMENTS = (number) => `gh api --method POST repos/{owner}/{repo}/issues/${number}/comments --input -`;
const PATCH = `gh api --method PATCH repos/{owner}/{repo}/issues/${PARENT} --input -`;
const R1 = recordOfVersion1();
const RB = R1.split('\n').map((line, at) => (at === 1 ? 'By: the owner in the bot, version 3 of the service' : line)).join('\n');
const fenced = (text) => `\`\`\`text\n${text}\n\`\`\``;

const folders = [];
let world;

afterEach(async () => {
  folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
  await world?.service.close();
  world = null;
});

function bodyFile(text) {
  const folder = mkdtempSync(join(TEMP, 'record-guard-'));
  folders.push(folder);
  const file = join(folder, 'body.md');
  writeFileSync(file, text);
  return file;
}

const posted = (github, number) => github.restCalls.filter(({ line }) => line === COMMENTS(number));
const noPlan = () => world.plan('--task', '501');

function assertRefused(answer) {
  assert.equal(answer.ok, false);
  for (const words of ['plan agreement record', `plan <parent> --agreed-in-chat`, `plan <parent> --propose`]) assert.ok(answer.reason.includes(words), answer.reason);
}

for (const [name, record] of [['R1', R1], ['RB', RB]]) {
  test(`TC-plan-record-guard-01 comment 500 refuses a body of exactly ${name} and posts nothing`, async () => {
    world = await planWorld();

    const answer = await steps.comment(world.context, [String(PARENT), '--body-file', bodyFile(record)]);

    assertRefused(answer);
    assert.deepEqual(posted(world.github, PARENT), []);
    assert.deepEqual(world.github.comments, []);
    assert.deepEqual(await noPlan(), NO_PLAN);
  });
}

test('TC-plan-record-guard-02 comment on a pull request and edit-body of the parent refuse a record', async () => {
  world = await planWorld({ issues: { 8: { state: 'OPEN', labels: [], title: 'A pull', body: 'Body' } } });
  const file = bodyFile(R1);

  const comment = await steps.comment(world.context, ['8', '--body-file', file]);
  const edit = await steps['edit-body'](world.context, [String(PARENT), '--body-file', file]);

  assertRefused(comment);
  assertRefused(edit);
  assert.deepEqual(posted(world.github, 8), []);
  assert.equal(world.github.restCalls.some(({ line }) => line === PATCH), false);
  assert.equal(world.github.issues[PARENT].body, parentBody());
});

for (const [name, text] of [['one newline after', `${R1}\n`], ['two newlines after', `${R1}\n\n`], ['CRLF line ends', R1.replace(/\n/g, '\r\n')], ['one newline before', `\n${R1}`]]) {
  test(`TC-plan-record-guard-03 comment 500 refuses R1 with ${name}`, async () => {
    world = await planWorld();

    const answer = await steps.comment(world.context, [String(PARENT), '--body-file', bodyFile(text)]);

    assertRefused(answer);
    assert.deepEqual(posted(world.github, PARENT), []);
    assert.deepEqual(world.github.comments, []);
  });
}

const lines = R1.split('\n');
const QUOTES = {
  'every line quoted': lines.map((line) => `> ${line}`).join('\n'),
  'a fenced code block': fenced(R1),
  'By: the Lead': lines.map((line, at) => (at === 1 ? 'By: the Lead' : line)).join('\n'),
  'version 01': R1.replace('version 1', 'version 01'),
  'tasks 502 then 501': [...lines.slice(0, 4), lines[5], lines[4]].join('\n'),
  'a line and a blank line before': `Quoting the record:\n\n${R1}`,
  'one line that mentions it': 'The record Plan agreed: version 1 is on the parent.',
};

for (const [name, text] of Object.entries(QUOTES)) {
  test(`TC-plan-record-guard-04 comment 500 posts a body with ${name} unchanged`, async () => {
    world = await planWorld();

    const answer = await steps.comment(world.context, [String(PARENT), '--body-file', bodyFile(text)]);

    assert.equal(answer.ok, true);
    assert.match(answer.url, /issuecomment/);
    assert.deepEqual(posted(world.github, PARENT).map(({ input }) => input), [JSON.stringify({ body: text })]);
    assert.deepEqual(await noPlan(), NO_PLAN);
  });
}

test('TC-plan-record-guard-05 edit-body 500 sets a body that holds the record in a code block', async () => {
  world = await planWorld();
  const text = fenced(R1);

  const answer = await steps['edit-body'](world.context, [String(PARENT), '--body-file', bodyFile(text)]);

  assert.deepEqual(answer, { ok: true, number: PARENT });
  assert.equal((await steps.issue(world.context, [String(PARENT)])).body, text);
});

test('TC-plan-record-guard-06 the step plan still writes the record after a comment of it was refused', async () => {
  world = await planWorld();
  assertRefused(await steps.comment(world.context, [String(PARENT), '--body-file', bodyFile(R1)]));

  const agreed = await agreeInChat(world.plan);

  assert.equal(agreed.ok, true);
  assert.equal(agreed.version, 1);
  assert.deepEqual(world.posted(), [R1]);
  const task = await noPlan();
  assert.deepEqual([task.inPlan, task.version, task.by], [true, 1, 'chat']);
});
