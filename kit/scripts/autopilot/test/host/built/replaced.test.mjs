import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { SETTINGS } from '../../../host/settings.mjs';
import { failure, replaceFs } from '../../service/state/support.mjs';
import { ARGS, UNCOVERED, configWith, hostedProject } from '../support.mjs';

const OLD = '{"permissions":{"deny":[]}}';
const BUILT_NAME = 'session-settings.json';

afterEach(() => useConfig(null));

/** A project whose settings are built, with an outside folder that holds `kept.json`. */
function project(merged = configWith({ tokenVariable: UNCOVERED })) {
  const found = hostedProject({ merged });
  const outside = join(dirname(found.root), 'outside');
  const kept = join(outside, 'kept.json');
  mkdirSync(outside);
  mkdirSync(found.stateDir);
  writeFileSync(kept, OLD);
  return { ...found, outside, kept, names: () => readdirSync(found.stateDir) };
}

/** Lets the rename over the built file fail with `code` for the first `fails` tries and reads the file at each. */
function failingRename(t, built, code, fails) {
  const seen = [];
  replaceFs(t, 'renameSync', (original) => (from, to) => {
    if (to !== built) return original(from, to);
    seen.push(readFileSync(built, 'utf8'));
    if (seen.length <= fails) throw failure(code);
    return original(from, to);
  });
  return seen;
}

for (const [name, plant] of [
  ['a link to a folder', ({ outside, built }) => symlinkSync(outside, built, 'junction')],
  ['a second name of another file', ({ kept, built }) => linkSync(kept, built)],
  ['a read-only file', ({ built }) => {
    writeFileSync(built, OLD);
    chmodSync(built, 0o444);
  }],
  ['a read-only second name of another file', ({ kept, built }) => { linkSync(kept, built); chmodSync(kept, 0o444); }],
]) {
  test(`${name} at the path is replaced by the built file, and what is outside is kept`, async () => {
    const found = project();
    plant(found);
    const keptMode = lstatSync(found.kept).mode;

    const answer = await found.hostSession(...ARGS);

    assert.equal(answer.settings, found.built);
    assert.equal(lstatSync(found.built).isFile(), true);
    assert.equal(readFileSync(found.built, 'utf8').includes(UNCOVERED), true);
    assert.equal(readFileSync(found.kept, 'utf8'), OLD);
    assert.equal(lstatSync(found.kept).mode, keptMode);
    assert.deepEqual(readdirSync(found.outside), ['kept.json']);
    assert.deepEqual(found.names(), [BUILT_NAME]);
    chmodSync(found.kept, 0o666);
  });
}

test('a folder at the path is refused at once, with no rename tried on it', async (t) => {
  const found = project();
  mkdirSync(found.built);
  const tried = [];
  replaceFs(t, 'renameSync', () => (from, to) => {
    tried.push(to);
    throw failure('EISDIR');
  });

  const answer = await found.hostSession(...ARGS);

  assert.equal(answer.ok, false);
  assert.deepEqual(tried, []);
  assert.deepEqual(found.names(), [BUILT_NAME]);
});

test('a target the system keeps busy for a moment is tried again and holds its old content until it is replaced', async (t) => {
  const found = project();
  writeFileSync(found.built, OLD);
  const seen = failingRename(t, found.built, 'EBUSY', 2);

  const answer = await found.hostSession(...ARGS);

  assert.equal(answer.settings, found.built);
  assert.deepEqual(seen, [OLD, OLD, OLD]);
  assert.equal(readFileSync(found.built, 'utf8').includes(UNCOVERED), true);
  assert.deepEqual(found.names(), [BUILT_NAME]);
});

test('a rename that fails refuses the session and leaves no temporary file', async (t) => {
  const found = project();
  writeFileSync(found.built, OLD);
  failingRename(t, found.built, 'ENOSPC', Infinity);

  const answer = await found.hostSession(...ARGS);

  assert.deepEqual(answer, { ok: false, reason: 'session-settings.json cannot be written (ENOSPC), so the session would run without a deny it needs: do not start it.' });
  assert.deepEqual(found.names(), [BUILT_NAME]);
});

test('a rename that fails with only a lifted ban to lose names the kit\'s file and removes the old one', async (t) => {
  const found = project(configWith({ bans: ['gh api'] }));
  writeFileSync(found.built, OLD);
  failingRename(t, found.built, 'ENOSPC', Infinity);

  const answer = await found.hostSession(...ARGS);

  assert.equal(answer.settings, SETTINGS);
  assert.deepEqual(answer.warnings, ['session-settings.json cannot be written (ENOSPC), so the ban on gh api stays.']);
  assert.equal(existsSync(found.built), false);
  assert.deepEqual(found.names(), []);
});
