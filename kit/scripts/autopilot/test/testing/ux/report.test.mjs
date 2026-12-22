import { ISSUE, PR, UI_FILE, WAYS, notCheckedBy, report, uxWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

async function assertNothing(run, expected) {
  const before = world.traces();

  const answer = await run();

  assert.equal(answer.ok, false);
  for (const part of [expected].flat()) assert.ok(answer.reason.includes(part), answer.reason);
  assert.deepEqual(world.traces(), before);
  assert.deepEqual(world.stored(), []);
  assert.equal(world.hasFolder(), false);
}

const FAULTS = [
  { name: 'no line of UX-P01', content: report({ 'UX-P01': null }), named: 'UX-P01' },
  { name: 'the state passed', content: report({ 'UX-03': 'passed' }), named: ['UX-03', 'passed'] },
  { name: 'the state Pass', content: report({ 'UX-03': 'Pass' }), named: ['UX-03', 'Pass'] },
  { name: 'not checked with no reason', content: report({ 'UX-06': 'not checked' }), named: 'UX-06' },
  { name: 'not checked with an empty reason', content: report({ 'UX-06': 'not checked:' }), named: 'UX-06' },
  { name: 'not checked with a dash for a reason', content: report({ 'UX-06': 'not checked: -' }), named: 'UX-06' },
  { name: 'UX-02 twice', content: `${report()}UX-02: pass\n`, named: 'UX-02' },
  { name: 'the unknown rule UX-99', content: `${report()}UX-99: pass\n`, named: 'UX-99' },
  { name: 'a line of prose', content: `${report()}looks fine\n`, named: 'line 9' },
  { name: 'two faults', content: report({ 'UX-01': null, 'UX-04': 'ok' }), named: ['UX-01', 'UX-04'] },
  { name: 'nothing in it', content: '\n', named: ['UX-01', 'UX-P01'] },
];

for (const { way, options, prepare, give } of WAYS) {
  for (const { name, content, named } of FAULTS) {
    test(`TC-ux-report-gate-03 a report with ${name} given with ${way} pass is refused by name and nothing is recorded`, async () => {
      world = await uxWorld(options);
      prepare(world);

      await assertNothing(() => give(world, 'pass', content), named);
    });
  }
}

const RAW = [
  { way: 'test-done desktop', options: { testers: ['desktop'] }, prepare: () => world.inTest('desktop'), call: (...args) => world.call('test-done', 'desktop', ISSUE, 'pass', ...args) },
  { way: 'verdict', options: {}, prepare: () => {}, call: (...args) => world.call('verdict', PR, 'pass', world.head, ...args) },
];

for (const { way, options, prepare, call } of RAW) {
  test(`TC-ux-report-gate-03 a report file that is not there is refused by ${way} with its path`, async () => {
    world = await uxWorld(options);
    prepare();
    const path = join(world.base, 'gone.txt');

    await assertNothing(() => call('--ux-report', path), path);
  });

  for (const [name, args] of [['with no value', ['--ux-report']], ['with an empty value', ['--ux-report', '']], ['followed by another option', ['--ux-report', '--here']]]) {
    test(`TC-ux-report-gate-10 --ux-report ${name} is refused by ${way} and nothing is recorded`, async () => {
      world = await uxWorld(options);
      prepare();

      await assertNothing(() => call(...args), '--ux-report needs');
    });
  }

  test(`TC-ux-report-gate-10 --ux-report given twice is refused by ${way}`, async () => {
    world = await uxWorld(options);
    prepare();
    const path = world.reportFile(report());

    await assertNothing(() => call('--ux-report', path, '--ux-report', path), '--ux-report');
  });

  test(`TC-ux-report-gate-10 --ux-report in a project with no section ux is refused by ${way} and nothing is recorded`, async () => {
    world = await uxWorld({ ...options, ux: null });
    prepare();
    const path = world.reportFile(report());

    await assertNothing(() => call('--ux-report', path), 'no section ux');
  });
}

test('a passed test-done of a UI change with no report is refused and a failed one is not', async () => {
  world = await uxWorld({ testers: ['desktop'] });
  world.inTest('desktop');
  const before = world.traces();

  assert.deepEqual(await world.done('desktop', 'pass'), { ok: false, reason: `Issue ${ISSUE} touches the UI (${UI_FILE}), so a pass needs its UX report: add --ux-report <file>. Nothing is recorded.` });
  assert.deepEqual(world.traces(), before);

  assert.equal((await world.done('desktop', 'fail')).ok, true);
  assert.equal(world.events('qa').length, 1);
});

test('with the worktree of the task gone, a passed test-done of a UI change asks for its report and takes it', async () => {
  world = await uxWorld({ testers: ['desktop'] });
  world.inTest('desktop');
  world.take('desktop');
  rmSync(world.worktree, { recursive: true, force: true });

  await assertNothing(() => world.done('desktop', 'pass'), `touches the UI (${UI_FILE})`);
  const answer = await world.done('desktop', 'pass', report());

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(world.stored().length, 1);
});

test('a passed test-done is refused with the next step when neither the worktree nor the main folder can show the change', async () => {
  world = await uxWorld({ testers: ['desktop'] });
  world.inTest('desktop');
  world.take('desktop', 'f'.repeat(40));
  rmSync(world.worktree, { recursive: true, force: true });

  await assertNothing(() => world.done('desktop', 'pass'), ['cannot be read', 'git fetch origin', `status ${ISSUE} readytest`]);
});

for (const [name, args] of [['a mistyped option', ['fail', '--ux-reprot', 'report.txt']], ['a word too many', ['pass', 'now']]]) {
  test(`test-done with ${name} is refused with the usage and nothing is recorded`, async () => {
    world = await uxWorld({ testers: ['desktop'], ux: null });
    world.inTest('desktop');

    await assertNothing(() => world.call('test-done', 'desktop', ISSUE, ...args), '[--ux-report <file>]');
  });
}

const BROKEN = [['cut short', '{'], ['of another shape', '{"reports":[]}'], ['with a rule of no state', '{"reports":{"mobile":{"rules":{"UX-03":{}}}}}']];

for (const { way, options, prepare, give } of WAYS) {
  for (const [name, content] of BROKEN) {
    test(`a record ${name} is not written over by ${way}, which names it and records nothing`, async () => {
      world = await uxWorld(options);
      prepare(world);
      await give(world, 'fail', report({ 'UX-03': 'fail' }));
      prepare(world);
      const path = world.storedPath();
      writeFileSync(path, content);
      const before = world.traces();

      const answer = await give(world, 'pass', report());

      assert.equal(answer.ok, false, 'the record was written over');
      assert.ok(answer.reason.includes(path), answer.reason);
      assert.equal(readFileSync(path, 'utf8'), content);
      assert.deepEqual(world.traces(), before);
    });
  }
}

test('CRLF, a BOM, blank lines and notes after pass and fail are read', async () => {
  world = await uxWorld();
  const content = `\uFEFF${report({ 'UX-01': 'pass: the list and its editor' }).replaceAll('\n', '\r\n\r\n')}`;

  const answer = await world.verdict('pass', content);

  assert.equal(answer.ok, true, answer.reason);
  assert.deepEqual(answer.ux, { rules: 8, notChecked: notCheckedBy('reviewer') });
});

test('a verdict whose comment GitHub refused says that its report is kept', async () => {
  world = await uxWorld();
  world.github.failing.add('gh api --method POST');

  const answer = await world.verdict('fail', report({ 'UX-03': 'fail' }));

  assert.equal(answer.ok, false);
  assert.match(answer.reason, /The UX report is kept/);
  assert.match((await world.ready()).reason, /UX-03 \(reviewer\)/);
});
