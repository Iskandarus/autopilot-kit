import { TEMP } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { masker } from '../../../checks/remote/masker.mjs';
import { openLessons } from '../../../heavy/lessons/store.mjs';
import { runHooks, seenCheck } from '../../../heavy/run/record.mjs';
import { keptWords } from '../../../resources/secrets/words.mjs';
import { committedRepo } from '../../config/support.mjs';

const folder = (name) => mkdtempSync(join(TEMP, `${name}-`));
const project = (config) => committedRepo(folder('words'), { 'autopilot.config.json': JSON.stringify(config) });
const NAMED = { secretVariables: ['A', 'B'] };

test('the words of a run in a folder that is not there yet are kept by the repository it would be in', () => {
  const root = project(NAMED);
  assert.equal(keptWords(join(root, 'not', 'there'), { A: 's3cret' }).command(['psql', 's3cret']), 'psql <hidden>');
});

test('a value of one character is hidden and leaves the placeholder of another value whole', () => {
  const kept = keptWords(project(NAMED), { A: 'long-value', B: 'd' });
  assert.equal(kept.text('db long-value'), '<hidden>b <hidden>');
});

test('a text of a run cleaned twice is the text cleaned once', () => {
  const mask = masker();
  mask.hide('d');
  mask.hide('hidden');
  assert.equal(mask.clean(mask.clean('hidden d')), '<hidden> <hidden>');
});

test('a signed URL in a command is no value of the project and stays as it was given', () => {
  const kept = keptWords(project(NAMED), { A: 's3cret' });
  assert.equal(kept.command(['curl', 'https://x/y?X-Amz-Signature=5ec7']), 'curl https://x/y?X-Amz-Signature=5ec7');
});

test('a kind hides a value whose backslashes and doubled slashes it writes as single ones', () => {
  const root = project(NAMED);
  const kept = keptWords(root, { A: 'q\\w//z' });
  assert.equal(seenCheck('tool', ['login', 'q\\w//z'], { cwd: root, kept }).kind, 'run: tool login <hidden>/**');
});

for (const { name, config } of [{ name: 'no list', config: { secretVariables: 'A' } }, { name: 'a list that holds no name', config: { secretVariables: ['A', 7] } }]) {
  test(`secretVariables that is ${name} leaves the program and <hidden>, and no kind`, () => {
    const root = project(config);
    const kept = keptWords(root, { A: 's3cret' });
    const check = seenCheck('psql', ['s3cret'], { cwd: root, kept });
    assert.deepEqual([check.name, check.kind], ['run: psql <hidden>', null]);
    assert.deepEqual(kept.options({ what: 's3cret', holder: 'a' }), { what: '<hidden>', holder: 'a' });
  });
}

test('a repository git cannot read leaves the program and <hidden>', () => {
  const broken = folder('broken');
  mkdirSync(join(broken, '.git'));
  assert.equal(keptWords(broken, { A: 's3cret' }).command(['psql', 's3cret']), 'psql <hidden>');
});

test('the red files of a run are kept with the value hidden and forgotten once they pass alone', () => {
  const root = project(NAMED);
  const kept = keptWords(root, { A: 's3cret' });
  const lessons = openLessons(join(folder('lessons'), 'lessons.json'));
  const red = () => JSON.parse(readFileSync(join(lessons.file, '..', 'red.json'), 'utf8'));
  const ended = (args, end) => runHooks({ check: seenCheck('node', args, { cwd: root, kept }), lessons, kept }).onEnd({ ms: 1000, ...end });

  ended(['--test', '--db=s3cret'], { code: 1, output: { stdout: 'not ok 1 - test/s3cret/a.test.mjs\n' } });
  assert.deepEqual(red(), { 'run: node --test --db=<hidden>': ['test/<hidden>/a.test.mjs'] });

  ended(['--test', 'test/s3cret/a.test.mjs'], { code: 0, output: {} });
  assert.deepEqual(red(), {});
});
