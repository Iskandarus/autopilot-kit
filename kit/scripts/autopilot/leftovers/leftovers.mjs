// The shared ledger of temporary folders and files that sessions and agents put outside their own worktree or scratchpad; references/leftovers.md says the rule.
//   add <path> --holder <session> --agent "<role task>" --project <name> [--why "..."] [--keep "..."]
//   done <path>   drops the entry when the path is gone; marks it refused when it is still there
//   list [--project <name>] [--holder <session>]   entries still on disk; drops the ones already gone

import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { LedgerError, ledgerPath, updateLedger } from './ledger.mjs';

const USAGE = 'usage: add <path> --holder <session> --agent "<role task>" --project <name> [--why ...] [--keep ...] | done <path> | list [--project <name>] [--holder <session>]';
const STILL_THERE = 'still on disk: the removal was refused or not done';

const key = (path) => resolve(path).replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();
const stat = (path) => {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
};

function flagOf(args, name) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}

function add(file, target, args, env) {
  const entry = {
    path: resolve(target),
    kind: stat(target)?.isDirectory() ? 'folder' : 'file',
    holder: flagOf(args, 'holder') ?? 'unknown',
    agent: flagOf(args, 'agent') ?? 'unknown',
    project: flagOf(args, 'project') ?? 'unknown',
    why: flagOf(args, 'why') ?? '',
    keep: flagOf(args, 'keep') ?? null,
    since: new Date().toISOString(),
    state: 'in use',
  };
  if (env.CLAUDE_CODE_SESSION_ID) entry.session = env.CLAUDE_CODE_SESSION_ID;
  updateLedger(file, (entries) => ({ entries: [...entries.filter((e) => key(e.path) !== key(target)), entry] }));
  return { ok: true, added: entry.path };
}

function done(file, target) {
  return updateLedger(file, (entries) => {
    const entry = entries.find((e) => key(e.path) === key(target));
    if (!entry) return { result: { ok: true, unknown: true } };
    if (stat(target)) {
      const refused = entries.map((e) => (e === entry ? { ...e, state: 'refused', refusedAt: new Date().toISOString() } : e));
      return { entries: refused, result: { ok: false, left: entry.path, reason: STILL_THERE } };
    }
    return { entries: entries.filter((e) => e !== entry), result: { ok: true, removed: entry.path } };
  });
}

function list(file, args) {
  return updateLedger(file, (entries) => {
    const left = entries.filter((e) => stat(e.path));
    const project = flagOf(args, 'project');
    const holder = flagOf(args, 'holder');
    const shown = left.filter((e) => (!project || e.project === project) && (!holder || e.holder === holder));
    const result = { ok: true, count: shown.length, gone: entries.length - left.length, entries: shown };
    return { entries: left.length === entries.length ? undefined : left, result };
  });
}

/** Runs one command of the ledger; returns its exit code after printing its JSON. */
export function main(argv, env = process.env, out = (text) => console.log(text), err = (text) => console.error(text)) {
  const [op, target, ...rest] = argv;
  const file = ledgerPath(env);
  try {
    let result;
    if (op === 'add' && target) result = add(file, target, rest, env);
    else if (op === 'done' && target) result = done(file, target);
    else if (op === 'list') result = list(file, [target, ...rest]);
    else {
      out(USAGE);
      return 2;
    }
    out(op === 'list' ? JSON.stringify(result, null, 2) : JSON.stringify(result));
    return 0;
  } catch (error) {
    err(error instanceof LedgerError ? error.message : `leftovers: ${error.message}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
