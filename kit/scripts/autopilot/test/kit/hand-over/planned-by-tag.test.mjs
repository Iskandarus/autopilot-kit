import '../../support/temp.mjs';
import { KIT_AGENT, blobOf, cli, commitOf, installedProject, kitFileCount, linesOf, projectAtH0, projectCli, source, tempListing } from './fixture.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { commitAll, lockOf, sampleProject, sha256 } from '../support.mjs';

const H1_FILES = kitFileCount('h1');

function assertLockAt(root, tag) {
  const { source: locked, tag: lockedTag, commit } = lockOf(root);
  assert.deepEqual({ source: locked, tag: lockedTag, commit }, { source: source.url, tag, commit: commitOf(tag) });
}

function assertShipsTheAgentOfH1(root) {
  const agent = blobOf('h1', KIT_AGENT);
  assert.deepEqual(readFileSync(join(root, KIT_AGENT)), agent);
  assertLockAt(root, 'h1');
  const { files } = lockOf(root);
  assert.equal(files[KIT_AGENT], sha256(agent));
  assert.equal(Object.keys(files).length, H1_FILES);
}

test('TC-installer-hand-over-01 an update from h0 to h1 is planned by the installer of h1, which takes the kit agent the rules of h0 refuse', () => {
  const root = projectAtH0();
  const temp = tempListing();

  const result = cli(projectCli(root), ['update', '--ref', 'h1'], { cwd: root });

  assert.equal(result.code, 0, result.stderr);
  const lines = linesOf(result.stdout);
  assert.equal(lines[0], 'updated h0 -> h1: 1 changed, 1 added, 0 removed');
  assert.ok(lines.includes(`added ${KIT_AGENT}`), result.stdout);
  assert.equal(lines.at(-1), 'planned by the installer of h1');
  assertShipsTheAgentOfH1(root);
  assert.deepEqual(tempListing(), temp);
});

test('TC-installer-hand-over-01 an install run by the installer of a project at h0 into a fresh project is planned by the installer of h1', () => {
  const runner = projectAtH0();
  const root = sampleProject();
  const temp = tempListing();

  const result = cli(projectCli(runner), ['install', '--from', source.url, '--ref', 'h1', '--project', root], { cwd: root });

  assert.equal(result.code, 0, result.stderr);
  const lines = linesOf(result.stdout);
  assert.ok(lines[0].startsWith('installed h1: '), result.stdout);
  assert.equal(lines.at(-1), 'planned by the installer of h1');
  assertShipsTheAgentOfH1(root);
  assert.deepEqual(tempListing(), temp);
});

test('TC-installer-hand-over-06 a downgrade from h1 to h0 is planned by the installer of h0, which drops the kit agent', () => {
  const root = installedProject('h1');
  const temp = tempListing();

  const result = cli(projectCli(root), ['update', '--ref', 'h0'], { cwd: root });

  assert.equal(result.code, 0, result.stderr);
  const lines = linesOf(result.stdout);
  assert.equal(lines[0], 'updated h1 -> h0: 1 changed, 0 added, 1 removed');
  assert.ok(lines.includes(`removed ${KIT_AGENT}`), result.stdout);
  assert.equal(existsSync(join(root, KIT_AGENT)), false);
  assertLockAt(root, 'h0');
  assert.equal(lines.at(-1), 'planned by the installer of h0');
  assert.deepEqual(tempListing(), temp);
});

test('TC-installer-hand-over-06 an update of a project at h0 with an edited kit file is refused by the installer of h1', () => {
  const root = projectAtH0();
  appendFileSync(join(root, 'scripts/autopilot/skill.mjs'), '// edited in the project\n');
  commitAll(root, 'edit a kit file');
  const temp = tempListing();

  const result = cli(projectCli(root), ['update', '--ref', 'h1'], { cwd: root });

  assert.equal(result.code, 1, result.stdout);
  const errors = linesOf(result.stderr);
  assert.equal(errors[0], 'kit: update refused, nothing changed:');
  assert.ok(errors.includes('- scripts/autopilot/skill.mjs of the kit was edited in the project: its hash differs from the lock'), result.stderr);
  assert.ok(errors.some((line) => line.startsWith('a kit file is changed only in the kit')), result.stderr);
  assert.equal(linesOf(result.stdout).at(-1), 'planned by the installer of h1');
  assertLockAt(root, 'h0');
  assert.deepEqual(tempListing(), temp);
});
