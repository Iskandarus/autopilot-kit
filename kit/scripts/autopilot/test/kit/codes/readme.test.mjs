import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { classify, readManifest } from '../../../kit/manifest.mjs';
import { readTag } from '../../../kit/source.mjs';
import { commitAll, kit, kitSource, sampleProject, tagCrafted } from '../support.mjs';
import { refusalOf } from './refusal.mjs';

const README = new URL('../../../../../../README.md', import.meta.url);

const source = kitSource();

/** The codes the table of the README section `## Refusal codes` names, in its order. */
function documentedCodes() {
  const text = readFileSync(README, 'utf8').replace(/\r\n/g, '\n');
  const section = text.slice(text.indexOf('\n## Refusal codes\n')).split(/\n## /)[1];
  return [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1]);
}

function thrownCodes() {
  const folder = () => mkdtempSync(join(TEMP, 'codes-tag-'));
  tagCrafted(source.bare, 'no-manifest', [{ path: 'autopilot-kit.json' }]);
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: source.bare, input: 'not a commit\n', encoding: 'utf8' }).trim();
  execFileSync('git', ['update-ref', 'refs/tags/blob-tag', blob], { cwd: source.bare });
  const manifest = readManifest(JSON.stringify({ files: ['scripts/'], seeds: ['scripts/a.mjs'] }));
  const refusals = [
    () => readTag('', 'v1', folder()),
    () => readTag(source.url, 'v1..x', folder()),
    () => readTag(pathToFileURL(join(TEMP, 'no-such-kit.git')).href, 'v1', folder()),
    () => readTag(source.url, 'blob-tag', folder()),
    () => readTag(source.url, 'v9', folder()),
    () => readTag(source.url, 'no-manifest', folder()),
    () => readManifest('{'),
    () => classify(manifest, [{ path: 'scripts/../x.mjs', mode: '100644', type: 'blob' }, { path: 'scripts/l.mjs', mode: '120000', type: 'blob' }]),
  ];
  return refusals.flatMap((action) => refusalOf(action).codes);
}

test('TC-kit-refusal-codes-06 the README names every code the kit throws once and no other, and update prints the refusal as before', () => {
  const documented = documentedCodes();

  assert.deepEqual([...new Set(documented)], documented);
  assert.deepEqual([...new Set(thrownCodes())].sort(), [...documented].sort());

  const root = sampleProject();
  assert.equal(kit(root, 'install', '--from', source.url, '--ref', 'v1').code, 0);
  commitAll(root, 'install the kit at v1');

  const result = kit(root, 'update', '--ref', 'v9');

  assert.equal(result.code, 1, result.stdout);
  assert.deepEqual(result.stderr.trim().split(/\r?\n/), ['kit: update refused, nothing changed:', `- the tag v9 does not exist in ${source.url}`]);
});
