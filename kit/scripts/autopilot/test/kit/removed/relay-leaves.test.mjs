import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { kitRepository } from '../../release/source/kit-repository.mjs';
import { git, install, lockOf as lockOfRelease, releaseSource, sampleProject as releaseProject } from '../../release/support.mjs';
import { commitAll, kit, lockOf, porcelain, sampleProject, snapshot } from '../support.mjs';

const RELAY_FILES = ['scripts/autopilot/relay.mjs', 'scripts/autopilot/relay/settings.mjs', 'scripts/autopilot/relay-drivers/fake-claude.mjs'];
const SETTINGS = 'scripts/autopilot/relay/settings.mjs';
const HEADER = 'kit: update refused, nothing changed:';
const WAYS = "a kit file is changed only in the kit: either make it a kit task, the same for every project, that reaches this project with a kit tag, or move the behaviour into the project's own files and put the kit file back as the kit ships it (see .claude/rules/autopilot-kit.md)";
const SKILL = 'scripts/autopilot/skill.mjs';

function source() {
  const work = join(mkdtempSync(join(TEMP, 'relay-leaves-work-')), 'kit');
  git(['clone', '-q', '--no-local', '--no-tags', kitRepository(), work], TEMP);
  git(['tag', 'v2', 'HEAD'], work);
  for (const path of RELAY_FILES) {
    mkdirSync(dirname(join(work, 'kit', path)), { recursive: true });
    writeFileSync(join(work, 'kit', path), `export const relay = '${path}';\n`);
  }
  git(['add', '-A'], work);
  git(['commit', '-q', '-m', 'v1'], work);
  git(['tag', 'v1', 'HEAD'], work);
  const bare = join(mkdtempSync(join(TEMP, 'relay-leaves-source-')), 'kit.git');
  git(['clone', '-q', '--bare', '--no-local', work, bare], TEMP);
  return { url: pathToFileURL(bare).href };
}

const shipped = source();

function projectAtV1() {
  const root = sampleProject();
  const installed = kit(root, 'install', '--from', shipped.url, '--ref', 'v1');
  assert.equal(installed.code, 0, installed.stderr);
  commitAll(root, 'install the kit at v1');
  return root;
}

const locksRelay = (path) => path === RELAY_FILES[0] || path.startsWith('scripts/autopilot/relay/') || path.startsWith('scripts/autopilot/relay-drivers/');

test('TC-relay-leaves-kit-01 the tagged HEAD installs no relay file, every import resolves to the lock, and the session side answers', () => {
  const root = releaseProject();
  const installed = install(root, releaseSource().url);
  assert.equal(installed.code, 0, installed.stderr);
  const locked = Object.keys(lockOfRelease(root).files);

  assert.ok(locked.includes(SKILL));
  assert.deepEqual(locked.filter(locksRelay), []);
  const known = new Set(locked);
  const unresolved = [];
  for (const path of locked.filter((entry) => entry.endsWith('.mjs'))) {
    for (const [, target] of readFileSync(join(root, path), 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const resolved = posix.normalize(posix.join(dirname(path), target));
      if (!known.has(resolved)) unresolved.push(`${path} -> ${resolved}`);
    }
  }
  assert.deepEqual(unresolved, []);

  const recover = () => JSON.parse(spawnSync(process.execPath, [join(root, SKILL), 'recover'], { cwd: root, encoding: 'utf8', windowsHide: true }).stdout);
  assert.deepEqual(recover(), { ok: false, reason: 'There is no open run journal: run start first.' });
  mkdirSync(join(root, '.autopilot'), { recursive: true });
  writeFileSync(join(root, '.autopilot', 'STOP'), '');
  assert.deepEqual(recover(), { ok: false, reason: 'There is no open run journal: run start first.', stop: 'graceful' });
});

test('TC-relay-leaves-kit-02 an update from v1 to v2 removes the three relay files and both folders', () => {
  const root = projectAtV1();
  for (const path of RELAY_FILES) assert.equal(existsSync(join(root, path)), true, path);

  const update = kit(root, 'update', '--ref', 'v2');

  assert.equal(update.code, 0, update.stderr);
  const lines = update.stdout.trim().split(/\r?\n/);
  assert.equal(lines[0], 'updated v1 -> v2: 0 changed, 0 added, 3 removed');
  for (const path of RELAY_FILES) assert.ok(lines.some((line) => line.trim() === `removed ${path}`), path);
  for (const path of [...RELAY_FILES, 'scripts/autopilot/relay', 'scripts/autopilot/relay-drivers']) assert.equal(existsSync(join(root, path)), false, path);
  const lock = lockOf(root);
  assert.equal(lock.tag, 'v2');
  assert.deepEqual(Object.keys(lock.files).filter((path) => RELAY_FILES.includes(path)), []);
});

const refusals = [
  { name: 'edited', arrange: (root) => appendFileSync(join(root, SETTINGS), 'export const local = true;\n'), cause: `- ${SETTINGS} of the kit was edited in the project: its hash differs from the lock`, restore: (root, original) => writeFileSync(join(root, SETTINGS), original) },
  { name: 'deleted', arrange: (root) => rmSync(join(root, SETTINGS)), cause: `- ${SETTINGS} of the kit was removed in the project`, restore: (root, original) => writeFileSync(join(root, SETTINGS), original) },
];

for (const example of refusals) {
  test(`TC-relay-leaves-kit-03 an update refuses over a relay file ${example.name} and changes nothing, and with the file put back it goes through`, () => {
    const root = projectAtV1();
    const original = readFileSync(join(root, SETTINGS), 'utf8');
    example.arrange(root);
    const files = snapshot(root);
    const status = porcelain(root);
    const temp = readdirSync(TEMP).sort();

    const refused = kit(root, 'update', '--ref', 'v2');

    assert.equal(refused.code, 1, refused.stdout);
    assert.deepEqual(refused.stderr.trim().split(/\r?\n/), [HEADER, example.cause, WAYS]);
    assert.deepEqual(snapshot(root), files);
    assert.deepEqual(porcelain(root), status);
    assert.deepEqual(readdirSync(TEMP).sort(), temp);

    example.restore(root, original);
    const updated = kit(root, 'update', '--ref', 'v2');

    assert.equal(updated.code, 0, updated.stderr);
    assert.equal(updated.stdout.split(/\r?\n/)[0], 'updated v1 -> v2: 0 changed, 0 added, 3 removed');
  });
}

test('TC-relay-leaves-kit-04 an update leaves the own file in the relay folder and the stopped marker of the host alone', () => {
  const root = projectAtV1();
  const own = join(root, 'scripts/autopilot/relay/own.mjs');
  const marker = join(root, '.autopilot/relay-stopped.json');
  writeFileSync(own, 'export const own = 1;\n');
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, '{"stopped":true}\n');

  const update = kit(root, 'update', '--ref', 'v2');

  assert.equal(update.code, 0, update.stderr);
  for (const path of RELAY_FILES) assert.equal(existsSync(join(root, path)), false, path);
  assert.equal(readFileSync(own, 'utf8'), 'export const own = 1;\n');
  assert.equal(readFileSync(marker, 'utf8'), '{"stopped":true}\n');
});
