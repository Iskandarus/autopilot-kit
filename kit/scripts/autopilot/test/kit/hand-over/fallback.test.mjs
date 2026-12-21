import '../../support/temp.mjs';
import { INSTALLER, KIT_AGENT, TEMP, blobOf, cli, linesOf, projectAtH0, projectCli, tempListing } from './fixture.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runKit } from '../../../kit/kit.mjs';
import { lockOf, porcelain, snapshot } from '../support.mjs';

const OWNED_AGENT = `- the kit ships ${KIT_AGENT}, which the project owns`;
const byThis = (tag, reason) => `planned by this installer, not by the installer of ${tag}: ${reason}`;

function unchangedAfter(run) {
  const root = projectAtH0();
  const files = snapshot(root);
  const status = porcelain(root);
  const temp = tempListing();
  const result = run(root);
  assert.deepEqual(snapshot(root), files);
  assert.deepEqual(porcelain(root), status);
  assert.equal(lockOf(root).tag, 'h0');
  assert.deepEqual(tempListing(), temp);
  return result;
}

const update = (tag) => (root) => cli(projectCli(root), ['update', '--ref', tag], { cwd: root });

test('TC-installer-hand-over-04 an update to h1-old, which predates the hand-over, is planned and refused by the rules of h0', () => {
  const result = unchangedAfter(update('h1-old'));

  assert.equal(result.code, 1, result.stdout);
  assert.deepEqual(linesOf(result.stderr), ['kit: update refused, nothing changed:', OWNED_AGENT]);
  assert.equal(linesOf(result.stdout).at(-1), byThis('h1-old', 'it predates the hand-over'));
});

test('TC-installer-hand-over-04 an update to hs-old, which predates the hand-over, writes its installer without running it', () => {
  const root = projectAtH0();
  const temp = tempListing();

  const result = update('hs-old')(root);

  assert.equal(result.code, 0, result.stderr);
  const lines = linesOf(result.stdout);
  assert.equal(lines[0], 'updated h0 -> hs-old: 1 changed, 0 added, 1 removed');
  assert.deepEqual(readFileSync(join(root, INSTALLER)), blobOf('hs-old', INSTALLER));
  assert.doesNotMatch(result.stdout, /entrySha256/);
  assert.equal(lines.at(-1), byThis('hs-old', 'it predates the hand-over'));
  assert.deepEqual(tempListing(), temp);
});

test('TC-installer-hand-over-05 an update to hn, which ships no installer, is planned and refused by the rules of h0', () => {
  const result = unchangedAfter(update('hn'));

  assert.equal(result.code, 1, result.stdout);
  assert.ok(linesOf(result.stderr).includes(OWNED_AGENT), result.stderr);
  assert.equal(linesOf(result.stdout).at(-1), byThis('hn', 'it ships no installer'));
});

test('TC-installer-hand-over-05 an update whose hand-over cannot start its executable is planned by this installer', () => {
  const root = projectAtH0();
  const missing = join(TEMP, 'missing', 'node.exe');
  const temp = tempListing();

  const result = runKit(['update', '--ref', 'hs'], root, { executable: missing });

  assert.equal(result.code, 0, result.err.join('\n'));
  assert.equal(result.out[0], 'updated h0 -> hs: 2 changed, 1 added, 0 removed');
  assert.equal(result.out.at(-1), byThis('hs', `it could not be started (spawnSync ${missing} ENOENT)`));
  assert.deepEqual(tempListing(), temp);
});

test('TC-installer-hand-over-05 an installer of hb that starts and fails is the answer, with no fallback', () => {
  const result = unchangedAfter(update('hb'));

  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stderr, /boom from hb/);
  assert.equal(result.stdout, '');
});
