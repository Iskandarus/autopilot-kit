process.env.TZ = 'Asia/Tashkent';
import { RU_PARTS, T, cardWorld, carriedText, fileOf } from '../card/support.mjs';
import { LETTER, SOURCE, arrivesWhole, partsShown, withImplementation } from './support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

test('TC-notice-parts-escaped-05 a Russian title of 257 characters is refused with the current hashes, and nothing is sent or kept', async () => {
  world = await cardWorld();
  assert.equal((await world.propose()).ok, true);
  world.service.state.requests.length = 0;
  const state = readFileSync(world.stateFile, 'utf8');
  const given = { ...withImplementation(RU_PARTS.Implementation), title: T.padEnd(257, LETTER) };

  const answer = await world.proposeFile(fileOf(given));

  assert.deepEqual(answer, { ok: false, reason: 'The Russian title of plan 500 has 257 characters, and a notice takes 256, so nothing was sent.', source: SOURCE });
  assert.deepEqual(world.service.state.requests, []);
  assert.deepEqual(world.posted(), []);
  assert.equal(readFileSync(world.stateFile, 'utf8'), state);
});

test('TC-notice-parts-escaped-05 a Russian title of 256 characters that grow is sent, and every notice arrives whole', async () => {
  const given = { ...withImplementation(RU_PARTS.Implementation), title: `${LETTER}${'<'.repeat(255)}` };
  world = await cardWorld();

  assert.equal((await world.proposeFile(fileOf(given))).ok, true);

  assert.ok(world.notices().every(arrivesWhole));
  assert.equal(partsShown(world.notices(), given.title)?.join(''), carriedText(given));
});
