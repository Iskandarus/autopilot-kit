import { TEMP, checkoutSource, installed, machine, snapshot } from './support.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const source = checkoutSource();
const refusedLine = (path) => `machine command not placed: ${path} is not the kit's`;

function installRefused(place, inTheWay, also = []) {
  const before = [snapshot(place.dir), ...also.map((folder) => snapshot(folder))];
  const { root, result } = installed(place, source);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(existsSync(join(root, 'autopilot-kit.lock.json')));
  assert.ok(result.lines.includes(refusedLine(inTheWay)), result.stdout);
  assert.deepEqual([snapshot(place.dir), ...also.map((folder) => snapshot(folder))], before);
}

test('TC-machine-resources-command-04 a resources.mjs with no stamp is not the kit\'s, and the install still succeeds', () => {
  const place = machine();
  mkdirSync(place.dir, { recursive: true });
  writeFileSync(place.entry, '// my own queue\n');
  installRefused(place, place.entry);
});

test('TC-machine-resources-command-04 a placed tree file edited by hand is not the kit\'s, and the install still succeeds', () => {
  const place = machine();
  installed(place, source);
  const edited = join(place.dir, 'autopilot-kit', 'scripts', 'autopilot', 'resources', 'queue.mjs');
  appendFileSync(edited, '// my change\n');
  installRefused(place, edited);
});

test('TC-machine-resources-command-04 a copy folder that is a junction or symlink is not the kit\'s, and neither it nor its target is written', () => {
  const place = machine();
  mkdirSync(place.dir, { recursive: true });
  const elsewhere = mkdtempSync(join(TEMP, 'elsewhere-'));
  writeFileSync(join(elsewhere, 'stamp.json'), '{ "tag": "v1", "files": {} }\n');
  writeFileSync(join(elsewhere, 'mine.txt'), 'kept\n');
  const link = join(place.dir, 'autopilot-kit');
  symlinkSync(elsewhere, link, 'junction');
  installRefused(place, link, [elsewhere]);
});

test('TC-machine-resources-command-04 a resources folder that is a junction is not the kit\'s, and a leftover in its target is left as it is', () => {
  const place = machine();
  const elsewhere = mkdtempSync(join(TEMP, 'elsewhere-'));
  const leftover = join(elsewhere, 'autopilot-kit.1234-0123abcd.old');
  mkdirSync(leftover);
  writeFileSync(join(leftover, 'mine.txt'), 'kept\n');
  symlinkSync(elsewhere, place.dir, 'junction');
  installRefused(place, place.dir, [elsewhere]);
});
