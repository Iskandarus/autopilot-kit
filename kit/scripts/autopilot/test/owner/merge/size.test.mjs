import { ON, assertCardAndRefusal, mergeWorld } from './step/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { MERGED_REF } from '../../../owner/merge/setting.mjs';
import { text } from '../../../service/texts.mjs';
import { wrapRunner } from '../../../shell.mjs';

const CODE = 'kit/lib/x.mjs';
const TESTS = 'kit/scripts/x-one.test.mjs';
const DOCUMENT = 'kit/docs/y.md';
const GENERATED = 'kit/gen/a.mjs';

const lines = (count) => Array.from({ length: count }, (_, at) => `line ${at + 1}`).join('\n');

const formWith = (folder) => ({ maxCodePoint: 126, maxFileLines: 350, maxFilesPerFolder: 7, docs: { folder, forbiddenExtensions: [] }, exemptions: [], owners: [], otherOwner: 'core' });
const TEST_FOLDERS = { testCases: { folders: ['kit/scripts/**/*.test.mjs'] } };
const LISTED = { ...TEST_FOLDERS, form: formWith('kit/docs/') };

const tooLarge = (code, limit, other) => `the change has ${code} changed lines of code, over the limit of ${limit}, and ${other} lines of tests, documents and generated files, which do not count`;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** The world of a merge whose configuration on origin/main names the test files and `kit/docs/`, with the given files changed. */
const sized = (files, { autoMerge = ON, config: settings = LISTED } = {}) => mergeWorld({ autoMerge, config: settings, files });

async function assertMergedBySession() {
  assert.deepEqual(await world.ready(), { ok: true, merge: 'session', head: world.head });
  assert.deepEqual(world.cards(), []);
  assert.equal((await world.merge()).merged, true);
}

async function assertTooLarge(code, limit, other) {
  assert.equal(await assertCardAndRefusal(world, { code: 'tooLarge', key: 'sessionMergeTooLarge', values: { code, limit, other } }), tooLarge(code, limit, other));
}

test('TC-code-line-limit-01 with no limit set a change of 290 lines of code, 700 of tests and 120 of documents is merged by the session', async () => {
  world = await sized({ [CODE]: lines(290), [TESTS]: lines(700), [DOCUMENT]: lines(120) }, { autoMerge: { enabled: true } });

  await assertMergedBySession();
});

const WITH_GENERATED = { generated: ['kit/gen/'] };
const UNCOUNTED = { [TESTS]: lines(900), [DOCUMENT]: lines(240), [GENERATED]: lines(100) };

test('TC-code-line-limit-02 800 lines of code beside 1240 that do not count are merged by the session', async () => {
  world = await sized({ ...UNCOUNTED, [CODE]: lines(800) }, { autoMerge: { enabled: true, ...WITH_GENERATED } });

  assert.equal((await world.ready()).merge, 'session');
});

test('TC-code-line-limit-02 801 lines of code beside 1240 that do not count go to the card, both numbers and the limit named', async () => {
  world = await sized({ ...UNCOUNTED, [CODE]: lines(801) }, { autoMerge: { enabled: true, ...WITH_GENERATED } });

  await assertTooLarge(801, 800, 1240);
});

const COUNTED = [
  { path: CODE },
  { path: 'kit/scripts/test/support.mjs' },
  { path: 'kit/README.md' },
  { path: 'kit/docs-tool/x.mjs', config: { ...TEST_FOLDERS, form: formWith('kit/docs') }, when: ' with form.docs.folder kit/docs' },
  { path: DOCUMENT, config: TEST_FOLDERS, when: ' with no form section' },
];

for (const { path, config: settings, when = '' } of COUNTED) {
  test(`TC-code-line-limit-03 61 lines in ${path}${when} count as code and are refused at the limit of 60`, async () => {
    world = await sized({ [path]: lines(61) }, { autoMerge: { ...ON, ...WITH_GENERATED }, config: settings });

    await assertTooLarge(61, 60, 0);
  });
}

for (const path of [TESTS, DOCUMENT, GENERATED]) {
  test(`TC-code-line-limit-03 61 lines in ${path} do not count and are merged by the session at the limit of 60`, async () => {
    world = await sized({ [path]: lines(61) }, { autoMerge: { ...ON, ...WITH_GENERATED } });

    await assertMergedBySession();
  });
}

test('TC-code-line-limit-04 a limit the project set lets 60 lines of code and 1 of tests through', async () => {
  world = await sized({ [CODE]: lines(60), [TESTS]: lines(1) });

  assert.equal((await world.ready()).merge, 'session');
});

test('TC-code-line-limit-04 a limit the project set refuses 61 lines of code at 60, not at 800', async () => {
  world = await sized({ [CODE]: lines(61) });

  await assertTooLarge(61, 60, 0);
});

test('TC-code-line-limit-05 the lists of the working copy leave nothing out of the count, only those of origin/main do', async () => {
  world = await sized({ [CODE]: lines(61) });
  useConfig({ ...config(), testCases: { ...config().testCases, folders: ['kit/lib/'] }, form: { ...config().form, docs: { ...config().form.docs, folder: 'kit/lib/' } }, autoMerge: { ...ON, ownerPaths: [], generated: ['kit/lib/'] } });

  await assertTooLarge(61, 60, 0);
});

/** Answers `step` with the read number `failing` of the configuration on origin/main failed, none for 0, and the number of its reads. */
async function withFailedRead(step, failing) {
  let reads = 0;
  const unwrap = wrapRunner((next, command, args, options) => {
    const isRead = command === 'git' && args[0] === 'show' && args[1] === `${MERGED_REF}:autopilot.config.json`;
    if (isRead) reads += 1;
    return isRead && reads === failing ? { ok: false, status: 128, timedOut: false, stdout: '', stderr: 'fatal: unable to read' } : next(command, args, options);
  });
  try {
    return { answer: await step(), reads };
  } finally {
    unwrap();
  }
}

test('a configuration on origin/main that cannot be read for the size limit answers unread, never the default limit', async () => {
  world = await sized({ [CODE]: lines(61) });
  const answers = [];
  for (let failing = 1, reached = true; reached; failing += 1) {
    const run = await withFailedRead(world.merge, failing);
    reached = run.reads >= failing;
    answers.push(run.answer);
  }

  assert.equal(answers.pop().code, 'tooLarge');
  assert.deepEqual(answers.pop(), { ok: false, code: 'unread', reason: 'The size limit of the configuration on origin/main cannot be read.' });
  assert.deepEqual(world.puts(), []);
});

test('a configuration on origin/main that cannot be read for the size limit makes ready post the card with unread', async () => {
  world = await sized({ [CODE]: lines(61) });
  const { answer: whole, reads } = await withFailedRead(world.ready, 0);
  assert.equal(whole.sessionMerge.code, 'tooLarge');

  let answer = whole;
  for (let failing = reads; failing > 0 && answer.sessionMerge?.code !== 'unread'; failing -= 1) ({ answer } = await withFailedRead(world.ready, failing));

  assert.equal(answer.ok, true, answer.reason);
  assert.deepEqual(answer.sessionMerge, { code: 'unread', reason: 'The size limit of the configuration on origin/main cannot be read.' });
  assert.equal(world.cards().at(-1).summary, `Adds x.\n${text('sessionMergeUnread')}`);
  assert.deepEqual(world.puts(), []);
});

test('TC-code-line-limit-05 a binary file refuses also among the documents, with its path on the card', async () => {
  const path = 'kit/docs/a.png';
  world = await sized({ [path]: 'image\0' });

  const reason = await assertCardAndRefusal(world, { code: 'tooLarge', key: 'sessionMergeBinary', values: { path } });

  assert.equal(reason, `${path} is a binary file, which the limit of 60 changed lines cannot count`);
});
