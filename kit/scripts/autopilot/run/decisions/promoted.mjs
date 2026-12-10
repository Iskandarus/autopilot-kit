// The promoted step: an entry the owner decided leaves its active file into the archive, promoted once its pull request is merged or dropped at once.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { run } from '../../shell.mjs';
import { appendToArchive, today } from './archive.mjs';
import { endOf, entrySpans, nameOf } from './entries.mjs';
import { decisionRoles, decisionsPathOf } from './files.mjs';

const USAGE = 'Say: promoted <role> "<entry name>" --to <file> --pr <number>, or promoted <role> "<entry name>" --drop.';

function parse(args) {
  const words = [];
  const flags = { drop: false };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--drop') flags.drop = true;
    else if (args[index] === '--to' || args[index] === '--pr') flags[args[index].slice(2)] = args[(index += 1)];
    else words.push(args[index]);
  }
  return { role: words[0], name: words[1], extra: words.length > 2, ...flags };
}

function mergedState(root, pr) {
  const found = run('gh', ['pr', 'view', pr, '--json', 'state'], { cwd: root });
  if (!found.ok) return { reason: `Could not read pull request ${pr}: ${(found.stderr || found.stdout).trim().split('\n').at(-1)}` };
  const { state } = JSON.parse(found.stdout);
  return state === 'MERGED' ? {} : { reason: `Pull request ${pr} is ${state}, not MERGED: the entry stays in its decisions file.` };
}

function pick(root, role, name) {
  if (!decisionRoles().includes(role)) return { reason: `Unknown role ${role}; the roles are ${decisionRoles().join(', ')}.` };
  const path = decisionsPathOf(root, role);
  const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const spans = entrySpans(text).filter((span) => nameOf(span.lines.join('\n')) === name);
  if (spans.length === 0) return { reason: `No entry of ${role}.md has the name "${name}".` };
  if (spans.length > 1) return { reason: `${spans.length} entries of ${role}.md have the name "${name}" (their first 100 characters): promoted cannot tell them apart, so reword one of them by hand first.` };
  const from = spans[0].start;
  const to = endOf(spans[0], text);
  return { path, moved: text.slice(from, to), rest: text.slice(0, from) + text.slice(to) };
}

export function promotedStep({ root }, args) {
  const { role, name, extra, drop, to, pr } = parse(args);
  if (!role || !name || extra) return { ok: false, reason: USAGE };
  if (drop && (to !== undefined || pr !== undefined)) return { ok: false, reason: `--drop takes no --to and no --pr. ${USAGE}` };
  if (!drop && (!to || !/^\d+$/.test(pr ?? ''))) return { ok: false, reason: `--to and --pr are both needed. ${USAGE}` };
  const found = pick(root, role, name);
  if (found.reason) return { ok: false, reason: found.reason };
  if (!drop) {
    const state = mergedState(root, pr);
    if (state.reason) return { ok: false, reason: state.reason };
  }
  const heading = drop ? `Dropped ${today()}` : `Promoted ${today()} to ${to}`;
  const archive = appendToArchive(root, role, found.moved, heading);
  writeFileSync(found.path, found.rest);
  return { ok: true, role, name, archive, heading };
}
