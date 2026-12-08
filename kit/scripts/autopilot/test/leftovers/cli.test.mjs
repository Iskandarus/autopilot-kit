import { isFreshIso, machine, run, TEMP } from './support.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const WHO = ['--holder', 'agent-office-e7', '--agent', 'tester 71', '--project', 'autopilot-kit'];
const entryOf = (path, project, holder, extra = {}) => ({ path: resolve(path), kind: 'folder', holder, agent: 'a', project, why: '', keep: null, since: new Date().toISOString(), state: 'in use', ...extra });

test('TC-leftovers-command-01 add creates the ledger, replaces the same path and adds the session only when set', () => {
  const m = machine();
  const folder = join(TEMP, 'qa-clone');
  mkdirSync(folder);
  const first = run(m.dir, ['add', folder, ...WHO, '--why', 'QA clone'], { CLAUDE_CODE_SESSION_ID: 'sess-1111' });
  assert.equal(first.code, 0);
  assert.deepEqual(JSON.parse(first.out), { ok: true, added: resolve(folder) });
  const [entry, ...others] = m.read();
  assert.equal(others.length, 0);
  assert.deepEqual({ ...entry, since: undefined }, { path: resolve(folder), kind: 'folder', holder: 'agent-office-e7', agent: 'tester 71', project: 'autopilot-kit', why: 'QA clone', keep: null, since: undefined, state: 'in use', session: 'sess-1111' });
  assert.ok(isFreshIso(entry.since));
  run(m.dir, ['add', folder, ...WHO, '--keep', 'evidence for the owner'], { CLAUDE_CODE_SESSION_ID: undefined });
  const again = m.read();
  assert.equal(again.length, 1);
  assert.equal(again[0].keep, 'evidence for the owner');
  assert.equal('session' in again[0], false);
});

test('TC-leftovers-command-02 done on a removed path drops only its entry and keeps unknown keys', () => {
  const m = machine();
  const kept = [entryOf(join(TEMP, 'kept-a'), 'agent-office', 'h1'), entryOf(join(TEMP, 'kept-b'), 'autopilot-kit', 'h2', { note: 'mine' })];
  const gone = join(TEMP, 'qa-clone');
  rmSync(gone, { recursive: true, force: true });
  writeFileSync(m.ledger, JSON.stringify([kept[0], entryOf(gone, 'autopilot-kit', 'h1'), kept[1]]));
  const result = run(m.dir, ['done', join(TEMP, 'x', '..', 'qa-clone') + '/']);
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.out), { ok: true, removed: resolve(gone) });
  assert.deepEqual(m.read(), kept);
});

test('TC-leftovers-command-03 done on a path still there refuses it, and on an unknown path leaves the file as it is', () => {
  const m = machine();
  const there = join(TEMP, 'still-there');
  mkdirSync(there);
  writeFileSync(m.ledger, JSON.stringify([entryOf(there, 'autopilot-kit', 'h1')]));
  const refused = run(m.dir, ['done', there]);
  assert.equal(refused.code, 0);
  assert.deepEqual(JSON.parse(refused.out), { ok: false, left: resolve(there), reason: 'still on disk: the removal was refused or not done' });
  const [entry] = m.read();
  assert.equal(entry.state, 'refused');
  assert.ok(isFreshIso(entry.refusedAt));
  const before = readFileSync(m.ledger);
  const unknown = run(m.dir, ['done', join(TEMP, 'nobody')]);
  assert.deepEqual(JSON.parse(unknown.out), { ok: true, unknown: true });
  assert.deepEqual(readFileSync(m.ledger), before);
});

test('TC-leftovers-command-04 list drops the gone paths and filters by project and holder', () => {
  const m = machine();
  const [a, c] = ['a', 'c'].map((name) => join(TEMP, `listed-${name}`));
  mkdirSync(a);
  mkdirSync(c);
  const entries = [entryOf(a, 'autopilot-kit', 'h1'), entryOf(join(TEMP, 'listed-b'), 'autopilot-kit', 'h1'), entryOf(c, 'agent-office', 'h2')];
  writeFileSync(m.ledger, JSON.stringify(entries));
  const byProject = JSON.parse(run(m.dir, ['list', '--project', 'autopilot-kit']).out);
  assert.equal(byProject.count, 1);
  assert.equal(byProject.gone, 1);
  assert.deepEqual(byProject.entries.map(({ inUse, inUseWhy, ...entry }) => entry), [entries[0]]);
  assert.deepEqual(m.read(), [entries[0], entries[2]]);
  assert.deepEqual(JSON.parse(run(m.dir, ['list', '--holder', 'h2']).out).entries.map(({ inUse, inUseWhy, ...entry }) => entry), [entries[2]]);
});

test('TC-leftovers-command-06 an unreadable ledger is refused and left byte for byte, and add without a path prints the usage', () => {
  for (const text of ['[{', '{"a":1}', '  \n']) {
    const m = machine();
    writeFileSync(m.ledger, text);
    for (const args of [['add', join(TEMP, 'x'), ...WHO], ['done', join(TEMP, 'x')], ['list']]) {
      const result = run(m.dir, args);
      assert.equal(result.code, 1, `${args[0]} on ${JSON.stringify(text)}`);
      assert.ok(result.err.includes(m.ledger), result.err);
      assert.equal(readFileSync(m.ledger, 'utf8'), text);
    }
    assert.deepEqual(m.files(), ['leftovers.json']);
  }
  const usage = run(machine().dir, ['add']);
  assert.equal(usage.code, 2);
  assert.match(usage.out, /^usage: add <path>/);
});

