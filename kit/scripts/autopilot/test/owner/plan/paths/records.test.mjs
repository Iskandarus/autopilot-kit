process.env.TZ = 'Asia/Tashkent';
import { TEMP } from '../../../support/sandbox.mjs';
import { ISSUE, assertCardAndRefusal } from '../../merge/step/support.mjs';
import { PARENT, recordOfVersion1 } from '../support.mjs';
import { LINE, body501, bodyFenced, pathsWorld, recordWith, taskLine } from './support.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const SKILL_CHANGED = { 'kit/.claude/skills/a.md': 'A skill' };

for (const [name, body] of [['no Owner paths line', body501(null)], ['the line only inside a fence', bodyFenced()]]) {
  test(`TC-agreed-owner-paths-09 the six-line record of today and tasks with ${name} answer as before, and a skill changed still refuses with ownerPath`, async () => {
    world = await pathsWorld({ agreed: false, files: SKILL_CHANGED, bodies: { [ISSUE]: body } });
    world.say(recordOfVersion1());

    assert.deepEqual(await world.plan('--task', ISSUE), { ok: true, inPlan: true, plan: 500, version: 1, by: 'chat' });
    const reason = await assertCardAndRefusal(world, { code: 'ownerPath', key: 'sessionMergeOwnerPath', values: { path: 'kit/.claude/skills/a.md' } });
    assert.equal(reason, 'kit/.claude/skills/a.md is a path only the owner merges (autoMerge.ownerPaths: kit/.claude/)');
  });
}

test('TC-agreed-owner-paths-09 comment 500 refuses a record that names owner paths, whose line of 501 an older kit does not match', async () => {
  world = await pathsWorld();
  const [record] = world.records();
  assert.equal(record, recordWith(` ${LINE}`));
  const folder = mkdtempSync(join(TEMP, 'owner-paths-'));
  try {
    const file = join(folder, 'body.md');
    writeFileSync(file, `${record}\n`);

    const answer = await world.call('comment', PARENT, '--body-file', file);

    assert.equal(answer.ok, false);
    assert.ok(answer.reason.includes('plan agreement record'), answer.reason);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  assert.deepEqual(world.records(), [record]);
  const older = /^Task: [1-9]\d* [a-z][a-z0-9-]*\/[a-z0-9]+(?:-[a-z0-9]+)* [0-9a-f]{64}$/;
  assert.doesNotMatch(taskLine(record, 501), older);
  assert.match(taskLine(record, 502), older);
});

const MALFORMED = {
  'read kit/**': ['kit/**', ' kit/**'],
  'end with a comma and a space': [LINE, ` ${LINE}, `],
  'are joined by a comma alone': [LINE, ` ${LINE.replace(', ', ',')}`],
  'stand after two spaces': [LINE, `  ${LINE}`],
  'end with a space': [LINE, ` ${LINE} `],
  'hold an invisible character': [LINE, ` ${LINE.replace('skills', 'skills\u200b')}`],
};

for (const [name, [line, ending]] of Object.entries(MALFORMED)) {
  test(`TC-agreed-owner-paths-09 a record whose entries ${name} is no agreement`, async () => {
    world = await pathsWorld({ agreed: false, line });
    world.say(recordWith(ending));

    assert.deepEqual(await world.plan('--task', ISSUE), { ok: true, inPlan: false, reason: 'noPlan' });
  });
}
