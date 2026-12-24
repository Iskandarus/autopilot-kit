import { CORE_REASON, ISSUE, NO_VERDICT, PR, lines, refusalOf, reviewWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ON } from '../merge/step/support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const FOUND = [
  { name: 'no verdict', found: NO_VERDICT, arrange: () => {} },
  {
    name: 'a pass and then a fail',
    found: 'the newest verdict is fail: fix it and review it again',
    arrange: async () => {
      await world.verdict('pass');
      await world.verdict('fail');
    },
  },
  {
    name: 'one more line after the pass',
    found: 'the change differs from the reviewed one: review it again',
    arrange: async () => {
      await world.verdict('pass');
      world.change({ 'kit/docs/y.md': 'y' });
    },
  },
  { name: "the Lead's pass", found: "the newest pass is the Lead's, and this change needs the reviewer", arrange: () => world.verdict('pass', '--by', 'lead') },
  {
    name: "the reviewer's pass and then the Lead's fail",
    found: 'the newest verdict is fail: fix it and review it again',
    arrange: async () => {
      await world.verdict('pass');
      await world.verdict('fail', '--by', 'lead');
    },
  },
];

for (const { name, found, arrange } of FOUND) {
  test(`TC-review-by-code-04 ready with ${name} refuses with what is missing and who reviews, and sends nothing`, async () => {
    world = await reviewWorld({ autoMerge: ON });
    await arrange();

    assert.deepEqual(await world.ready(), refusalOf(world.headNow(), found));

    assert.deepEqual(world.checksRun(), []);
    world.assertNothingSent();
    assert.equal((await world.merge()).ok, false);
    assert.deepEqual(world.puts(), []);
  });
}

test('TC-review-by-code-04 a change the Lead may review names the Lead and the option of its verdict', async () => {
  world = await reviewWorld({ files: { 'docs/new.md': lines(12) } });

  assert.deepEqual(await world.ready(), refusalOf(world.headNow(), NO_VERDICT, { who: 'the Lead', reason: '12 changed lines, no path the reviewer reviews and no security path', option: ' --by lead' }));
  world.assertNothingSent();
});

test('TC-review-by-code-04 a security path names the reviewer on the tier strong', async () => {
  world = await reviewWorld({ files: { 'kit/gate/a.mjs': 'one' } });

  assert.deepEqual(await world.ready(), refusalOf(world.headNow(), NO_VERDICT, { who: 'the reviewer on the tier strong', reason: 'kit/gate/a.mjs is a security path (the gates)' }));
});

const USAGE = { ok: false, reason: 'Usage: verdict <pr> pass|fail <head> [--by lead | --ux-report <file>]' };

for (const words of [['--by'], ['--by', 'reviewer'], ['--by', 'lead', '--by', 'lead'], ['--by', 'lead', 'now']]) {
  test(`verdict with ${words.join(' ')} is refused with the usage and posts nothing`, async () => {
    world = await reviewWorld();

    assert.deepEqual(await world.verdict('pass', ...words), USAGE);
    assert.deepEqual(world.github.comments.filter(({ issue }) => issue === PR), []);
  });
}

test("a UX report, which is the reviewer's, is refused beside --by lead", async () => {
  world = await reviewWorld({ ux: { paths: ['docs/ui/'] } });

  assert.deepEqual(await world.verdict('pass', '--by', 'lead', '--ux-report', 'report.txt'), USAGE);
  assert.match((await world.reviewer(ISSUE)).reason, new RegExp(CORE_REASON));
});
