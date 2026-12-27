// The project side of the kit: the files the project owns, the lock of what the kit wrote, and what is on disk and in git at a path.

import * as nodeFs from 'node:fs';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CONFIG_FILE, ConfigError, loadConfig } from '../config/load.mjs';
import { git, lines, refuse } from './git.mjs';
import { pathProblem } from './manifest.mjs';
import { MCP_FILE } from './seed/mcp.mjs';
import { sha256 } from './source.mjs';

export const LOCK_FILE = 'autopilot-kit.lock.json';

export const IGNORE_FILE = '.gitignore';

/** The record of the files the autopilot creator wrote, each with its hash; the record and every file it lists are the project's. */
export const TEAM_RECORD = '.claude/autopilot-team.lock.json';

const HASH = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40,64}$/;

/** The folder of the git hooks the kit ships. */
export const HOOKS_FOLDER = '.githooks';

const OWNER_EXECUTES = 0o100;
const SETTING_UNSET = 1;
const MERGED_EXECUTABLE = /^100755 [0-9a-f]+ 0\t/;

function configuredFiles(root) {
  if (!existsSync(join(root, CONFIG_FILE))) return [];
  try {
    const config = loadConfig(root);
    return [...config.dependencies.flatMap((step) => step.files), ...config.worktrees.copy, ...Object.values(config.qa).flat().map((step) => step.missing)];
  } catch (error) {
    if (error instanceof ConfigError) refuse(error.message.replace(/\.$/, ''));
    throw error;
  }
}

export const AGENTS_FOLDER = '.claude/agents/';

/** The one agent file the kit ships: the read-only agent its read-only skills fork into. */
export const KIT_AGENT = `${AGENTS_FOLDER}autopilot-read-only.md`;

/** The patterns of the files a kit never writes: the configuration, the agents, CLAUDE.md, .mcp.json, .gitignore, the lock, and the files the configuration names. */
export const ownedPatterns = (root) => [CONFIG_FILE, 'CLAUDE.md', AGENTS_FOLDER, MCP_FILE, IGNORE_FILE, LOCK_FILE, ...configuredFiles(root)];

/** The image of the remote section of the project's configuration, or null when it has none. */
export function remoteImage(root) {
  return existsSync(join(root, CONFIG_FILE)) ? loadConfig(root).remote?.image ?? null : null;
}

/** The creator's team record and the paths it lists, or none when the project has no record. */
export function teamRecordPaths(root) {
  const file = join(root, TEAM_RECORD);
  if (!existsSync(file)) return [];
  let record;
  try {
    record = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    refuse(`${TEAM_RECORD} is not valid JSON`);
  }
  const files = record?.files;
  if (files === null || typeof files !== 'object' || Array.isArray(files)) refuse(`${TEAM_RECORD} is not a record of the creator: it needs the files it wrote with their hashes`);
  return [TEAM_RECORD, ...Object.keys(files)];
}

export function readLock(root) {
  const file = join(root, LOCK_FILE);
  if (!existsSync(file)) return null;
  let lock;
  try {
    lock = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    refuse(`${LOCK_FILE} is not valid JSON`);
  }
  const files = lock?.files;
  const valid = typeof lock?.source === 'string' && typeof lock.tag === 'string' && COMMIT.test(lock.commit ?? '') && typeof files === 'object' && files !== null && !Array.isArray(files) && Object.values(files).every((hash) => HASH.test(hash));
  if (!valid) refuse(`${LOCK_FILE} is not a lock of the kit: it needs source, tag, commit and the hash of every file`);
  const unsafe = Object.keys(files).find((path) => pathProblem(path));
  if (unsafe) refuse(`${LOCK_FILE} names ${unsafe}, which ${pathProblem(unsafe)}`);
  return lock;
}

export function lockBytes({ source, tag, commit, files }) {
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return Buffer.from(`${JSON.stringify({ source, tag, commit, files: sorted }, null, 2)}\n`);
}

function underAFile(fs, root, path) {
  for (let at = dirname(path); at !== '.'; at = dirname(at)) {
    const above = fs.statSync(join(root, at), { throwIfNoEntry: false });
    if (above) return !above.isDirectory();
  }
  return false;
}

/** What is at `path`: `{kind: 'absent'}`, `{kind: 'file', bytes}` or `{kind: 'other'}` for a folder or a path under a file; `fs` is replaced only by tests. */
export function onDisk(root, path, fs = nodeFs) {
  const file = join(root, path);
  try {
    if (!fs.statSync(file).isFile()) return { kind: 'other' };
  } catch (error) {
    return { kind: error.code === 'ENOENT' && !underAFile(fs, root, path) ? 'absent' : 'other' };
  }
  return { kind: 'file', bytes: fs.readFileSync(file) };
}

/** The bytes as text to compare, CRLF read as LF unless they hold a NUL, one character a byte. */
export function lineEndsAside(bytes) {
  const text = bytes.toString('latin1');
  return text.includes('\0') ? text : text.replaceAll('\r\n', '\n');
}

/** Whether `bytes` are the content of `hash`, also when a checkout turned the line ends of a text into CRLF. */
export const sameContent = (bytes, hash) => sha256(bytes) === hash || (bytes.includes('\r\n') && sha256(Buffer.from(lineEndsAside(bytes), 'latin1')) === hash);

/** The rules in the answer of `git check-ignore --verbose -z`, each with the path it decides. */
export function ignoreRules(stdout) {
  const fields = String(stdout).split('\0');
  const rules = [];
  for (let index = 0; index + 3 < fields.length; index += 4) {
    const [source, line, pattern, path] = fields.slice(index, index + 4);
    rules.push({ source, line, pattern, path });
  }
  return rules;
}

/** The paths of `paths` that git ignores in the project, each with the rule that ignores it as `source:line:pattern`. */
export function ignoredByGit(root, paths) {
  if (paths.length === 0) return [];
  const result = git(['check-ignore', '--verbose', '-z', '--stdin'], { cwd: root, input: paths.map((path) => `${path}\0`).join('') });
  return ignoreRules(result.stdout).filter(({ pattern }) => !pattern.startsWith('!')).map(({ source, line, pattern, path }) => ({ path, rule: `${source}:${line}:${pattern}` }));
}

const underGitFolder = (folder) => existsSync(join(folder, '.git')) || (dirname(folder) !== folder && underGitFolder(dirname(folder)));

function executableOnDisk(file) {
  try {
    return (statSync(file).mode & OWNER_EXECUTES) !== 0;
  } catch {
    return false;
  }
}

/** The git hooks among `paths` that the next commit would record as not executable, whether git reads that from the disk, and the `error` when it cannot say. */
export function plainHooks(root, paths) {
  const hooks = paths.filter((path) => path.startsWith(`${HOOKS_FOLDER}/`));
  const index = git(['ls-files', '-s', '-z', '--', HOOKS_FOLDER], { cwd: root });
  const setting = git(['config', '--type=bool', 'core.fileMode'], { cwd: root });
  const failed = [index, setting].find((asked) => !asked.ok && !(asked === setting && asked.status === SETTING_UNSET));
  if (hooks.length === 0 || (failed && !underGitFolder(root))) return { plain: [], fromDisk: false, error: null };
  if (failed) return { plain: [], fromDisk: false, error: failed.stderr.split(/\r?\n/)[0] || 'git gave no answer' };
  const fromDisk = String(setting.stdout).trim() !== 'false';
  const executable = new Set(lines(index.stdout, '\0').filter((entry) => MERGED_EXECUTABLE.test(entry)).map((entry) => entry.slice(entry.indexOf('\t') + 1)));
  return { plain: hooks.filter((path) => !(fromDisk ? executableOnDisk(join(root, path)) : executable.has(path))), fromDisk, error: null };
}
