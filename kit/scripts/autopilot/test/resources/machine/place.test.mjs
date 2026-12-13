import { checkoutSource, checkoutTree, installed, machine, node, placedLine, sampleProject, stampOf } from './support.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { lockedKit } from '../../../resources/machine/place.mjs';
import { placeCopy, standing } from '../../../resources/machine/placement.mjs';

const source = checkoutSource();
const project = installed(machine(), source).root;
const placeCommand = join(project, 'scripts', 'autopilot', 'resources', 'machine', 'place.mjs');
const placeWith = (place, cwd = project) => node(placeCommand, [], { cwd, env: { AUTOPILOT_RESOURCES_DIR: place.root } });

test('the place command places the copy from the kit a project has installed, then finds it current', () => {
  const place = machine();
  const placed = placeWith(place);
  assert.equal(placed.code, 0, placed.stderr);
  assert.equal(placed.stdout.trim(), placedLine('v11', place));
  assert.equal(stampOf(place).tag, 'v11');
  assert.equal(stampOf(place).files['autopilot-kit/scripts/autopilot/resources/resources.mjs'] !== undefined, true);

  const again = placeWith(place);
  assert.equal(again.code, 0, again.stderr);
  assert.equal(again.stdout.trim(), `machine command already at v11: ${place.entry}`);
});

test('the place command exits 1 naming the reason when a file is in the way or the folder holds no kit', () => {
  const place = machine();
  mkdirSync(place.dir, { recursive: true });
  writeFileSync(place.entry, '// my own queue\n');
  const refused = placeWith(place);
  assert.equal(refused.code, 1);
  assert.equal(refused.stderr.trim(), `machine command not placed: ${place.entry} is not the kit's`);
  assert.equal(readFileSync(place.entry, 'utf8'), '// my own queue\n');

  const bare = sampleProject();
  const noKit = placeWith(machine(), bare);
  assert.equal(noKit.code, 1);
  assert.match(noKit.stderr, /^machine command not placed: no autopilot-kit\.lock\.json in /);
});

test('a kit file checked out with CRLF line ends is placed with the bytes the lock hashes', () => {
  const lock = JSON.parse(readFileSync(join(project, 'autopilot-kit.lock.json'), 'utf8'));
  const path = 'scripts/autopilot/resources/rules.mjs';
  const original = readFileSync(join(project, path));
  writeFileSync(join(project, path), original.toString('utf8').replace(/\n/g, '\r\n'));
  try {
    assert.deepEqual(lockedKit(project, lock).get(path), original);
  } finally {
    writeFileSync(join(project, path), original);
  }
});

test('a project\'s own queue command answers --run with exit 1 and the reason when its configuration is there but not valid', () => {
  const configFile = join(project, 'autopilot.config.json');
  const original = readFileSync(configFile);
  const place = machine();
  const ownCommand = join(project, 'scripts', 'autopilot', 'resources', 'resources.mjs');
  const cases = [['{ not json\n', /^resources run: autopilot\.config\.json: the file is not valid JSON\.$/], ['{}\n', /^resources run: autopilot\.config\.json: /]];
  try {
    for (const [text, reason] of cases) {
      writeFileSync(configFile, text);
      const named = node(ownCommand, ['run', 'cpu', '--run', 'test', '--cwd', '.'], { cwd: project, env: { AUTOPILOT_RESOURCES_DIR: place.root } });
      assert.equal(named.code, 1, named.stderr);
      assert.match(named.stderr.trim(), reason);
      assert.equal(existsSync(join(place.root, 'resources-in-use.json')), false);
    }
  } finally {
    writeFileSync(configFile, original);
  }
});

test('a newer release tag replaces the copy, an older one does not, and a tag that is not v<n> replaces none', () => {
  const cases = [['v11', 'v11', 'same'], ['v11', 'v12', 'newer'], ['v12', 'v11', 'older'], ['v9', 'v10', 'newer'], ['v11', 'v11-rc', 'unordered'], ['v11-rc', 'v3', 'newer']];
  for (const [placed, next, expected] of cases) assert.equal(standing(placed, next), expected, `${placed} -> ${next}`);
});

for (const [placed, next, expected] of [['v12', 'v12.0.1', 'newer'], ['v12.1', 'v12.0.9', 'older'], ['v12.9', 'v12.10', 'newer'], ['v12.1.1', 'v13', 'newer'], ['v12', 'v12.0.0', 'same'], ['v12.1', 'v12.1-rc', 'unordered'], ['v12-rc', 'v12.1', 'newer'], ['v12.0', 'v12', 'same'], ['v12.10.3', 'v12.9.20', 'older']]) {
  test(`TC-dotted-releases-03 ${placed} -> ${next} is ${expected}`, () => {
    assert.equal(standing(placed, next), expected);
  });
}

test('TC-dotted-releases-03 a copy at v12.1 is kept when v12.0.9 is placed, and v12.10 replaces v12.9', () => {
  const kit = new Map(Object.entries(checkoutTree()));
  const { dir } = machine();
  assert.equal(placeCopy('v12.1', kit, { dir }).status, 'placed');

  const older = placeCopy('v12.0.9', kit, { dir });
  assert.deepEqual([older.status, older.line], ['kept', 'machine command kept at v12.1, newer than v12.0.9']);

  assert.equal(placeCopy('v12.9', kit, { dir }).status, 'placed');
  const newer = placeCopy('v12.10', kit, { dir });
  assert.equal(newer.status, 'placed');
  assert.equal(stampOf({ stamp: join(dir, 'autopilot-kit', 'stamp.json') }).tag, 'v12.10');
});

test('TC-dotted-releases-04 a whole copy at v12 is current when v12.0.0 with the same files is placed, and no file changes', () => {
  const kit = new Map(Object.entries(checkoutTree()));
  const { dir, stamp } = machine();
  assert.equal(placeCopy('v12', kit, { dir }).status, 'placed');
  const before = readFileSync(stamp, 'utf8');

  const again = placeCopy('v12.0.0', kit, { dir });

  assert.equal(again.status, 'current');
  assert.equal(readFileSync(stamp, 'utf8'), before);
});
