process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { relatedDecisions } from '../../run/decisions/related.mjs';
import { steps } from '../../skill.mjs';
import { startedRun } from '../journal/support.mjs';
import { answerLiterally } from '../support/rest/literal.mjs';

let run;

afterEach(() => run.close());

const fileOf = (role) => join(run.folder, 'decisions', `${role}.md`);
const archiveOf = (role) => join(run.folder, 'decisions', 'archive', `${role}.md`);
const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
const D = '- D keeps the emulator awake\n';
const E = '- E uninstalls the flutter application during integration tests\n  and so never runs there\n';
const F = '- F signs the build\n';
const NAME_E = 'E uninstalls the flutter application during integration tests';
const TO = '.claude/agents/tester.md';

async function started() {
  run = await startedRun('2026-12-10T10:00:00.000Z');
  writeFileSync(fileOf('qa'), D + E + F);
  run.github.pulls[120] = { branch: 'core/x', state: 'MERGED' };
}

test('TC-promote-decisions-04 promoted moves one entry into the archive under its heading and leaves the others byte for byte', async () => {
  await started();
  mkdirSync(join(run.folder, 'decisions', 'archive'), { recursive: true });
  writeFileSync(archiveOf('qa'), '## Moved 2026-12-01\n- old\n');

  const result = await steps.promoted(run.context, ['qa', NAME_E, '--to', TO, '--pr', '120']);

  assert.equal(result.ok, true);
  assert.equal(read(fileOf('qa')), D + F);
  assert.equal(read(archiveOf('qa')), `## Moved 2026-12-01\n- old\n## Promoted 2026-12-10 to ${TO}\n${E}`);
  assert.deepEqual(relatedDecisions(run.context.root, 'Does the flutter application uninstall during integration tests?'), [NAME_E]);
});

test('TC-promote-decisions-04 promoted --drop archives the entry as dropped with no pull request lookup', async () => {
  await started();
  run.github.pulls = {};

  const result = await steps.promoted(run.context, ['qa', 'F signs the build', '--drop']);

  assert.equal(result.ok, true);
  assert.equal(read(fileOf('qa')), D + E);
  assert.equal(read(archiveOf('qa')), `## Dropped 2026-12-10\n${F}`);
});

test('TC-promote-decisions-05 promoted refuses and changes nothing when the pull request is not merged, unreadable or the call is wrong', async () => {
  await started();
  run.github.pulls[121] = { branch: 'core/y', state: 'OPEN' };
  run.github.pulls[122] = { branch: 'core/z', state: 'CLOSED' };
  writeFileSync(fileOf('qa'), `${D}${E}${F}- F signs the build\n`);
  const before = read(fileOf('qa'));
  const cases = [
    [['qa', NAME_E, '--to', TO, '--pr', '121'], /OPEN/],
    [['qa', NAME_E, '--to', TO, '--pr', '122'], /CLOSED/],
    [['qa', NAME_E, '--to', TO, '--pr', '999'], /Could not read pull request 999/],
    [['nobody', NAME_E, '--to', TO, '--pr', '120'], /Unknown role nobody/],
    [['qa', 'no such entry', '--to', TO, '--pr', '120'], /No entry/],
    [['qa', 'F signs the build', '--to', TO, '--pr', '120'], /2 entries/],
    [['qa', NAME_E, '--pr', '120'], /--to and --pr/],
    [['qa', NAME_E, '--to', TO], /--to and --pr/],
    [['qa', NAME_E, '--drop', '--pr', '120'], /--drop takes no/],
  ];

  for (const [args, reason] of cases) {
    const result = await steps.promoted(run.context, args);

    assert.equal(result.ok, false, args.join(' '));
    assert.match(result.reason, reason);
    assert.equal(read(fileOf('qa')), before);
    assert.equal(existsSync(archiveOf('qa')), false);
  }
});

test('TC-promote-decisions-06 the archive keeps Moved and Promoted blocks in time order and decide answers archived as before', async () => {
  run = await startedRun('2026-12-10T10:00:00.000Z');
  writeFileSync(fileOf('qa'), Array.from({ length: 40 }, (_, index) => `- entry ${index + 1}\n`).join(''));
  run.github.pulls[120] = { branch: 'core/x', state: 'MERGED' };

  const first = await steps.decide(run.context, ['new one', '--for', 'qa']);
  await steps.promoted(run.context, ['qa', 'entry 10', '--to', TO, '--pr', '120']);
  await steps.decide(run.context, ['newer one', '--for', 'qa']);
  const second = await steps.decide(run.context, ['newest one', '--for', 'qa']);

  assert.deepEqual(first.archived, [{ role: 'qa', path: archiveOf('qa'), entries: ['entry 1'] }]);
  assert.deepEqual(second.files, [{ role: 'qa', entries: 40, bytes: second.files[0].bytes }]);
  assert.equal(read(archiveOf('qa')), `## Moved 2026-12-10\n- entry 1\n## Promoted 2026-12-10 to ${TO}\n- entry 10\n## Moved 2026-12-10\n- entry 2\n`);
});

test('TC-rest-pull-reads-01 promoted reads the pull request through REST: merged promotes, open, closed and missing refuse and leave the file byte for byte', async () => {
  await started();
  Object.assign(run.github.pulls, { 121: { branch: 'core/y', state: 'OPEN' }, 122: { branch: 'core/z', state: 'CLOSED' } });
  const restRead = (pr) => `gh api repos/{owner}/{repo}/pulls/${pr}`;
  answerLiterally({ [restRead(120)]: { state: 'closed', merged: true }, [restRead(121)]: { state: 'open', merged: false }, [restRead(122)]: { state: 'closed', merged: false } });
  const before = readFileSync(fileOf('qa'));
  const refusals = [
    ['121', 'Pull request 121 is OPEN, not MERGED: the entry stays in its decisions file.'],
    ['122', 'Pull request 122 is CLOSED, not MERGED: the entry stays in its decisions file.'],
    ['999', 'Could not read pull request 999: gh: Not Found (HTTP 404)'],
  ];

  for (const [pr, reason] of refusals) {
    assert.deepEqual(await steps.promoted(run.context, ['qa', NAME_E, '--to', TO, '--pr', pr]), { ok: false, reason });
    assert.ok(readFileSync(fileOf('qa')).equals(before), pr);
  }
  const promoted = await steps.promoted(run.context, ['qa', NAME_E, '--to', TO, '--pr', '120']);

  assert.equal(promoted.ok, true);
  assert.equal(read(fileOf('qa')), D + F);
  assert.deepEqual(run.github.commands.filter((line) => /^gh (pr|issue) /.test(line)), []);
});
