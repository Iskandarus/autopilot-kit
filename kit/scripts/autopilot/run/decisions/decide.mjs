// The decide step: an entry goes into the files of the named roles, all or none; entries that no longer fit move to the archive of their role.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { appendToArchive, cutOldest } from './archive.mjs';
import { entriesOf, nameOf } from './entries.mjs';
import { decisionRoles, decisionsFolderOf, decisionsPathOf } from './files.mjs';

export const MAX_ENTRIES = 40;
export const MAX_BYTES = 4096;

function planFor(role, path, entry) {
  const old = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const total = entriesOf(old).length;
  for (let count = 0; count <= total; count += 1) {
    const { moved, rest } = cutOldest(old, count);
    const added = rest === '' || rest.endsWith('\n') ? entry : `\n${entry}`;
    const bytes = Buffer.byteLength(rest) + Buffer.byteLength(added);
    if (total - count + 1 <= MAX_ENTRIES && bytes <= MAX_BYTES) {
      return { role, path, moved, rest, added, moves: entriesOf(moved).map(nameOf), entries: total - count + 1, bytes };
    }
  }
  return null;
}

function splitFor(args) {
  const at = args.indexOf('--for');
  const known = decisionRoles();
  if (at === -1) return { words: args, roles: ['common'] };
  if (at === args.length - 1 || args[at + 1].startsWith('--')) return { error: `--for needs roles: ${known.join(', ')}.` };
  const roles = [...new Set(args[at + 1].split(',').map((role) => role.trim()).filter((role) => role !== ''))];
  const unknown = roles.filter((role) => !known.includes(role));
  if (roles.length === 0 || unknown.length > 0) return { error: `Unknown role ${unknown.join(', ') || '(none)'}; the roles are ${known.join(', ')}.` };
  return { words: [...args.slice(0, at), ...args.slice(at + 2)], roles };
}

export function decideStep({ root }, args) {
  const split = splitFor(args);
  if (split.error) return { ok: false, reason: split.error };
  const text = split.words.join(' ').replace(/^-\s+/, '').trim();
  if (text === '') return { ok: false, reason: 'Say the decision: decide <text> [--for <role,...>].' };
  const entry = `- ${text.split(/\r?\n/).map((line, index) => (index === 0 ? line : `  ${line}`)).join('\n')}\n`;
  if (Buffer.byteLength(entry) > MAX_BYTES) return { ok: false, reason: `The entry alone is ${Buffer.byteLength(entry)} bytes; the limit of a decisions file is ${MAX_BYTES}: shorten it.` };
  const plans = split.roles.map((role) => planFor(role, decisionsPathOf(root, role), entry));
  mkdirSync(decisionsFolderOf(root), { recursive: true });
  const archived = [];
  for (const plan of plans.filter((each) => each.moved !== '')) {
    archived.push({ role: plan.role, path: appendToArchive(root, plan.role, plan.moved), entries: plan.moves });
  }
  for (const plan of plans) {
    if (plan.moved === '') appendFileSync(plan.path, plan.added);
    else writeFileSync(plan.path, plan.rest + plan.added);
  }
  return { ok: true, paths: plans.map((plan) => plan.path), files: plans.map(({ role, entries, bytes }) => ({ role, entries, bytes })), ...(archived.length > 0 ? { archived } : {}) };
}
