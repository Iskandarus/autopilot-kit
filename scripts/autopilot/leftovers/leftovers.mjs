// The shared ledger of temporary folders and files that sessions and agents put outside their own worktree or scratchpad; references/leftovers.md says the rule.
//   add <path> --holder <session> --agent "<role task>" --project <name> [--why "..."] [--keep "..."] [--pid <n>] [--task <n>]
//   leave <path> [--why "..."]   marks the entry left: the work is over and the path stays on disk
//   done <path> [--reason "..."]   drops the entry when the path is gone; marks it refused, with the reason, when it is still there
//   list [--project <name>] [--holder <session>] [--state <in use|left|refused>]   entries still on disk, each with inUse; drops the ones already gone
//   command [--os windows|macos|linux] [--project <name>] [--holder <session>] [--state left,refused] [--with-kept] [--older-than <days>] [--plain]   one line that removes the entries not in use; writes nothing

import { lstatSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runtimeIn } from '../runtime/active.mjs';
import { LedgerError, ledgerPath, readLedger, updateLedger } from './ledger.mjs';
import { machineGuard } from './machine.mjs';
import { buildRemoval, osFor, selectEntries, SYSTEMS } from './removal.mjs';
import { leftEntry, processAlive, refusedEntry, STATES, usage as usageOf } from './state.mjs';

const USAGE = 'usage: add <path> --holder <session> --agent "<role task>" --project <name> [--why ...] [--keep ...] [--pid <n>] [--task <n>] | leave <path> [--why ...] | done <path> [--reason ...] | list [--project <name>] [--holder <session>] [--state <in use|left|refused>] | command [--os windows|macos|linux] [--project <name>] [--holder <session>] [--state left,refused] [--with-kept] [--older-than <days>] [--plain]; states: in use, left, refused';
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

const integerFlag = (args, name) => {
  const value = flagOf(args, name);
  return value !== undefined && /^\d+$/.test(value) ? Number(value) : undefined;
};

const sessionIn = (env, deps) => runtimeIn(deps.cwd).sessionId(env);

function add(file, target, args, env, deps) {
  const entry = {
    path: resolve(target),
    kind: stat(target)?.isDirectory() ? 'folder' : 'file',
    holder: flagOf(args, 'holder') ?? 'unknown',
    agent: flagOf(args, 'agent') ?? 'unknown',
    project: flagOf(args, 'project') ?? 'unknown',
    why: flagOf(args, 'why') ?? '',
    keep: flagOf(args, 'keep') ?? null,
    since: deps.now().toISOString(),
    state: 'in use',
  };
  const session = sessionIn(env, deps);
  if (session) entry.session = session;
  const pid = integerFlag(args, 'pid');
  if (pid !== undefined) entry.pid = pid;
  const task = integerFlag(args, 'task');
  if (task !== undefined) entry.task = task;
  updateLedger(file, (entries) => ({ entries: [...entries.filter((e) => key(e.path) !== key(target)), entry] }));
  return { ok: true, added: entry.path };
}

function leave(file, target, args, deps) {
  return updateLedger(file, (entries) => {
    const entry = entries.find((e) => key(e.path) === key(target));
    if (!entry) return { result: { ok: true, unknown: true } };
    if (entry.state === 'refused') return { result: { ok: true, left: entry.path, state: entry.state } };
    const why = flagOf(args, 'why');
    const marked = leftEntry(entry, deps.now().toISOString(), why);
    return { entries: entries.map((e) => (e === entry ? marked : e)), result: { ok: true, left: entry.path, state: 'left' } };
  });
}

function done(file, target, args, env, deps) {
  const session = stat(target) ? sessionIn(env, deps) : null;
  return updateLedger(file, (entries) => {
    const entry = entries.find((e) => key(e.path) === key(target));
    if (!entry) return { result: { ok: true, unknown: true } };
    if (!stat(target)) return { entries: entries.filter((e) => e !== entry), result: { ok: true, removed: entry.path } };
    const held = Number.isInteger(entry.pid) && deps.alive(entry.pid);
    const reason = flagOf(args, 'reason') ?? (held ? `held by process ${entry.pid}` : STILL_THERE);
    const at = deps.now().toISOString();
    const refused = refusedEntry(entry, { reason, at, by: session || 'unknown' });
    return { entries: entries.map((e) => (e === entry ? refused : e)), result: { ok: false, left: entry.path, reason } };
  });
}

function list(file, args, deps) {
  return updateLedger(file, (entries) => {
    const present = entries.filter((e) => stat(e.path));
    const project = flagOf(args, 'project');
    const holder = flagOf(args, 'holder');
    const state = flagOf(args, 'state');
    const shown = present
      .filter((e) => (!project || e.project === project) && (!holder || e.holder === holder) && (!state || e.state === state))
      .map((e) => ({ ...e, ...usageOf(e, deps.alive) }));
    const result = { ok: true, count: shown.length, gone: entries.length - present.length, entries: shown };
    return { entries: present.length === entries.length ? undefined : present, result };
  });
}

const VALUE_FLAGS = ['os', 'project', 'holder', 'state', 'older-than'];
const SWITCHES = ['with-kept', 'plain'];

function commandOptions(args) {
  const given = {};
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index].replace(/^--/, '');
    if (!args[index].startsWith('--') || name in given) return null;
    if (SWITCHES.includes(name)) given[name] = true;
    else if (VALUE_FLAGS.includes(name) && args[index + 1] !== undefined && !args[index + 1].startsWith('--')) given[name] = args[(index += 1)];
    else return null;
  }
  const states = given.state?.split(',').map((state) => state.trim());
  if (given.os !== undefined && !SYSTEMS.includes(given.os)) return null;
  if (states && !states.every((state) => STATES.includes(state))) return null;
  if (given['older-than'] !== undefined && !/^\d+(\.\d+)?$/.test(given['older-than'])) return null;
  const olderThanDays = given['older-than'] === undefined ? undefined : Number(given['older-than']);
  return { os: given.os, plain: given.plain === true, filters: { project: given.project, holder: given.holder, states, withKept: given['with-kept'] === true, olderThanDays } };
}

function removalLine(file, options, env, deps) {
  const os = options.os ?? osFor(deps.platform);
  const present = readLedger(file).filter((entry) => stat(entry?.path));
  const selected = selectEntries(present, options.filters, { alive: deps.alive, now: deps.now().getTime() });
  const others = present.filter((entry) => !selected.includes(entry)).map((entry) => entry.path);
  const guard = machineGuard({ os, platform: deps.platform, home: deps.home, env, cwd: deps.cwd, others });
  return buildRemoval(selected, { os, platform: deps.platform, guard });
}

/** Runs one command of the ledger; returns its exit code after printing its JSON. */
export function main(argv, env = process.env, out = (text) => console.log(text), err = (text) => console.error(text), injected = {}) {
  const deps = { now: () => new Date(), alive: processAlive, platform: process.platform, home: homedir(), cwd: process.cwd(), ...injected };
  const [op, target, ...rest] = argv;
  const file = ledgerPath(env);
  const options = op === 'command' ? commandOptions(argv.slice(1)) : null;
  try {
    let result;
    if (op === 'add' && target) result = add(file, target, rest, env, deps);
    else if (op === 'leave' && target) result = leave(file, target, rest, deps);
    else if (op === 'done' && target) result = done(file, target, rest, env, deps);
    else if (op === 'list') result = list(file, [target, ...rest], deps);
    else if (options) {
      result = removalLine(file, options, env, deps);
      if (options.plain) {
        if (result.command) out(result.command);
        return 0;
      }
    } else {
      out(USAGE);
      return 2;
    }
    out(op === 'list' || op === 'command' ? JSON.stringify(result, null, 2) : JSON.stringify(result));
    return 0;
  } catch (error) {
    err(error instanceof LedgerError ? error.message : `leftovers: ${error.message}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
