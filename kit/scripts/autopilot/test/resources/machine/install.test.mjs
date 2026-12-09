import { DROPPED_IN_V12, OWNER_FILES, QUEUE, checkoutSource, installed, kitWith, machine, placedLine, snapshot, stampOf } from './support.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const source = checkoutSource();
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const treeFile = (place, path) => join(place.dir, 'autopilot-kit', ...path.split('/'));

test('TC-machine-resources-command-01 install places the machine command beside the owner files, locks none of it, and a second install leaves it byte for byte', () => {
  const place = machine();
  mkdirSync(place.dir, { recursive: true });
  for (const [name, text] of Object.entries(OWNER_FILES)) writeFileSync(join(place.dir, name), text);

  const { root, result } = installed(place, source);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(result.lines.includes(placedLine('v11', place)), result.stdout);

  const stamp = stampOf(place);
  assert.equal(stamp.tag, 'v11');
  assert.ok(existsSync(place.entry));
  assert.ok(existsSync(treeFile(place, 'scripts/autopilot/resources/resources.mjs')));
  assert.equal(stamp.files['resources.mjs'], sha256(readFileSync(place.entry)));
  for (const [path, hash] of Object.entries(stamp.files)) assert.equal(sha256(readFileSync(join(place.dir, ...path.split('/')))), hash, path);
  for (const [path, bytes] of Object.entries(source.tree)) assert.equal(stamp.files[`autopilot-kit/${path}`], sha256(bytes), path);
  assert.equal(Object.keys(stamp.files).length, Object.keys(source.tree).length + 1);
  assert.equal(Object.keys(stamp.files).some((path) => /\/(test|live)\/|\.test\.mjs$/.test(path)), false);
  for (const [name, text] of Object.entries(OWNER_FILES)) assert.equal(readFileSync(join(place.dir, name), 'utf8'), text, name);

  const locked = Object.keys(JSON.parse(readFileSync(join(root, 'autopilot-kit.lock.json'), 'utf8')).files);
  assert.equal(locked.some((path) => !path.startsWith('scripts/autopilot/') || path.includes('autopilot-kit/') || path.includes('stamp.json')), false);

  const before = snapshot(place.dir);
  const again = kitWith(place, root, 'install', '--from', source.url, '--ref', 'v11', '--project', root);
  assert.equal(again.code, 0, again.stderr);
  assert.ok(again.lines.includes('already at v11'), again.stdout);
  assert.deepEqual(snapshot(place.dir), before);
});

test('TC-machine-resources-command-03 the copy follows the newest tag any project installs and never goes back', () => {
  const place = machine();
  const first = installed(place, source);
  assert.equal(stampOf(place).tag, 'v11');

  const updated = kitWith(place, first.root, 'update', '--ref', 'v12');
  assert.equal(updated.code, 0, updated.stderr);
  assert.ok(updated.lines.includes(placedLine('v12', place)), updated.stdout);
  assert.equal(stampOf(place).tag, 'v12');
  assert.deepEqual(readFileSync(treeFile(place, QUEUE)), source.queueV12);
  assert.equal(existsSync(treeFile(place, DROPPED_IN_V12)), false);
  assert.equal(`autopilot-kit/${DROPPED_IN_V12}` in stampOf(place).files, false);

  const atV12 = snapshot(place.dir);
  const older = installed(place, source, 'v11').result;
  assert.equal(older.code, 0, older.stderr);
  assert.ok(older.lines.includes('machine command kept at v12, newer than v11'), older.stdout);
  assert.deepEqual(snapshot(place.dir), atV12);

  const withoutCommand = installed(place, source, 'v10').result;
  assert.equal(withoutCommand.code, 0, withoutCommand.stderr);
  assert.equal(withoutCommand.lines.some((line) => line.startsWith('machine command')), false, withoutCommand.stdout);
  assert.deepEqual(snapshot(place.dir), atV12);

  rmSync(place.entry);
  rmSync(join(place.dir, 'autopilot-kit'), { recursive: true });
  const again = kitWith(place, first.root, 'install', '--from', source.url, '--ref', 'v12', '--project', first.root);
  assert.equal(again.code, 0, again.stderr);
  assert.deepEqual(again.lines.filter((line) => /^already at|^machine command/.test(line)), ['already at v12', placedLine('v12', place)]);
  assert.equal(stampOf(place).tag, 'v12');
  assert.deepEqual(snapshot(place.dir), atV12);
});
