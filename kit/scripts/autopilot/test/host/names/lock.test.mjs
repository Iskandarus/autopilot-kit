import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { CHAT, HOST, lockHeld, lockText, takeLock } from '../../../service/lock.mjs';
import { steps } from '../../../skill.mjs';
import { processRow, processTable } from '../../lock/process-table.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { sessionWorld } from '../../support/session/world.mjs';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const P = process.ppid;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

let world;

afterEach(() => world?.service.close());

async function arrange(lock, rows) {
  world = await sessionWorld();
  mkdirSync(world.stateDir, { recursive: true });
  const file = join(world.stateDir, 'lock.json');
  writeFileSync(file, JSON.stringify(lock));
  const processes = processTable(rows);
  const context = { root: world.root, stateDir: world.stateDir, service: world.service.client(), processes, clock: fakeClock({ stepped: true }) };
  return { context, processes, bytes: () => readFileSync(file, 'utf8') };
}

const holderIn = (bytes) => JSON.parse(bytes).holder;
const gonePid = () => spawnSync(process.execPath, ['-e', '']).pid;

for (const holder of ['host', 'relay']) {
  test(`TC-run-host-names-03 a lock of a live ${holder} 3 hours old refuses start, stops next and wait, and keeps its bytes`, async () => {
    const T = ago(3 * HOUR);
    const { context, bytes } = await arrange({ holder, pid: P, at: T }, [processRow(P, ago(4 * HOUR))]);
    const before = bytes();

    const started = await steps.start(context);
    const next = await steps.next(context);
    const waited = await steps.wait(context, ['1']);

    assert.equal(started.ok, false);
    assert.equal(started.reason, `Not started: the run's host holds the autopilot lock (pid ${P}, since ${T}). Let the run finish, or stop it, before running the autopilot in the editor chat.`);
    assert.deepEqual([next.stop, waited.stop], ['now', 'now']);
    assert.equal(bytes(), before);
  });

  test(`TC-run-host-names-03 start takes the lock of a ${holder} whose pid is gone as chat`, async () => {
    const { context, bytes } = await arrange({ holder, pid: gonePid(), at: ago(3 * HOUR) });

    await steps.start(context);

    assert.equal(holderIn(bytes()), 'chat');
  });

  test(`TC-run-host-names-03 start takes the lock of a ${holder} whose pid was created an hour after it as chat`, async () => {
    const { context, bytes } = await arrange({ holder, pid: P, at: ago(3 * HOUR) }, [processRow(P, ago(2 * HOUR))]);

    await steps.start(context);

    assert.equal(holderIn(bytes()), 'chat');
  });

  test(`a host takes again the lock its own pid holds as ${holder}, and is refused over the one of another live pid`, () => {
    const { stateDir } = mainFolder();
    mkdirSync(stateDir, { recursive: true });
    const at = ago(3 * HOUR);
    const write = (pid) => writeFileSync(join(stateDir, 'lock.json'), JSON.stringify({ holder, pid, at }));
    const { take } = processTable([processRow(P, ago(4 * HOUR))]);

    write(process.pid);
    assert.equal(takeLock(stateDir, HOST, { take }).ok, true);
    write(P);
    assert.deepEqual(takeLock(stateDir, HOST, { take }), { ok: false, lock: { holder, pid: P, at } });
  });
}

for (const holder of ['other', 'Host', undefined]) {
  test(`a lock of the unknown holder ${holder} is judged by the 120 minutes of a chat and never by its pid`, () => {
    const { stateDir } = mainFolder();
    mkdirSync(stateDir, { recursive: true });
    const processes = processTable([processRow(P, ago(4 * HOUR))]);
    const write = (age) => {
      const lock = { holder, pid: P, at: ago(age) };
      writeFileSync(join(stateDir, 'lock.json'), JSON.stringify(lock));
      return lock;
    };

    const fresh = write(10 * MINUTE);
    assert.equal(lockHeld(fresh, Date.now(), processes), true);
    assert.match(lockText(fresh), /^the editor chat holds the autopilot lock/);
    assert.equal(takeLock(stateDir, CHAT, processes).ok, false);
    assert.equal(takeLock(stateDir, HOST, processes).ok, false);

    const old = write(3 * HOUR);
    assert.equal(lockHeld(old, Date.now(), processes), false);
    assert.equal(takeLock(stateDir, CHAT, processes).ok, true);
    assert.equal(processes.reads(), 0);
  });
}
