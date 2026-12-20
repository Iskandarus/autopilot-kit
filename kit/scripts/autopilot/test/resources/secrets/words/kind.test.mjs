import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seenCheck } from '../../../../heavy/run/record.mjs';
import { keptWords } from '../../../../resources/secrets/words.mjs';
import { writeFiles } from '../../../config/support.mjs';
import { project } from './support.mjs';

const root = project({ variables: ['A', 'B'] });
writeFiles(root, { 'src/s3cret': 'a file\n', 'src/aa/bb': 'a file\n' });

/** The kind of `words` run in the root of the project while its secret A holds `value`, B being `other`. */
const kindOf = (words, value, { other, given } = {}) => seenCheck(words[0], words.slice(1), { cwd: root, given, kept: keptWords(root, { A: value, B: other }) }).kind;

const LOGIN = [
  { value: 'Xk9/aB3.qT', kind: 'run: tool login <hidden> **' },
  { value: 'Xk9/aB3*qT', kind: 'run: tool login <hidden> **' },
  { value: 'aa/../bb', kind: 'run: tool login <hidden> **' },
  { value: './aGVs/d29y', kind: 'run: tool login <hidden> **' },
  { value: 'Xk9\\aB3.qT', kind: 'run: tool login <hidden> **' },
  { value: 'q\\w//z', kind: 'run: tool login <hidden>/**' },
  { value: 'Xk9/aB3', kind: 'run: tool login <hidden>/**' },
  { value: 'Xk9*qT', kind: 'run: tool login *' },
  { value: 'aB3.qT', kind: 'run: tool login *' },
  { value: 's3cret', kind: 'run: tool login <hidden> **' },
];

for (const { value, kind } of LOGIN) {
  test(`the kind of a login with the value ${value} keeps no part of it`, () => assert.equal(kindOf(['tool', 'login', value], value), kind));
}

const INSIDE = [
  { words: ['pytest', 'test/Xk9/aB3.qT/x.test.mjs', 'lib/'], kind: 'run: pytest lib/** test/<hidden>/*' },
  { words: ['pytest', 'test/Xk9/aB3.qT', 'lib/'], kind: 'run: pytest lib/** test/<hidden>/**' },
  { words: ['pytest', 'a-Xk9/aB3.qT.txt'], kind: 'run: pytest *' },
  { words: ['node', './Xk9/aB3.qT'], kind: 'run: node <hidden>' },
  { words: ['pytest', '-q', '--db=Xk9/aB3.qT', 'lib/'], kind: 'run: pytest -q lib/**' },
];

for (const { words, kind } of INSIDE) {
  test(`the kind of "${words.join(' ')}" keeps no part of the value in it`, () => assert.equal(kindOf(words, 'Xk9/aB3.qT'), kind));
}

test('the kind of a command with two values keeps no part of either', () => {
  assert.equal(kindOf(['tool', 'login', 'Xk9/aB3.qT', 'out/mZ/pQ.rs'], 'Xk9/aB3.qT', { other: 'mZ/pQ.rs' }), 'run: tool login <hidden> out/<hidden>/**');
});

const SAME = [
  { name: 'an option that shares a folder name with its value', words: ['pytest', '-q', '--db=lib/key1', 'lib/'], value: 'lib/key1', kind: 'run: pytest -q lib/**' },
  { name: 'a file whose name is the value', words: ['pytest', 'src/s3cret'], value: 's3cret', kind: 'run: pytest src/*' },
  { name: 'a folder beside the value of another command', words: ['pytest', 'src/', 'Xk9/aB3.qT'], value: 'mZ/pQ.rs', kind: 'run: pytest Xk9/* src/**' },
];

for (const { name, words, value, kind } of SAME) {
  test(`the kind of ${name} is the one it has with no value known`, () => {
    assert.equal(kindOf(words, undefined), kind);
    assert.equal(kindOf(words, value), kind);
  });
}

test('a kind given by name is kept with the value hidden', () => {
  assert.equal(kindOf(['tool'], 'Xk9/aB3.qT', { given: 'login Xk9/aB3.qT' }), 'run: login <hidden>');
});

test('a value of the letters of its prefix leaves the prefix of a kind whole', () => {
  assert.equal(kindOf(['tool', 'login', 'run'], 'run'), 'run: tool login <hidden> **');
  assert.equal(kindOf(['tool', 'login', 'n: t'], 'n: t'), 'run: tool login **');
});

test('a command with no kind has none with a value that holds a slash', () => {
  assert.equal(kindOf(['bash', '-c', 'Xk9/aB3.qT'], 'Xk9/aB3.qT'), null);
});
