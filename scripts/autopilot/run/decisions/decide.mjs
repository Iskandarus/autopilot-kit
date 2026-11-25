// The decide step: an entry goes into the files of the named roles, all or none, within the limits of each file.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { bytesOf, entriesOf, nameOf } from './entries.mjs';
import { decisionRoles, decisionsFolderOf, decisionsPathOf } from './files.mjs';

export const MAX_ENTRIES = 40;
export const MAX_BYTES = 4096;

function oldestToRemove(entries, bytes) {
  let freed = 0;
  for (let count = 1; count <= entries.length; count += 1) {
    freed += bytesOf(entries[count - 1]);
    if (entries.length - count + 1 <= MAX_ENTRIES && bytes - freed <= MAX_BYTES) return entries.slice(0, count).map(nameOf);
  }
  return [];
}

function fullRefusal(plan, text) {
  const file = basename(plan.path);
  const reason = plan.entries > MAX_ENTRIES
    ? `${file} already holds ${MAX_ENTRIES} entries.`
    : `The entry takes ${file} to ${plan.bytes} bytes; the limit is ${MAX_BYTES}.`;
  return { ok: false, reason: `${reason} Keep the new entry in the journal and ask the owner to merge or drop the oldest ones named here, then decide it again.`, file, oldest: oldestToRemove(entriesOf(plan.old), plan.bytes), entry: text, path: plan.path };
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
  const plans = split.roles.map((role) => {
    const path = decisionsPathOf(root, role);
    const old = existsSync(path) ? readFileSync(path, 'utf8') : '';
    const added = old === '' || old.endsWith('\n') ? entry : `\n${entry}`;
    return { role, path, old, added, entries: entriesOf(old).length + 1, bytes: Buffer.byteLength(old) + Buffer.byteLength(added) };
  });
  const full = plans.find((plan) => plan.entries > MAX_ENTRIES || plan.bytes > MAX_BYTES);
  if (full) return fullRefusal(full, text);
  mkdirSync(decisionsFolderOf(root), { recursive: true });
  for (const plan of plans) appendFileSync(plan.path, plan.added);
  return { ok: true, paths: plans.map((plan) => plan.path), files: plans.map(({ role, entries, bytes }) => ({ role, entries, bytes })) };
}
