import assert from 'node:assert/strict';
import { test } from 'node:test';
import { taskReferences } from './task-references.mjs';

const hash = (digits) => `#${digits}`;
const found = (line) => taskReferences('file.md', line).map((finding) => finding.replace('file.md:1 ', ''));

test('an issue number is found in prose, after a colon or an equals sign, and in quotes or backticks', () => {
  for (const line of [
    `See ${hash(169)} first.`,
    `Merged (${hash(215)}).`,
    `- ${hash(178)} a parent`,
    `Closes: ${hash(123)}`,
    `issue: ${hash(123)}`,
    `x = ${hash(123)}`,
    `"${hash(123)}"`,
    `'${hash(123)}'`,
    `\`${hash(123)}\``,
    `color: ${hash(333)};`,
  ]) {
    assert.equal(found(line).length, 1, line);
  }
  const old = ['PHA', 3].join('-');
  assert.deepEqual(found(`Done in ${old}.`), [old]);
});

test('colours, entities, words, paths and Markdown anchors are not issue numbers', () => {
  for (const line of [
    'fill="#000"',
    'color: #003;',
    'background: #000000',
    'color: #fff;',
    'color: #0af;',
    'stroke="#A1B2C3"',
    '&#123;',
    'x#12',
    'a/#12',
    '[jump](#12)',
    '[part](#1-foo)',
  ]) {
    assert.deepEqual(found(line), [], line);
  }
});
