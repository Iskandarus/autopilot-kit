process.env.TZ = 'Asia/Tashkent';
import { fileOf } from '../card/support.mjs';
import { D1, sha256 } from '../support.mjs';
import { D1R, JUDGED, RUSSIAN, SOURCE, WHY, assertNothingRecorded, body501, judgedFile, refinedWorld, russianFile } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const EXAMPLES = [
  { name: 'no --judged', judged: () => null, reason: /issue 501 .*--judged <file>/ },
  { name: 'same: false', judged: () => judgedFile({ same: false, why: 'AC2 no longer covers a wrong type.' }), reason: /issue 501 .*AC2 no longer covers a wrong type\..*plan 500 --propose/ },
  { name: 'was is not the agreed text', judged: () => judgedFile({ was: D1.replace('ok', 'fine') }), reason: /issue 501 does not start from the Done when the owner agreed/ },
  { name: 'to is the hash of another text', judged: () => judgedFile({ to: sha256(D1) }), reason: /issue 501 is of another text/ },
  { name: '501 is missing from the file', judged: () => fileOf({ tasks: {} }), reason: /no judgement of issue 501/ },
];

for (const { name, judged, reason } of EXAMPLES) {
  test(`TC-refined-plan-tasks-02 a rewording of 501 is not recorded when ${name}`, async () => {
    world = await refinedWorld();

    const answer = await world.refine({ judged: judged() });

    await assertNothingRecorded(world, answer, reason);
    assert.deepEqual(answer.source, SOURCE);
  });
}

test('TC-refined-plan-tasks-02 a second rewording judged against the first one instead of the agreed text is not recorded', async () => {
  world = await refinedWorld();
  assert.equal((await world.refine()).change, 1);
  const later = D1R.replace('badInput', 'emptyInput');
  world.setBody(501, body501(later));

  const answer = await world.refine({ judged: judgedFile({ was: D1R, to: sha256(later) }), russian: russianFile({ to: sha256(later) }) });

  assert.equal(answer.ok, false);
  assert.match(answer.reason, /issue 501 does not start from the Done when the owner agreed/);
  assert.equal(world.sent().length, 1);
  assert.equal(world.recorded().length, 1);
  assert.equal((await world.task()).reason, 'criteriaChanged');
});

const DOUBTFUL = [
  { name: 'same is the word true', files: () => ({ judged: judgedFile({ same: 'true' }) }), reason: /did not find the new Done when of issue 501 the same/ },
  { name: 'same is missing', files: () => ({ judged: judgedFile({ same: undefined }) }), reason: /did not find/ },
  { name: 'the reason is blank', files: () => ({ judged: judgedFile({ why: ' ' }) }), reason: /gives no reason/ },
  { name: 'the entry is no object', files: () => ({ judged: fileOf({ tasks: { 501: true } }) }), reason: /does not start from/ },
  { name: 'the file judges a task that is not reworded', files: () => ({ judged: fileOf({ tasks: { 501: JUDGED, 502: JUDGED } }) }), reason: /judges issue 502/ },
  { name: 'the file is not JSON', files: () => ({ judged: fileOf('same') }), reason: /of --judged is not JSON/ },
  { name: 'the file is not there', files: () => ({ judged: `${judgedFile()}.gone` }), reason: /of --judged is not readable/ },
  { name: 'the Russian text leaves out the old text', files: () => ({ russian: russianFile({ was: undefined }) }), reason: /Missing: tasks\.501\.was\./ },
  { name: 'the Russian reason is in English', files: () => ({ russian: russianFile({ why: WHY }) }), reason: /Missing: tasks\.501\.why\./ },
  { name: 'the Russian text is of an earlier wording', files: () => ({ russian: russianFile({ to: sha256(D1) }) }), reason: /another version of tasks\.501\.to/ },
  { name: 'the Russian text holds a task not refined', files: () => ({ russian: fileOf({ title: RUSSIAN.title, tasks: { 501: RUSSIAN, 502: RUSSIAN } }) }), reason: /holds issue 502/ },
];

for (const { name, files, reason } of DOUBTFUL) {
  test(`a rewording of 501 is not recorded when ${name}`, async () => {
    world = await refinedWorld();

    await assertNothingRecorded(world, await world.refine(files()), reason);
  });
}
