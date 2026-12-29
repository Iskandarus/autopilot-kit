process.env.TZ = 'Asia/Tashkent';
import { LEAD, T } from '../card/support.mjs';
import { SVC } from '../paths/support.mjs';
import { recordOfVersion1 } from '../support.mjs';
import { F, bodyOf, pagePathsWorld, pageWorld, textOf, withPaths } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { projectName } from '../../../../config/active.mjs';
import { text } from '../../../../service/texts.mjs';

let world;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** Counts the comments of 500 at each file the step sends. */
function countingRecords() {
  const { service } = world.context;
  const seen = [];
  world.context.service = { ...service, sendFile: (...sent) => { seen.push(world.posted().length); return service.sendFile(...sent); } };
  return seen;
}

function assertPageOfVersion1({ name, caption, html }, security) {
  assert.equal(name, 'plan-500.html');
  assert.ok(textOf(bodyOf(html)).startsWith(text('planPageMetaVersion', { project: projectName(), plan: 500, version: 1, tasks: 2 })));
  assert.equal(caption, [text('planPageAgreedInChat', { plan: 500, title: T, version: 1, tasks: 2 }), LEAD, ...security, text('planPageOpen')].join('\n\n'));
}

const WORLDS = [
  { name: 'without owner paths, the record first', make: pageWorld, given: F, recordsBefore: 1, security: [] },
  { name: 'with a security path, the page first', make: pagePathsWorld, given: () => withPaths({ 501: [SVC] }), recordsBefore: 0, security: [text('planPageSecurity', { tasks: '501' })] },
];

for (const { name, make, given, recordsBefore, security } of WORLDS) {
  test(`TC-plan-as-page-05 a plan agreed in the chat ${name}, goes to the bot as one page, and the same call sends it again with no second record`, async () => {
    world = await make();
    const seen = countingRecords();

    const answer = await world.send('--agreed-in-chat', given());

    assert.deepEqual(answer, { ok: true, plan: 500, version: 1, tasks: 2, told: true });
    assert.deepEqual(seen, [recordsBefore]);
    assert.equal(world.posted().length, 1);
    if (recordsBefore === 1) assert.deepEqual(world.posted(), [recordOfVersion1()]);
    assert.equal(world.files().length, 1);
    assertPageOfVersion1(world.files()[0], security);

    assert.deepEqual(await world.send('--agreed-in-chat', given()), { ok: true, version: 1, again: true });
    assert.equal(world.files().length, 2);
    assert.deepEqual(world.files()[1], world.files()[0]);
    assert.equal(world.posted().length, 1);
    assert.deepEqual(world.notices(), []);
    assert.deepEqual(world.service.state.plans, []);
  });
}
