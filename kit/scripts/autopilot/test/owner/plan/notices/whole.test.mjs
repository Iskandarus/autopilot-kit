process.env.TZ = 'Asia/Tashkent';
import { RU_PARTS, cardWorld, carriedText, fileOf } from '../card/support.mjs';
import { LETTER, arrivesWhole, ofLength, partsShown, serviceLength, withImplementation } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

const WORD = '\u0428\u0430\u0433';
const EMOJI = '\u{1f600}';
const SENT = { ok: true, plan: 500, version: 1, card: 1 };

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

async function proposed(given) {
  await world?.service.close();
  world = await cardWorld();
  assert.deepEqual(await world.proposeFile(fileOf(given)), SENT);
  return world.notices();
}

function assertWhole(notices, given) {
  assert.deepEqual(notices.filter((notice) => !arrivesWhole(notice)).map(serviceLength), []);
  assert.equal(partsShown(notices, given.title)?.join(''), carriedText(given));
}

const GROWING = {
  'lines with code and angle brackets': `${WORD}\n${Array(200).fill('- `kit/a.mjs` <b> & c').join('\n')}`,
  'one line of ampersands': `${WORD} ${'&'.repeat(3000)}`,
  'a fenced block over several notices': `${WORD}\n\`\`\`js\n${Array(200).fill('a < b && c').join('\n')}\n\`\`\``,
};

for (const [name, implementation] of Object.entries(GROWING)) {
  test(`TC-notice-parts-escaped-01 ${name}: every notice arrives whole, in order, before the card`, async () => {
    const given = withImplementation(implementation);

    const notices = await proposed(given);

    assertWhole(notices, given);
    assert.ok(notices.length > 1);
    const posts = world.service.state.requests.filter((request) => request.startsWith('POST '));
    assert.deepEqual(posts, [...notices.map(() => 'POST /api/notices'), 'POST /api/plans']);
  });
}

test('TC-notice-parts-escaped-02 a text in which nothing grows is split where it was', async () => {
  const parts = partsShown(await proposed(withImplementation(RU_PARTS.Implementation)));

  const lines = RU_PARTS.Implementation.split('\n');
  assert.equal(parts.length, 3);
  assert.equal(parts[0].length, 3482);
  assert.ok(parts[0].endsWith(`\n${lines[36]}\n`));
  assert.equal(parts[1].length, 3478);
  assert.ok(parts[1].startsWith(lines[37]) && parts[1].endsWith(`\n${lines[73]}\n`));
});

test('TC-notice-parts-escaped-02 a text of 3,500 characters goes in one notice and one of 3,501 in two', async () => {
  for (const [length, count] of [[3500, 1], [3501, 2]]) {
    const given = ofLength(length);
    assert.equal(carriedText(given).length, length);

    const notices = await proposed(given);

    assert.equal(notices.length, count);
    assertWhole(notices, given);
  }
});

test('TC-notice-parts-escaped-03 a notice the service counts at exactly 3,900 goes alone, and one more letter makes two', async () => {
  const [single, longer] = [3378, 3379].map((length) => ofLength(length, '&'.repeat(100)));
  assert.equal(carriedText(single).length, 3378);

  const alone = await proposed(single);
  assert.deepEqual(alone.map(serviceLength), [3900]);
  assertWhole(alone, single);

  const two = await proposed(longer);
  assert.equal(two.length, 2);
  assertWhole(two, longer);
});

test('TC-notice-parts-escaped-04 an emoji across the limit of a part stands whole in one notice', async () => {
  const given = withImplementation(`${LETTER.repeat(3486)}${EMOJI}${LETTER.repeat(100)}`);
  assert.equal(carriedText(given).slice(3499, 3501), EMOJI);

  const notices = await proposed(given);

  assert.ok(notices.every((notice) => notice.isWellFormed()));
  assert.equal(notices.filter((notice) => notice.includes(EMOJI)).length, 1);
  assertWhole(notices, given);
});
