import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { classify, readManifest } from '../../../kit/manifest.mjs';
import { readTag } from '../../../kit/source.mjs';
import { kitSource, tagCrafted } from '../support.mjs';
import { assertRefused, refusalOf } from './refusal.mjs';

const INVALID = [
  ['{', 'autopilot-kit.json: the file is not valid JSON'],
  ['[]', 'autopilot-kit.json: the file must be an object'],
  ['{"files":["scripts/"],"extra":1}', 'autopilot-kit.json: extra is not a field'],
  ['{"root":"kit","files":["scripts/"]}', 'autopilot-kit.json: root must be a folder ending in /'],
  ['{"files":[]}', 'autopilot-kit.json: files must be a list of paths'],
  ['{"files":["**/*.x"]}', 'autopilot-kit.json: files holds a value that is not a path, a folder/ or folder/**/*suffix'],
];

test('TC-kit-refusal-codes-03 a manifest that is not valid is refused as manifest-invalid with the cause of today, read alone or through readTag', () => {
  for (const [bytes, cause] of INVALID) assertRefused(() => readManifest(Buffer.from(bytes)), 'manifest-invalid', cause);

  const source = kitSource();
  tagCrafted(source.bare, 'broken-manifest', [{ path: 'autopilot-kit.json', text: '{' }]);

  assertRefused(() => readTag(source.url, 'broken-manifest', mkdtempSync(join(TEMP, 'codes-tag-'))), 'manifest-invalid', 'autopilot-kit.json: the file is not valid JSON');
});

const manifest = readManifest(JSON.stringify({ files: ['scripts/'], seeds: ['scripts/a.mjs'] }));
const blob = (path, mode = '100644') => ({ path, mode, type: 'blob' });
const DOT_DOT = blob('scripts/../x.mjs');
const LINK = blob('scripts/l.mjs', '120000');
const GITLINK = { path: 'scripts/s', mode: '160000', type: 'commit' };

test('TC-kit-refusal-codes-04 classify gives each cause its own code in the order of the causes', () => {
  const sorted = (...entries) => () => classify(manifest, [blob('scripts/ok.mjs'), ...entries]);

  assertRefused(sorted(DOT_DOT), 'kit-path-unsafe', 'the source holds scripts/../x.mjs, which has an empty, . or .. part');
  assertRefused(sorted(LINK), 'kit-file-not-regular', 'the kit ships scripts/l.mjs as a symlink, not as a regular file');
  assertRefused(sorted(GITLINK), 'kit-file-not-regular', 'the kit ships scripts/s as mode 160000, not as a regular file');
  assertRefused(sorted(blob('scripts/a.mjs')), 'manifest-invalid', 'autopilot-kit.json: scripts/a.mjs is both a kit file and a seed');
  assertRefused(() => classify(manifest, [blob('docs/x.md'), blob('README.md')]), 'manifest-invalid', 'autopilot-kit.json: the files it names hold no file');

  const mixed = refusalOf(sorted(DOT_DOT, LINK));

  assert.deepEqual(mixed.codes, ['kit-path-unsafe', 'kit-file-not-regular']);
  assert.equal(mixed.code, 'kit-path-unsafe');
  assert.deepEqual(mixed.causes, ['the source holds scripts/../x.mjs, which has an empty, . or .. part', 'the kit ships scripts/l.mjs as a symlink, not as a regular file']);
});
