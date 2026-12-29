process.env.TZ = 'Asia/Tashkent';
import { fileOf } from '../card/support.mjs';
import { agreeInChat } from '../chat/support.mjs';
import { D1, PARENT, planText, sha256 } from '../support.mjs';
import { D1R, NOW, RECORD, body501, inPlan, outside, refinedWorld, russianFile } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../../skill.mjs';
import { parseRefined } from '../../../../owner/plan/refined/record.mjs';

const COMMENT = `gh api --method POST repos/{owner}/{repo}/issues/${PARENT}/comments --input -`;

const UNCONFIRMED = /^The bot got the whole text, but GitHub did not confirm the comment, so whether the refinement is recorded is not known: make the same call again\..*nothing to record.*HTTP 50[23]/s;

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

async function recorded() {
  world = await refinedWorld();
  assert.equal((await world.refine()).ok, true);
  assert.deepEqual(await world.task(), inPlan({ change: 1 }));
}

const comment = () => world.github.comments.find(({ body }) => body === RECORD);

const EXAMPLES = [
  { name: '501 is edited once more', change: () => world.setBody(501, body501(`${D1R}\n- [ ] AC3: it is fast.`)), standing: outside('criteriaChanged') },
  { name: '501 is back at the agreed text', change: () => world.setBody(501, body501(D1)), standing: inPlan() },
  { name: 'the comment is edited', change: () => { comment().editedAt = '2026-12-21T10:00:01Z'; }, standing: outside('criteriaChanged') },
  { name: 'the comment is of another account', change: () => { comment().author = 'someone-else'; }, standing: outside('criteriaChanged') },
];

for (const { name, change, standing } of EXAMPLES) {
  test(`TC-refined-plan-tasks-06 after the record, when ${name}, 501 answers ${standing.reason ?? 'inPlan with no change'}`, async () => {
    await recorded();

    change();

    assert.deepEqual(await world.task(), standing);
  });
}

test('TC-refined-plan-tasks-06 version 2 agreed over another text ends the refinement of version 1', async () => {
  await recorded();
  world.setBody(501, body501(D1.replace('ok', 'fine')));
  assert.equal((await agreeInChat(world.plan)).version, 2);

  world.setBody(501, body501(D1R));

  assert.deepEqual(await world.task(), outside('criteriaChanged', 2));
});

for (const [name, record] of [['the record', RECORD], ['the record with CRLF line ends and a newline after', `${RECORD.replace(/\n/g, '\r\n')}\r\n`]]) {
  test(`TC-refined-plan-tasks-06 comment and edit-body refuse ${name} typed by hand and post nothing`, async () => {
    world = await refinedWorld();
    const before = world.github.issues[PARENT].body;

    for (const step of ['comment', 'edit-body']) {
      const answer = await steps[step](world.context, [String(PARENT), '--body-file', fileOf(record)]);

      assert.equal(answer.ok, false);
      assert.match(answer.reason, /plan <parent> --refined/);
    }
    assert.deepEqual(world.recorded(), []);
    assert.equal(world.github.issues[PARENT].body, before);
  });
}

test('TC-refined-plan-tasks-06 a notice the bot does not take leaves no record', async () => {
  world = await refinedWorld();
  world.context.service.notify = async () => 'failed';

  const answer = await world.refine();

  assert.equal(answer.ok, false);
  assert.match(answer.reason, /the refinement is not recorded/);
  assert.deepEqual(world.recorded(), []);
  assert.deepEqual(await world.task(), outside('criteriaChanged'));
});

test('a record GitHub does not confirm after the notice names what the bot got and is made by the same call again when it is not there', async () => {
  world = await refinedWorld();
  world.github.restFailures[COMMENT] = ['gh: Service Unavailable (HTTP 503)'];

  const answer = await world.refine();

  assert.equal(answer.ok, false);
  assert.match(answer.reason, UNCONFIRMED);
  assert.deepEqual([world.sent().length, world.recorded().length], [1, 0]);
  assert.equal((await world.refine()).change, 1);
  assert.deepEqual([world.sent().length, world.recorded()], [2, [RECORD]]);
});

test('a record GitHub took though its answer was lost is found by the same call, which sends and posts nothing', async () => {
  world = await refinedWorld();
  world.github.restFailures[COMMENT] = ['gh: Bad Gateway (HTTP 502)'];
  assert.match((await world.refine()).reason, UNCONFIRMED);
  world.say(RECORD);

  assert.match((await world.refine()).reason, /a refinement of it holds every open task as it reads now, so there is nothing to record/);

  assert.deepEqual([world.sent().length, world.recorded().length], [1, 1]);
  assert.deepEqual(await world.task(), inPlan({ change: 1 }));
});

test('a part of the text the bot does not take after an earlier one is named, and leaves no record', async () => {
  world = await refinedWorld();
  const answers = ['sent', 'failed'];
  world.context.service.notify = async () => answers.shift();

  const answer = await world.refine({ russian: russianFile({ doneWhen: NOW.repeat(90) }) });

  assert.match(answer.reason, /the refinement is not recorded: Part 2 of \d+/);
  assert.deepEqual(world.recorded(), []);
});

test('the first text agreed again in the chat after a refinement is a new version that ends it, and then the same agreement again', async () => {
  await recorded();
  world.setBody(501, body501(D1));

  assert.deepEqual(await agreeInChat(world.plan), { ok: true, plan: 500, version: 2, tasks: 2, told: true });
  assert.deepEqual(await agreeInChat(world.plan), { ok: true, version: 2, again: true });

  world.setBody(501, body501(D1R));
  assert.deepEqual(await world.task(), outside('criteriaChanged', 2));
});

test('a version agreed again over the first text ends the refinement too, whatever its number', async () => {
  await recorded();
  world.setBody(501, body501(D1));
  world.github.comments.push({ ...world.github.comments.find(({ body }) => body.startsWith('Plan agreed')) });

  world.setBody(501, body501(D1R));

  assert.deepEqual(await world.task(), outside('criteriaChanged'));
});

const lines = RECORD.split('\n');
const OTHER = 'f'.repeat(64);

const DOUBTFUL = {
  'of another version': RECORD.replace('version 1', 'version 2'),
  'over another Plan': RECORD.replace(sha256(planText()), OTHER),
  'from another agreed text': RECORD.replace(sha256(D1), OTHER),
  'of a task not in the plan': RECORD.replace('Reworded: 501', 'Reworded: 503'),
  'with one line that does not fit beside a good one': `${RECORD}\nReworded: 502 ${OTHER} ${sha256(D1R)}`,
};

const NO_RECORD = {
  'by the Lead': RECORD.replace('By: the reviewer', 'By: the Lead'),
  'with change 0': RECORD.replace('change 1', 'change 0'),
  'with a line after it': `${RECORD}\nAgreed.`,
  'with a newline after it': `${RECORD}\n`,
  'with a line before it': `Quoting:\n${RECORD}`,
  'with the same task twice': `${RECORD}\n${lines[4]}`,
  'with the tasks out of order': [...lines.slice(0, 4), lines[4].replace('501', '502'), lines[4]].join('\n'),
  'with no task': lines.slice(0, 4).join('\n'),
  'with one hash for both texts': RECORD.replace(sha256(D1R), sha256(D1)),
  'with the time in another form': RECORD.replace(' (09:30 UTC)', ''),
};

test('a refinement that is not exactly the text the kit writes is none', () => {
  assert.notEqual(parseRefined(RECORD), null);
  for (const [name, body] of Object.entries(NO_RECORD)) assert.equal(parseRefined(body), null, name);
});

for (const [name, body] of Object.entries({ ...DOUBTFUL, ...NO_RECORD })) {
  test(`a comment that is a refinement ${name} counts for nothing`, async () => {
    world = await refinedWorld();
    world.say(body);

    assert.deepEqual(await world.task(), outside('criteriaChanged'));
  });
}
