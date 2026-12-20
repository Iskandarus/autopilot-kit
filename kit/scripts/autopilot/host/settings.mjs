// The settings a hosted session runs with: the kit's own, or a copy built before each session without the bans the configuration merged on origin/main lifts and with the project's own token variable denied.

import { chmodSync, lstatSync, mkdirSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIFTABLE } from '../config/rules.mjs';
import { bansLiftedBy } from '../entry/notice/lifted-bans.mjs';
import { replaceWhole } from '../service/state/file.mjs';

export const SETTINGS = join(dirname(dirname(fileURLToPath(import.meta.url))), 'settings.json');

const OWNER_WRITES = 0o200;

const NAMING = /^Bash\(\*([^*]+)\*\)$/;

/** The deny entries for commands that name one of `variables`, none for a variable when an entry of `deny` naming part of it already matches such a command. */
function tokenEntries(deny, variables) {
  return variables.reduce((added, variable) => {
    const covered = [...deny, ...added].some((entry) => variable.includes(NAMING.exec(entry)?.[1] ?? '\0'));
    return covered ? added : [...added, `Bash(*${variable}*)`];
  }, []);
}

function kitSettings() {
  const kit = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  if (!Array.isArray(kit?.permissions?.deny)) throw new Error('it has no deny list');
  return kit;
}

const attempt = (action) => {
  try {
    return { value: action() };
  } catch (error) {
    return { failed: error.code ?? error.message };
  }
};

/** Makes `file` one a rename can replace on every system: a folder is refused, a link to a folder is removed without its target, a read-only file becomes writable. */
function makeReplaceable(file) {
  const found = lstatSync(file, { throwIfNoEntry: false });
  if (found?.isDirectory()) throw Object.assign(new Error('a folder is in its place'), { code: 'EISDIR' });
  if (found?.isSymbolicLink()) attempt(() => rmdirSync(file));
  if (found?.isFile() && !(found.mode & OWNER_WRITES)) chmodSync(file, found.mode | OWNER_WRITES);
}

function write(built, settings) {
  mkdirSync(dirname(built), { recursive: true });
  makeReplaceable(built);
  replaceWhole(built, `${JSON.stringify(settings, null, 2)}\n`);
}

/** The kit's own file as the answer, with the file built for an earlier session removed. */
function kitFile(built) {
  attempt(() => rmSync(built, { force: true }));
  return SETTINGS;
}

/** The settings file of the next session as `{path}`, `built` written anew or the kit's own, under the configuration `merged` on origin/main; with a `problem`, `path` is the kit's file when only `bans` stay unlifted and null when a deny would be lost. */
export function buildSettings({ merged, built, variables }) {
  const bans = bansLiftedBy(merged);
  const { value: kit, failed: unread } = attempt(kitSettings);
  if (!kit) return { path: null, problem: `The kit's ${basename(SETTINGS)} cannot be read (${unread})` };
  const lifted = new Set(bans.flatMap((name) => LIFTABLE[name]));
  const deny = kit.permissions.deny.filter((entry) => !lifted.has(entry));
  const own = tokenEntries(deny, variables);
  if (lifted.size === 0 && own.length === 0) return { path: kitFile(built) };
  const { failed: unwritten } = attempt(() => write(built, { ...kit, permissions: { ...kit.permissions, deny: [...deny, ...own] } }));
  if (!unwritten) return { path: built };
  return { path: own.length > 0 ? null : kitFile(built), problem: `${basename(built)} cannot be written (${unwritten})`, bans };
}
