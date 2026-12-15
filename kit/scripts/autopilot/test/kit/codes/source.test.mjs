import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { readTag } from '../../../kit/source.mjs';
import { kit, kitSource, porcelain, sampleProject, snapshot, tagCrafted } from '../support.mjs';
import { assertRefused } from './refusal.mjs';

const source = kitSource();

const folder = () => mkdtempSync(join(TEMP, 'codes-tag-'));

test('TC-kit-refusal-codes-01 readTag reads a tag and refuses a bad source or tag with its code and the cause of today', () => {
  assert.equal(readTag(source.url, 'v1', folder()).commit, source.commits.v1);

  assertRefused(() => readTag('', 'v1', folder()), 'bad-source-name', 'no source is named: give it with --from');
  assertRefused(() => readTag(source.url, 'v1..x', folder()), 'bad-tag-name', 'v1..x is not a tag name');
  assertRefused(() => readTag(source.url, 'v1/', folder()), 'bad-tag-name', 'v1/ is not a tag name');
  const missing = pathToFileURL(join(TEMP, 'no-such-kit.git')).href;
  assertRefused(() => readTag(missing, 'v1', folder()), 'source-unreadable', `the source ${missing} does not exist or cannot be read`);
  assertRefused(() => readTag(source.url, 'v9', folder()), 'tag-missing', `the tag v9 does not exist in ${source.url}`);
});

test('TC-kit-refusal-codes-02 a tag with no manifest is refused as manifest-missing after readTag has fetched it', () => {
  tagCrafted(source.bare, 'no-manifest', [{ path: 'autopilot-kit.json' }]);
  const into = folder();

  assertRefused(() => readTag(source.url, 'no-manifest', into), 'manifest-missing', `the tag no-manifest of ${source.url} holds no autopilot-kit.json`);
  assert.equal(existsSync(join(into, 'source.git')), true);
});

test('TC-kit-refusal-codes-05 a listed tag a later git call cannot read is refused as source-unreadable and install changes nothing', () => {
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: source.bare, input: 'not a commit\n', encoding: 'utf8' }).trim();
  execFileSync('git', ['update-ref', 'refs/tags/blob-tag', blob], { cwd: source.bare });

  assertRefused(() => readTag(source.url, 'blob-tag', folder()), 'source-unreadable', /^git (fetch|rev-parse) failed: /);

  const root = sampleProject();
  const files = snapshot(root);
  const status = porcelain(root);
  const temp = readdirSync(TEMP).sort();

  const result = kit(root, 'install', '--from', source.url, '--ref', 'blob-tag');

  assert.equal(result.code, 1, result.stdout);
  assert.equal(result.stderr.split(/\r?\n/)[0], 'kit: install refused, nothing changed:');
  assert.deepEqual(snapshot(root), files);
  assert.deepEqual(porcelain(root), status);
  assert.deepEqual(readdirSync(TEMP).sort(), temp);
});
