import { TEMP } from '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { modesIn } from '../../../../kit/git.mjs';
import { comparedWithTags } from '../../../../kit/in-way/shipped.mjs';
import { kitSource, tagCrafted } from '../../support.mjs';

const FILE = '100644';
const LINK = '120000';
const CYRILLIC = '\u0444\u0430\u0439\u043b 1.mjs';
const NOT_UTF8 = Buffer.from([0x61, 0xff]);
const REPLACEMENT = 'a\ufffd';

const latin1 = (name) => Buffer.from(name).toString('latin1');

for (const { hash, bytes } of [{ hash: 'sha1', bytes: 20 }, { hash: 'sha256', bytes: 32 }]) {
  const entry = (mode, name) => Buffer.concat([Buffer.from(`${mode} `), Buffer.from(name), Buffer.alloc(1), Buffer.alloc(bytes, 0x20)]);
  const modesOf = (...parts) => [...modesIn({ id: 'a'.repeat(bytes * 2), type: 'tree', content: Buffer.concat(parts) })];

  test(`the first entry of a name a ${hash} tree holds twice gives its mode`, () => {
    assert.deepEqual(modesOf(entry(LINK, 'a'), entry(FILE, 'a'), entry(FILE, 'b')), [['a', LINK], ['b', FILE]]);
  });

  test(`a name of a ${hash} tree that is not UTF-8 is not taken for another name`, () => {
    assert.deepEqual(modesOf(entry(LINK, REPLACEMENT), entry(FILE, NOT_UTF8)), [[latin1(REPLACEMENT), LINK], [latin1(NOT_UTF8), FILE]]);
  });

  test(`a Cyrillic name with a space in a ${hash} tree is read whole`, () => {
    assert.deepEqual(modesOf(entry(FILE, CYRILLIC), entry(LINK, 'b')), [[latin1(CYRILLIC), FILE], ['b', LINK]]);
  });

  const tails = [
    { name: 'no space', tail: Buffer.from('zz') },
    { name: 'a NUL before the space', tail: Buffer.concat([Buffer.from('zz\0'), entry(FILE, 'b')]) },
    { name: 'no NUL', tail: Buffer.from(`${FILE} b`) },
    { name: 'an id one byte short', tail: entry(FILE, 'b').subarray(0, -1) },
  ];
  for (const { name, tail } of tails) {
    test(`a ${hash} tree whose last entry has ${name} gives no entry`, () => {
      assert.deepEqual(modesOf(entry(FILE, 'a'), tail), []);
    });
  }
}

test('a file with a Cyrillic name and a space counts as shipped by the tag that holds its text', () => {
  const path = `scripts/autopilot/${CYRILLIC}`;
  const source = kitSource();
  tagCrafted(source.bare, 'v6', [{ path, text: 'shipped' }]);

  const { tagOf, notCompared } = comparedWithTags(source.url, mkdtempSync(join(TEMP, 'compared-')), [{ path, bytes: Buffer.from('shipped') }]);

  assert.deepEqual([[...tagOf], notCompared], [[[path, 'v6']], null]);
});
