// A started run with a closable task, and the ledger of the machine, for the tests of the marks.

import { TEMP, mainFolder } from '../../support/sandbox.mjs';
import { mkdirSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { projectName } from '../../../config/active.mjs';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

export const SESSION = 'sess-A';
export const ISSUE = 106;
export const PR = 7300;
export const MERGED = { ok: true, sha: 'abc1234', refusal: null, reason: null, trailer: false };
const HOUR_MS = 3600000;
export const LEDGER = join(process.env.AUTOPILOT_RESOURCES_DIR, 'leftovers.json');
let counter = 0;

export const folder = (name) => {
  counter += 1;
  const path = join(TEMP, `${name}-${counter}`);
  mkdirSync(path, { recursive: true });
  return path;
};

export const entryOf = (name, extra = {}) => ({ path: resolve(folder(name)), kind: 'folder', holder: 'h', agent: 'a', project: projectName(), why: '', keep: null, since: '2026-12-01T00:00:00.000Z', state: 'in use', ...extra });

export function seed(entries) {
  mkdirSync(join(LEDGER, '..'), { recursive: true });
  writeFileSync(LEDGER, typeof entries === 'string' ? entries : JSON.stringify(entries, null, 2));
}

export const ledgerText = () => readFileSync(LEDGER, 'utf8');
export const ledgerEntries = () => JSON.parse(ledgerText());

export async function arrange() {
  const service = await fakeService({ rows: [{ issue: ISSUE, title: 'Mark the leftovers', status: 'owner' }] });
  const github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, board: { [ISSUE]: 'Waiting for owner' }, pulls: { [PR]: { branch: 'core/marks', closes: [ISSUE] } } });
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }), ledgerLock: {} };
  process.env.CLAUDE_CODE_SESSION_ID = SESSION;
  return { service, github, context, close: () => service.close() };
}

export const startRun = (context) => steps.start(context);
export const merge = async ({ context, service }) => {
  service.addEvent('merge', { issue: ISSUE, pr: PR, data: MERGED });
  return (await steps.next(context)).merged[0];
};

/** Holds the ledger lock and gives the lock options of the context a fake clock that runs out while the lock's file time stays ahead of it; returns the call that lets go. */
export function holdLock(context) {
  const lock = `${LEDGER}.lock`;
  writeFileSync(lock, JSON.stringify({ pid: process.pid, nonce: '0123456789abcdef' }));
  const held = Date.now();
  const fileSecond = Math.floor((held + HOUR_MS) / 1000);
  utimesSync(lock, fileSecond, fileSecond);
  let time = held - 100000;
  context.ledgerLock.now = () => time;
  context.ledgerLock.wait = () => {
    time += 40000;
  };
  return () => {
    context.ledgerLock = {};
    unlinkSync(lock);
  };
}
