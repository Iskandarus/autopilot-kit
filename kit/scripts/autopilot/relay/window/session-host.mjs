#!/usr/bin/env node
// The hidden process at the root of an interactive session's tree: opens the session's window, records the session, and ends it once the relay that started it is gone.
//   node scripts/autopilot/relay/window/session-host.mjs <spec as JSON>

import { rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { REAL_CLOCK } from '../session/run.mjs';
import { windowHost } from './host.mjs';
import { sameProcess, snapshot } from '../../process-tree/table/processes.mjs';
import { recordSession } from './records.mjs';

export const CHECK_MS = 5000;
export const VERIFY_MS = 30 * 1000;
export const RECORD_MS = 2000;
const RECORD_TRIES = 30;

function tried(read, fallback) {
  try {
    return read();
  } catch {
    return fallback;
  }
}

function pidExists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

export function relayAlive({ take = snapshot, exists = pidExists, now = Date.now, verifyMs = VERIFY_MS } = {}) {
  let verifiedAt = null;
  return (relay) => {
    if (!exists(relay.pid)) return false;
    if (!relay.created || (verifiedAt !== null && now() - verifiedAt < verifyMs)) return true;
    const list = tried(take, null);
    if (list === null) return true;
    if (!list.some((p) => sameProcess(p, relay))) return false;
    verifiedAt = now();
    return true;
  };
}

export function watchRelay({ relay, isAlive, window, clock = REAL_CLOCK, checkMs = CHECK_MS }) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    window.ended.then((exit) => {
      if (settled) return;
      settled = true;
      clock.clearTimer(timer);
      resolve({ code: exit?.code ?? null, ended: false });
    });
    const check = () => {
      if (settled) return;
      if (isAlive(relay)) {
        timer = clock.setTimer(check, checkMs);
        return;
      }
      settled = true;
      window.end().then((end) => resolve({ code: end.exit?.code ?? null, ended: true, end }), () => {
        settled = false;
        timer = clock.setTimer(check, checkMs);
      });
    };
    timer = clock.setTimer(check, checkMs);
  });
}

export function recordWhenSeen({ path, id, root, take = snapshot, clock = REAL_CLOCK }) {
  let tries = 0;
  let timer = null;
  const look = () => {
    tries += 1;
    if (!tried(() => recordSession({ path, id, root, take }), false) && tries < RECORD_TRIES) timer = clock.setTimer(look, RECORD_MS);
  };
  timer = clock.setTimer(look, RECORD_MS);
  return () => clock.clearTimer(timer);
}

async function main([spec]) {
  const { relay, title, command, args, id, record } = JSON.parse(spec);
  const window = windowHost().open({ title, command, args, cwd: process.cwd(), env: process.env, id });
  const stopRecording = recordWhenSeen({ path: record, id, root: window.root });
  const outcome = await watchRelay({ relay, isAlive: relayAlive(), window });
  stopRecording();
  rmSync(record, { force: true });
  return outcome.code ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), () => process.exit(1));
}
