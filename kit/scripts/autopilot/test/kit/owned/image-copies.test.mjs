import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { sandboxConfig, writeFiles } from '../../config/support.mjs';
import { MANIFEST_V1, SEEDS, commitAll, kit, lockOf, run, sampleProject, snapshot } from '../support.mjs';

const IMAGE = 'scripts/autopilot/checks/remote/image';
const ENTRYPOINT = `${IMAGE}/entrypoint.mjs`;
const NOTES = 'scripts/autopilot/checks/remote/image-notes.mjs';
const COPY = 'ops/image/entrypoint.mjs';
const CONFIG = 'autopilot.config.json';
const REMOTE_IMAGE = 'autopilot-check:1';
const WITH_REMOTE = { [CONFIG]: `${JSON.stringify({ ...sandboxConfig(), remote: { account: 'main', image: REMOTE_IMAGE } }, null, 2)}\n` };

const BASE = {
  'scripts/autopilot/gates.mjs': 'export const gates = 1;\n',
  [`${IMAGE}/Dockerfile`]: 'FROM node:22\n',
  [ENTRYPOINT]: 'export const entrypoint = 1;\n',
  [`${IMAGE}/failure.mjs`]: 'export const failure = 1;\n',
  [NOTES]: 'export const notes = 1;\n',
};

const imageLine = (paths, image) => `the check image's files changed: ${paths.join(', ')}; every image built from that folder, ${image}, is to be built again under a new tag, and copies of these files beside a Dockerfile are refreshed from the installed ones first (see The image in .claude/skills/autopilot/references/remote-checks.md)`;
const imageLines = (stdout) => stdout.split('\n').filter((line) => line.includes('check image'));

/** A bare kit source at `file://` whose tags follow one another: v1 is `BASE`, each later tag writes `files` and drops `drop` over the one before. */
function imageSource(...steps) {
  const work = mkdtempSync(join(TEMP, 'image-work-'));
  run(['init', '-q'], work);
  writeFiles(work, { 'autopilot-kit.json': JSON.stringify({ ...MANIFEST_V1, files: ['scripts/autopilot/'] }), ...BASE, ...SEEDS });
  commitAll(work, 'v1');
  run(['tag', 'v1'], work);
  steps.forEach(({ files = {}, drop = [] }, index) => {
    writeFiles(work, files);
    for (const path of drop) rmSync(join(work, path));
    commitAll(work, `v${index + 2}`);
    run(['tag', `v${index + 2}`], work);
  });
  const bare = join(mkdtempSync(join(TEMP, 'image-source-')), 'kit.git');
  run(['clone', '-q', '--bare', work, bare], TEMP);
  return pathToFileURL(bare).href;
}

const entrypointChanged = imageSource({ files: { [ENTRYPOINT]: 'export const entrypoint = 2;\n' } });

const steps = imageSource(
  { files: { 'scripts/autopilot/gates.mjs': 'export const gates = 2;\n' } },
  { files: { [`${IMAGE}/Dockerfile`]: 'FROM node:22-slim\n', [`${IMAGE}/extra.mjs`]: 'export const extra = 3;\n' }, drop: [`${IMAGE}/failure.mjs`] },
  { files: { [NOTES]: 'export const notes = 4;\n' } },
);

/** A committed project with the kit of `source` installed at `tag` and the files of `drop` removed after. */
function installedAt(source, tag, extra = {}, drop = []) {
  const root = sampleProject(extra);
  const installed = kit(root, 'install', '--from', source, '--ref', tag);
  assert.equal(installed.code, 0, installed.stderr);
  for (const path of drop) rmSync(join(root, path));
  commitAll(root, `install the kit at ${tag}`);
  return { root, installed };
}

test('TC-image-copies-named-01 an update that changes a file of the image folder names it in one line and leaves the project\'s copy alone', () => {
  const { root } = installedAt(entrypointChanged, 'v1', { [COPY]: BASE[ENTRYPOINT], ...WITH_REMOTE });
  const copyBefore = readFileSync(join(root, COPY));

  const updated = kit(root, 'update', '--ref', 'v2');

  assert.equal(updated.code, 0, updated.stderr);
  assert.equal(updated.stdout, `updated v1 -> v2: 1 changed, 0 added, 0 removed\nchanged ${ENTRYPOINT}\n${imageLine([ENTRYPOINT], REMOTE_IMAGE)}\n`);
  assert.deepEqual(readFileSync(join(root, COPY)), copyBefore);
  assert.equal(COPY in lockOf(root).files, false);
});

test('TC-image-copies-named-02 a run that leaves every file of the image folder alone prints no line of the check image', async (t) => {
  await t.test('an update from v1 to v2 that changes only scripts/autopilot/gates.mjs', () => {
    const { root, installed } = installedAt(steps, 'v1');
    assert.deepEqual(imageLines(installed.stdout), [], 'the install at v1');

    const updated = kit(root, 'update', '--ref', 'v2');

    assert.equal(updated.code, 0, updated.stderr);
    assert.equal(updated.stdout, 'updated v1 -> v2: 1 changed, 0 added, 0 removed\nchanged scripts/autopilot/gates.mjs\n');
    commitAll(root, 'update the kit to v2');

    const again = kit(root, 'update', '--ref', 'v2');

    assert.equal(again.code, 0, again.stderr);
    assert.equal(again.stdout, 'already at v2\n');
  });

  await t.test('an install at v1 that writes the image folder', () => {
    const { installed } = installedAt(steps, 'v1');

    assert.match(installed.stdout, /^installed v1: /);
    assert.deepEqual(imageLines(installed.stdout), []);
  });

  await t.test(`an update that changes only ${NOTES}`, () => {
    const { root } = installedAt(steps, 'v3');

    const updated = kit(root, 'update', '--ref', 'v4');

    assert.equal(updated.code, 0, updated.stderr);
    assert.equal(updated.stdout, `updated v3 -> v4: 1 changed, 0 added, 0 removed\nchanged ${NOTES}\n`);
  });
});

test('TC-image-copies-named-03 an update that changes, adds and removes files of the image folder names them all in one line in that order', () => {
  const { root } = installedAt(steps, 'v2', WITH_REMOTE);

  const updated = kit(root, 'update', '--ref', 'v3');

  assert.equal(updated.code, 0, updated.stderr);
  assert.deepEqual(imageLines(updated.stdout), [imageLine([`${IMAGE}/Dockerfile`, `${IMAGE}/extra.mjs`, `${IMAGE}/failure.mjs`], REMOTE_IMAGE)]);
  assert.equal(updated.stdout.trimEnd().split('\n').at(-1), imageLines(updated.stdout)[0]);
});

test('TC-image-copies-named-04 an update over a file of the image folder edited in the project is refused as before and prints no line of the check image', () => {
  const { root } = installedAt(entrypointChanged, 'v1');
  appendFileSync(join(root, ENTRYPOINT), 'export const local = true;\n');
  const before = snapshot(root);

  const updated = kit(root, 'update', '--ref', 'v2');

  assert.equal(updated.code, 1);
  assert.equal(updated.stdout, '');
  assert.ok(updated.stderr.split('\n').includes(`- ${ENTRYPOINT} of the kit was edited in the project: its hash differs from the lock`), updated.stderr);
  assert.deepEqual(imageLines(`${updated.stdout}${updated.stderr}`), []);
  assert.deepEqual(snapshot(root), before);
});

test('TC-image-rebuild-named-01 an update that changes a file of the image folder names the image of the remote section of a project with a plain image', () => {
  const { root } = installedAt(entrypointChanged, 'v1', WITH_REMOTE);

  const updated = kit(root, 'update', '--ref', 'v2');

  assert.equal(updated.code, 0, updated.stderr);
  assert.equal(updated.stdout, `updated v1 -> v2: 1 changed, 0 added, 0 removed\nchanged ${ENTRYPOINT}\n${imageLine([ENTRYPOINT], REMOTE_IMAGE)}\n`);
});

test('TC-image-rebuild-named-02 an update that changes a file of the image folder prints no line of the check image for a project with no remote section', async (t) => {
  for (const [example, drop] of [['a configuration without remote', []], [`no ${CONFIG}`, [CONFIG]]]) {
    await t.test(example, () => {
      const { root } = installedAt(entrypointChanged, 'v1', {}, drop);

      const updated = kit(root, 'update', '--ref', 'v2');

      assert.equal(updated.code, 0, updated.stderr);
      assert.equal(updated.stdout, `updated v1 -> v2: 1 changed, 0 added, 0 removed\nchanged ${ENTRYPOINT}\n`);
    });
  }
});

test('TC-image-rebuild-named-03 an update that changes only a file outside the image folder prints no line of the check image for a project with a remote section', async (t) => {
  await t.test('an update that changes only scripts/autopilot/gates.mjs', () => {
    const { root } = installedAt(steps, 'v1', WITH_REMOTE);

    const updated = kit(root, 'update', '--ref', 'v2');

    assert.equal(updated.code, 0, updated.stderr);
    assert.equal(updated.stdout, 'updated v1 -> v2: 1 changed, 0 added, 0 removed\nchanged scripts/autopilot/gates.mjs\n');
    assert.deepEqual(imageLines(updated.stdout), []);
  });

  await t.test(`an update that changes only ${NOTES}`, () => {
    const { root } = installedAt(steps, 'v3', WITH_REMOTE);

    const updated = kit(root, 'update', '--ref', 'v4');

    assert.equal(updated.code, 0, updated.stderr);
    assert.equal(updated.stdout, `updated v3 -> v4: 1 changed, 0 added, 0 removed\nchanged ${NOTES}\n`);
    assert.deepEqual(imageLines(updated.stdout), []);
  });
});
