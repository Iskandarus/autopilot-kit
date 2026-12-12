import { IMAGE } from './support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';

const IMPORTED = /\bfrom\s+['"]([^'"]+)['"]|^import\s+['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gm;

const importsOf = (file) => [...readFileSync(file, 'utf8').matchAll(IMPORTED)].map(([, ...names]) => names.find(Boolean));

/** The files the relative imports reach from `entry`, and the imports that are neither relative nor of the standard library. */
function reachedFrom(entry) {
  const files = new Set([entry]);
  const foreign = [];
  for (const file of files) {
    for (const name of importsOf(file)) {
      if (name.startsWith('.')) files.add(join(dirname(file), name));
      else if (!name.startsWith('node:')) foreign.push(name);
    }
  }
  return { files: [...files].map((file) => relative(IMAGE, file)).sort(), foreign };
}

function copiedBeside(entry) {
  const copies = [...readFileSync(join(IMAGE, 'Dockerfile'), 'utf8').matchAll(/^COPY (?:--\S+ )*(.+) (\S+)$/gm)].map(([, sources, target]) => ({ sources: sources.split(' '), target }));
  return copies.find(({ sources }) => sources.includes(entry));
}

test('TC-kit-check-image-06 the Dockerfile copies every file the entrypoint reaches beside it, and none lies outside the image folder', () => {
  const { files, foreign } = reachedFrom(join(IMAGE, 'entrypoint.mjs'));
  const { sources, target } = copiedBeside('entrypoint.mjs');
  assert.deepEqual(files, ['archive.mjs', 'command.mjs', 'entrypoint.mjs', 'failure.mjs']);
  assert.deepEqual(foreign, []);
  assert.deepEqual([...sources].sort(), files);
  assert.equal(target.endsWith('/'), true);
  assert.match(readFileSync(join(IMAGE, 'Dockerfile'), 'utf8'), new RegExp(`^ENTRYPOINT .*"${target}entrypoint\\.mjs"\\]$`, 'm'));
});
