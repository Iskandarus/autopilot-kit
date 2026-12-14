import '../../autopilot/test/support/temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { characterFindings } from '../characters.mjs';
import { readText } from './read.mjs';

const REPO_OPTIONS = { maxCodePoint: 126, rejectControl: true, permittedControls: '\t\r\n' };

function plantFile(root, file, bytes) {
  const absolute = join(root, file);
  mkdirSync(join(absolute, '..'), { recursive: true });
  writeFileSync(absolute, bytes);
}

test('TC-form-control-characters-01 reads a dart file git sees as binary only for a NUL and names the line, column and code point', () => {
  const root = process.env.TEMP;
  const examples = [
    [0x00, 'U+0000'],
    [0x01, 'U+0001'],
  ];
  for (const [code, point] of examples) {
    const file = `app/lib/sample-${code}.dart`;
    plantFile(root, file, Buffer.from(`a\nb\nc\nd\nconst label = "a${String.fromCharCode(code)}b";\n`, 'utf8'));
    const content = readText(root, file);
    assert.equal(content.binary, undefined);
    assert.deepEqual(characterFindings(file, content.text, REPO_OPTIONS), [`${file}:5:17 ${point} (control character)`]);
  }
});

test('TC-form-control-characters-03 does not read a png for control characters', () => {
  const root = process.env.TEMP;
  plantFile(root, 'docs/sample.png', Buffer.from([0x89, 0x50, 0x00, 0x01, 0x00]));
  assert.deepEqual(readText(root, 'docs/sample.png'), { binary: true });
});
