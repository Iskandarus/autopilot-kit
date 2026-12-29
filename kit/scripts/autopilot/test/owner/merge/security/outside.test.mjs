import { russianFor } from '../../plan/chat/support.mjs';
import { HASHES, LISTED, MAY_AGREE, PATHS, SECURITY, SVC, SVC_FILE, pathsWorld, recordWith } from '../../plan/paths/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { FLOOR } from '../../../../owner/merge/paths.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const LOCK = { 'autopilot-kit.lock.json': JSON.stringify({ files: { 'kit/locked.md': 'a' } }) };

async function assertRefused(path, group, entry) {
  assert.deepEqual(await world.merge(), { ok: false, code: 'ownerPath', reason: `${path} is a path only the owner merges (${group}: ${entry})` });
  assert.deepEqual(world.puts(), []);
}

const FLOOR_NAMED = [
  { agreed: 'CLAUDE.md', path: 'CLAUDE.md', entry: 'CLAUDE.md' },
  { agreed: 'kit/locked.md', mainFiles: LOCK, path: 'kit/locked.md', entry: 'autopilot-kit.lock.json' },
  { agreed: '.githooks/', path: '.githooks/pre-commit', entry: '.githooks/' },
];

for (const { agreed, path, entry, mainFiles } of FLOOR_NAMED) {
  for (const listedToo of [false, true]) {
    test(`TC-agreed-security-paths-03 a record that names ${agreed}${listedToo ? ', a security path as well,' : ''} never lifts the floor of the kit`, async () => {
      world = await pathsWorld({ agreed: false, setting: MAY_AGREE, line: agreed, mainFiles, files: { [path]: 'changed' }, ...(listedToo ? { config: { securityPaths: [{ name: SECURITY, paths: [agreed] }] } } : {}) });
      world.say(recordWith(` ${agreed}`, { shown: agreed }));

      await assertRefused(path, FLOOR, entry);
    });
  }
}

for (const [name, lines] of [['only 502 names', { line: PATHS[0], other: SVC }], ['no task names', { line: null }]]) {
  test(`TC-agreed-security-paths-03 a security path ${name} goes to the owner`, async () => {
    world = await pathsWorld({ setting: MAY_AGREE, ...lines, files: { [SVC_FILE]: 'a' } });
    assert.equal(world.records().length, 1);

    await assertRefused(SVC_FILE, SECURITY, SVC);
  });
}

test('TC-agreed-security-paths-03 a file of a security pattern inside an agreed owner folder goes to the owner', async () => {
  world = await pathsWorld({ setting: MAY_AGREE, listed: ['certs/'], line: 'certs/', config: { securityPaths: [{ name: SECURITY, paths: [SVC, '**/*.pem'] }] }, files: { 'certs/a.pem': 'a' } });
  assert.equal(world.records().length, 1);

  await assertRefused('certs/a.pem', SECURITY, '**/*.pem');
});

test('TC-agreed-security-paths-03 kit/ is refused at the plan while autoMerge.ownerPaths holds it, as it holds a security path', async () => {
  world = await pathsWorld({ agreed: false, setting: MAY_AGREE, listed: [...LISTED, 'kit/'], line: 'kit/' });
  const given = russianFor({ ...HASHES, ownerPaths: { 501: ['kit/'] } });

  for (const way of ['--propose', '--agreed-in-chat']) {
    assert.deepEqual(await world.withFile(way, given), { ok: false, reason: 'Issue 501 names the owner path kit/, which is or holds a path only the owner merges (the service: kit/svc/): take it out of its Owner paths line' }, way);
  }
  assert.deepEqual(world.sent(), []);
  assert.deepEqual(world.records(), []);
});
