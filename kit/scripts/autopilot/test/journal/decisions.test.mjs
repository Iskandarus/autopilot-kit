process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { startedRun } from './support.mjs';

let run;

afterEach(() => run.close());

const entries = (count) => Array.from({ length: count }, (_, index) => `- entry ${index + 1}\n`).join('');

test('TC-journal-per-session-04 the decisions step adds the 40th entry, refuses the 41st and an entry past 4096 bytes, and leaves the file byte-identical', async () => {
  run = await startedRun();
  writeFileSync(run.decisions, entries(39));

  const fortieth = await steps.decide(run.context, ['the 40th, kept as a decision']);
  const full = readFileSync(run.decisions, 'utf8');
  const fortyFirst = await steps.decide(run.context, ['one too many']);

  assert.equal(fortieth.ok, true);
  assert.equal(fortieth.files[0].entries, 40);
  assert.ok(full.endsWith('- the 40th, kept as a decision\n'));
  assert.equal(fortyFirst.ok, false);
  assert.equal(readFileSync(run.decisions, 'utf8'), full);

  writeFileSync(run.decisions, entries(3));
  const before = readFileSync(run.decisions, 'utf8');
  const long = await steps.decide(run.context, ['x'.repeat(5 * 1024)]);
  assert.equal(long.ok, false);
  assert.equal(readFileSync(run.decisions, 'utf8'), before);
});

test('TC-journal-per-session-04 an entry that takes the file to exactly 4096 bytes is added, one byte more is refused, and continuation lines belong to their entry', async () => {
  run = await startedRun();
  const room = 4096 - Buffer.byteLength('- first\n') - Buffer.byteLength('- \n');
  writeFileSync(run.decisions, '- first\n');

  const over = await steps.decide(run.context, ['y'.repeat(room + 1)]);
  const exact = await steps.decide(run.context, ['y'.repeat(room)]);

  assert.equal(over.ok, false);
  assert.equal(exact.ok, true);
  assert.equal(Buffer.byteLength(readFileSync(run.decisions, 'utf8')), 4096);

  writeFileSync(run.decisions, '');
  await steps.decide(run.context, ['a first line\nits second line']);
  await steps.decide(run.context, ['next']);
  assert.equal(readFileSync(run.decisions, 'utf8'), '- a first line\n  its second line\n- next\n');
});

const sized = (letter, bytes) => `- ${letter.repeat(bytes - 3)}\n`;

test('TC-decide-after-answers-04 a full decisions/common.md names the fewest oldest entries that make room, hands the new entry back and stays byte-identical', async () => {
  run = await startedRun();
  writeFileSync(run.decisions, entries(40));
  const before = readFileSync(run.decisions, 'utf8');

  const byCount = await steps.decide(run.context, ['new']);

  assert.equal(byCount.ok, false);
  assert.deepEqual(byCount.oldest, ['entry 1']);
  assert.equal(byCount.entry, 'new');
  assert.equal(readFileSync(run.decisions, 'utf8'), before);

  writeFileSync(run.decisions, sized('a', 2000) + sized('b', 1000) + sized('c', 1000));
  const bySize = await steps.decide(run.context, ['n'.repeat(197)]);

  assert.equal(bySize.ok, false);
  assert.deepEqual(bySize.oldest, ['a'.repeat(100)]);
  assert.equal(bySize.entry, 'n'.repeat(197));

  const alone = await steps.decide(run.context, ['z'.repeat(4096)]);

  assert.equal(alone.ok, false);
  assert.equal('oldest' in alone, false);
  assert.match(alone.reason, /shorten it/);
});
