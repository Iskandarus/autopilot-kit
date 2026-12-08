import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { main } from '../../leftovers/leftovers.mjs';

const REFUSED_DEFAULT = 'still on disk: the removal was refused or not done';
const DEAD = 999999;
let counter = 0;

function machine(session = 'sess-1') {
  counter += 1;
  const dir = join(TEMP, `states-${counter}`);
  mkdirSync(dir, { recursive: true });
  const ledger = join(dir, 'leftovers.json');
  const state = { time: '2026-12-08T10:00:00.000Z', alive: (pid) => pid === process.pid };
  const call = (args, extra = {}) => {
    const lines = [];
    const env = { AUTOPILOT_RESOURCES_DIR: dir, CLAUDE_CODE_SESSION_ID: session, ...extra };
    const code = main(args, env, (text) => lines.push(text), (text) => lines.push(text), { now: () => new Date(state.time), alive: state.alive });
    return { code, out: lines.join('\n') };
  };
  return { dir, ledger, state, call, read: () => JSON.parse(readFileSync(ledger, 'utf8')), seed: (entries) => writeFileSync(ledger, JSON.stringify(entries, null, 2)) };
}

const folder = (name) => {
  counter += 1;
  const path = join(TEMP, `${name}-${counter}`);
  mkdirSync(path, { recursive: true });
  return path;
};
const entryOf = (path, extra = {}) => ({ path: resolve(path), kind: 'folder', holder: 'h', agent: 'a', project: 'p', why: '', keep: null, since: '2026-12-01T00:00:00.000Z', state: 'in use', session: 'sess-x', ...extra });

test('TC-leftovers-states-01 add records pid and task, leave marks left, done drops the entry once the path is gone', () => {
  const m = machine('sess-1');
  const path = folder('qa-1');
  const added = m.call(['add', path, '--holder', 'h', '--agent', 'a 1', '--project', 'p', '--pid', '4242', '--task', '106']);
  assert.equal(added.code, 0);
  const [entry] = m.read();
  assert.equal(entry.state, 'in use');
  assert.equal(entry.pid, 4242);
  assert.equal(entry.task, 106);
  assert.equal(entry.session, 'sess-1');

  const left = m.call(['leave', path, '--why', 'no longer used']);
  assert.equal(left.code, 0);
  assert.equal(JSON.parse(left.out).ok, true);
  const [after] = m.read();
  assert.equal(after.state, 'left');
  assert.equal(after.leftAt, '2026-12-08T10:00:00.000Z');

  rmSync(path, { recursive: true });
  const dropped = m.call(['done', path]);
  assert.deepEqual(JSON.parse(dropped.out), { ok: true, removed: resolve(path) });
  assert.deepEqual(m.read(), []);
});

test('TC-leftovers-states-02 done on a path still there records the refusal, its reason, writer and attempts', () => {
  const m = machine('sess-2');
  m.state.time = '2026-12-08T10:05:00.000Z';
  const path = folder('held');
  m.seed([entryOf(path, { pid: DEAD })]);
  const first = JSON.parse(m.call(['done', path, '--reason', 'access denied']).out);
  assert.equal(first.ok, false);
  assert.equal(first.reason, 'access denied');
  const [entry] = m.read();
  assert.equal(entry.state, 'refused');
  assert.deepEqual(entry.refusal, { reason: 'access denied', at: '2026-12-08T10:05:00.000Z', by: 'sess-2' });
  assert.equal(entry.refusedAt, '2026-12-08T10:05:00.000Z');
  assert.equal(entry.attempts, 1);
  m.call(['done', path, '--reason', 'access denied']);
  assert.equal(m.read()[0].attempts, 2);

  const reasonOf = (pid) => {
    m.seed([entryOf(path, ...(pid === undefined ? [] : [{ pid }]))]);
    m.call(['done', path]);
    return m.read()[0].refusal.reason;
  };
  assert.equal(reasonOf(process.pid), `held by process ${process.pid}`);
  assert.equal(reasonOf(DEAD), REFUSED_DEFAULT);
  assert.equal(reasonOf(undefined), REFUSED_DEFAULT);
});

test('TC-leftovers-states-02 an unknown path leaves the file byte for byte the same, and the writer is unknown without a session', () => {
  const m = machine();
  const path = folder('known');
  m.seed([entryOf(path)]);
  const before = readFileSync(m.ledger);
  for (const args of [['done', join(TEMP, 'nobody')], ['leave', join(TEMP, 'nobody')]]) {
    assert.deepEqual(JSON.parse(m.call(args).out), { ok: true, unknown: true });
    assert.deepEqual(readFileSync(m.ledger), before);
  }
  m.call(['done', path], { CLAUDE_CODE_SESSION_ID: undefined });
  assert.equal(m.read()[0].refusal.by, 'unknown');
});

test('TC-leftovers-states-02 leave keeps a refused entry refused, and done makes a left entry refused', () => {
  const m = machine();
  const path = folder('mixed');
  m.seed([entryOf(path, { state: 'refused', refusedAt: '2026-12-01T00:00:00.000Z' })]);
  m.call(['leave', path]);
  assert.equal(m.read()[0].state, 'refused');
  m.seed([entryOf(path, { state: 'left', leftAt: '2026-12-01T00:00:00.000Z' })]);
  m.call(['done', path]);
  const [entry] = m.read();
  assert.equal(entry.state, 'refused');
  assert.equal(entry.attempts, 1);
  m.seed([entryOf(path, { state: 'refused', refusedAt: '2026-12-01T00:00:00.000Z' })]);
  m.call(['done', path]);
  assert.equal(m.read()[0].attempts, 2);
});

test('TC-leftovers-states-03 list says for every entry whether it is in use, and filters by state', () => {
  const m = machine();
  const [a, b, c, d, e] = ['live', 'dead', 'nopid', 'left', 'gone'].map(folder);
  rmSync(e, { recursive: true });
  const entries = [
    entryOf(a, { pid: process.pid, project: 'p1' }),
    entryOf(b, { pid: DEAD, project: 'p1' }),
    entryOf(c, { project: 'p2' }),
    entryOf(d, { state: 'left', leftAt: '2026-12-02T00:00:00.000Z', project: 'p2' }),
    entryOf(e, { state: 'refused', refusedAt: '2026-12-02T00:00:00.000Z', session: undefined }),
  ];
  m.seed(entries);
  const listed = JSON.parse(m.call(['list']).out);
  assert.equal(listed.gone, 1);
  assert.deepEqual(listed.entries.map((x) => [x.inUse, x.inUseWhy]), [
    [true, `process ${process.pid} is running`],
    [false, `process ${DEAD} is gone`],
    [true, 'in use, no process recorded'],
    [false, 'left'],
  ]);
  assert.deepEqual(JSON.parse(m.call(['list', '--state', 'left']).out).entries.map((x) => x.path), [resolve(d)]);
  assert.equal(m.read().length, 4);

  const legacy = entryOf(a, { state: 'refused', refusedAt: '2026-12-02T00:00:00.000Z', session: undefined });
  m.seed([legacy, entryOf(b, { state: 'refused', project: 'other' }), entryOf(c)]);
  const before = readFileSync(m.ledger);
  const refused = JSON.parse(m.call(['list', '--state', 'refused', '--project', 'p']).out);
  assert.equal(refused.count, 1);
  assert.equal(refused.entries[0].inUse, false);
  assert.equal(refused.entries[0].inUseWhy, 'refused');
  assert.equal('refusal' in refused.entries[0], false);
  assert.deepEqual(readFileSync(m.ledger), before);
});

test('TC-leftovers-states-05 the reference, the usage and the skill line name the states and the flags', () => {
  const kit = join(import.meta.dirname, '..', '..', '..', '..', '.claude', 'skills', 'autopilot');
  const ledgerLine = readFileSync(join(kit, 'SKILL.md'), 'utf8').split('\n').find((line) => line.includes('leftovers.mjs'));
  const usage = machine().call([]);
  assert.equal(usage.code, 2);
  for (const [name, text] of [['reference', readFileSync(join(kit, 'references', 'leftovers.md'), 'utf8')], ['usage', usage.out], ['SKILL.md', ledgerLine]]) {
    for (const word of ['in use', 'left', 'refused', 'leave', '--pid', '--task', '--reason']) assert.ok(text.includes(word), `${name} lacks ${word}`);
  }
});
