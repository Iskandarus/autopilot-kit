import '../../autopilot/test/support/temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { characterFindings } from '../characters.mjs';
import { readText } from './text.mjs';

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

test('TC-form-control-characters-06 reads a file with a NUL as binary only when its bytes are not UTF-8', () => {
  const root = process.env.TEMP;
  plantFile(root, 'tools/sample.wasm', Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0xff, 0xfe, 0x80]));
  plantFile(root, 'docs/notes.txt', Buffer.from([0xff, 0xfe, 0x61, 0x00, 0x0a, 0x00]));
  plantFile(root, 'lib/b.dart', Buffer.from([0x61, 0x00, 0x62, 0x0a, 0xd0, 0xb6]));
  plantFile(root, 'docs/latin.txt', Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
  assert.deepEqual(readText(root, 'tools/sample.wasm'), { binary: true });
  assert.deepEqual(readText(root, 'docs/notes.txt'), { binary: true });
  const dart = readText(root, 'lib/b.dart');
  assert.equal(typeof dart.text, 'string');
  assert.equal(dart.text.charCodeAt(1), 0);
  assert.equal(dart.text.charCodeAt(4), 0x436);
  assert.equal(typeof readText(root, 'docs/latin.txt').text, 'string');
});

test('TC-form-gitlink-04 reads a folder as a folder, an absent path as missing and a file as its text', () => {
  const root = process.env.TEMP;
  plantFile(root, 'vendor/lib/x.txt', 'x\n');
  plantFile(root, 'docs/a.md', 'a\n');
  assert.deepEqual(readText(root, 'vendor/lib'), { folder: true });
  assert.deepEqual(readText(root, 'vendor/absent'), { missing: true });
  assert.deepEqual(readText(root, 'docs/a.md'), { text: 'a\n' });
});
