// A sandbox and a fake board of cards whose field lacks an option, for the tests of a rewrite that goes wrong.

import { mainFolder } from '../../support/sandbox.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { heldFile } from '../../../parallel/fields/held-values.mjs';
import { connect } from '../../../service/api.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

export const OLD_STATUSES = ['Backlog', 'Todo', 'In progress', 'In review', 'In test', 'Waiting for owner', 'Blocked', 'Done', 'Cancelled'];
export const OLD_AGENTS = ['flutter', 'supabase', 'ops', 'design', 'docs', 'test-designer', 'fixer'];
export const STATUSES = { 1: 'Todo', 2: 'In review', 3: 'In test', 4: 'Done', 5: 'Blocked' };
export const AGENTS = { 1: 'flutter', 2: 'docs', 3: 'ops', 4: 'fixer', 5: 'design' };

let service;

const OPTIONS = { Status: { statusOptions: OLD_STATUSES }, Agent: { agentOptions: OLD_AGENTS } };

/** Answers with `{github, context}`; `field` is the one that lacks an option. */
export async function arrange(field, { board = STATUSES, agents = field === 'Agent' ? AGENTS : {}, rows = [] } = {}) {
  service = await fakeService({ rows });
  const github = fakeGitHub({ board, agents, ...OPTIONS[field] });
  return { github, service, context: { ...mainFolder(), service: connect({ url: service.url, token: service.token }) } };
}

export function closeService() {
  return service.close();
}

export function apiBack(github) {
  github.limitOut = false;
  github.refuseRestoresFrom = null;
  github.restoresSeen = 0;
}

export function heldNow(context, field) {
  return JSON.parse(readFileSync(heldFile(context.root, field), 'utf8'));
}

export function heldGone(context, field) {
  return !existsSync(heldFile(context.root, field));
}

export function asHeld(values) {
  return Object.fromEntries(Object.entries(values).map(([number, name]) => [`ITEM-${number}`, name]));
}
