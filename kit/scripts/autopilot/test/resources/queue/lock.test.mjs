import { queueFolder } from '../support.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { dropLock, takeLock } from '../../../resources/store.mjs';

const MINUTE = 60 * 1000;
const LIVE_OWNER_LIMIT_MS = MINUTE;
const goneOwner = () => spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;

class Waited extends Error {}

/** A synchronous fake clock for the lock: time starts at the real now and moves a second at each wait. */
function lockClock() {
  const start = Date.now();
  let time = start;
  return { start, now: () => time, wait: () => { time += 1000; } };
}

function lockIn(dir, owner, ageMs = 0) {
  const lock = join(dir, 'resources-in-use.json.lock');
  writeFileSync(lock, owner === null ? '' : JSON.stringify(owner));
  const at = (Date.now() - ageMs) / 1000;
  utimesSync(lock, at, at);
  return lock;
}

test('two takers that both find one gone owner\'s lock let only one of them in', () => {
  const dir = queueFolder();
  const lock = lockIn(dir, { pid: goneOwner() });
  const clock = lockClock();
  let firstLock = null;
  const onGone = () => {
    if (firstLock !== null) return;
    takeLock(lock, clock);
    firstLock = readFileSync(lock, 'utf8');
  };
  const wait = () => {
    throw new Waited();
  };
  assert.throws(() => takeLock(lock, { now: clock.now, wait, onGone }), Waited);
  assert.equal(readFileSync(lock, 'utf8'), firstLock);
  assert.deepEqual(readdirSync(dir), ['resources-in-use.json.lock']);
});

test('a lock whose owner is alive is kept for a minute, however old it is past ten seconds', () => {
  const dir = queueFolder();
  const lock = lockIn(dir, { pid: process.pid, nonce: 'aaaaaaaaaaaaaaaa' }, 20 * 1000);
  const clock = lockClock();
  takeLock(lock, clock);
  assert.ok(clock.now() - clock.start >= 40 * 1000, `taken after ${clock.now() - clock.start} ms of waiting`);
  assert.equal(JSON.parse(readFileSync(lock, 'utf8')).pid, process.pid);
  assert.notEqual(JSON.parse(readFileSync(lock, 'utf8')).nonce, 'aaaaaaaaaaaaaaaa');
});

test('a lock with no readable owner is taken once it is ten seconds old', () => {
  const dir = queueFolder();
  const lock = lockIn(dir, null, 11 * 1000);
  const clock = lockClock();
  takeLock(lock, clock);
  assert.equal(clock.now(), clock.start);
  assert.equal(JSON.parse(readFileSync(lock, 'utf8')).pid, process.pid);
  assert.deepEqual(readdirSync(dir), ['resources-in-use.json.lock']);
});

test('a claim left by a taker that died before removing a gone owner\'s lock does not keep the lock forever', () => {
  const dir = queueFolder();
  const nonce = '0123456789abcdef';
  const lock = lockIn(dir, { pid: goneOwner(), nonce });
  writeFileSync(`${lock}.${nonce}.0.claim`, JSON.stringify({ pid: goneOwner() }));
  const clock = lockClock();
  takeLock(lock, clock);
  assert.equal(clock.now(), clock.start);
  assert.notEqual(JSON.parse(readFileSync(lock, 'utf8')).nonce, nonce);
  assert.deepEqual(readdirSync(dir), ['resources-in-use.json.lock']);
});

test('a lock whose owner is alive is taken once it is over a minute old, so a reused pid holds no one off for longer', () => {
  const dir = queueFolder();
  const lock = lockIn(dir, { pid: process.pid, nonce: 'bbbbbbbbbbbbbbbb' }, MINUTE + 1000);
  const clock = lockClock();
  takeLock(lock, clock);
  assert.equal(clock.now(), clock.start);
  assert.notEqual(JSON.parse(readFileSync(lock, 'utf8')).nonce, 'bbbbbbbbbbbbbbbb');
});

test('the old owner\'s release leaves the lock of the taker that took it over', () => {
  const dir = queueFolder();
  const lock = join(dir, 'resources-in-use.json.lock');
  const clock = lockClock();
  takeLock(lock, clock);
  const oldNonce = JSON.parse(readFileSync(lock, 'utf8')).nonce;
  const aged = (Date.now() - LIVE_OWNER_LIMIT_MS - 1000) / 1000;
  utimesSync(lock, aged, aged);
  takeLock(lock, clock);
  const takeover = readFileSync(lock, 'utf8');
  const newNonce = JSON.parse(takeover).nonce;
  assert.notEqual(newNonce, oldNonce);
  dropLock(lock, oldNonce);
  assert.equal(readFileSync(lock, 'utf8'), takeover);
  dropLock(lock, newNonce);
  assert.equal(existsSync(lock), false);
});
