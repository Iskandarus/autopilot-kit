import { checkoutSource, installed, machine, node, placedLine, stampOf } from './support.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { inspectCopy } from '../../../resources/machine/copy.mjs';

const source = checkoutSource();
const treeOf = (place) => join(place.dir, 'autopilot-kit');
const listed = (place) => readdirSync(place.dir).sort();

function assertWhole(place, tag) {
  const found = inspectCopy(place.dir);
  assert.deepEqual([found.kind, found.tag, found.missing], ['kit', tag, []]);
  assert.equal(stampOf(place).tag, tag);
  assert.deepEqual(listed(place), ['autopilot-kit', 'resources.mjs']);
  const listing = node(place.entry, ['list', '--json'], { cwd: place.root, env: { AUTOPILOT_RESOURCES_DIR: place.root } });
  assert.deepEqual([listing.code, listing.stdout.trim()], [0, '[]'], listing.stderr);
}

test('the kit\'s entry left without its tree is the kit\'s copy with everything missing, and the next install places the copy', () => {
  const place = machine();
  installed(place, source);
  rmSync(treeOf(place), { recursive: true, force: true });

  const { result } = installed(place, source);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(result.lines.includes(placedLine('v11', place)), result.stdout);
  assertWhole(place, 'v11');
});

test('a swap that crashed between its renames gets its tree back, and the staging folders and temp files of crashed runs are removed', () => {
  const place = machine();
  installed(place, source, 'v12');
  renameSync(treeOf(place), `${treeOf(place)}.4242-0badc0de.old`);
  mkdirSync(join(`${treeOf(place)}.4243-deadbeef.new`, 'scripts'), { recursive: true });
  writeFileSync(join(`${treeOf(place)}.4243-deadbeef.new`, 'scripts', 'partial.mjs'), '// half written\n');
  writeFileSync(`${place.entry}.4244.cafe0123.tmp`, '// half written entry\n');

  const { result } = installed(place, source);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(result.lines.includes('machine command kept at v12, newer than v11'), result.stdout);
  assertWhole(place, 'v12');
});

test('leftovers of a crashed run beside a whole copy are removed and the copy stays current', () => {
  const place = machine();
  installed(place, source);
  mkdirSync(`${treeOf(place)}.4245-00c0ffee.old`);
  mkdirSync(`${treeOf(place)}.4246-0000beef.new`);
  writeFileSync(join(place.dir, 'mine.txt'), 'kept\n');

  const { result } = installed(place, source);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.lines.some((line) => line.startsWith('machine command')), false, result.stdout);
  assert.deepEqual(listed(place), ['autopilot-kit', 'mine.txt', 'resources.mjs']);
  assert.deepEqual([inspectCopy(place.dir).kind, inspectCopy(place.dir).missing], ['kit', []]);
});
