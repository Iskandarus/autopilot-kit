// What the hook before a shell call writes: one `past` line in the machine's history for each part of the command that is a heavy check of the project's configuration, at one attempt and with no lock.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { plainFolder } from '../../heavy/catalogue/folder.mjs';
import { once } from '../history/files.mjs';
import { appendToMonth, monthOf, monthsFolder } from '../history/months.mjs';
import { partsOf } from './words.mjs';

export const PAST_EVENT = 'past';
const CONFIG_FILE = 'autopilot.config.json';
const ESCAPES = { Bash: '\\', PowerShell: '`' };
const GIT_WAIT_MS = 3000;

const listOf = (value) => (Array.isArray(value) ? value : []);
const isWords = (run) => Array.isArray(run) && run.length > 0 && run.every((word) => typeof word === 'string');
const textOr = (value, fallback) => (typeof value === 'string' && value ? value : fallback);

const heavyOf = (suffix) => (check) => (isWords(check?.run) && check.cheap !== true ? [{ run: check.run, kind: `${textOr(check.name, check.run.join(' '))}${suffix}` }] : []);

/** The checks of `config` that are not cheap, `checks.always` and those of the areas, each with its `run` words and its kind as the gates name it; the form check is cheap. */
export function heavyChecks(config) {
  const checks = config?.checks;
  const areas = listOf(checks?.areas).flatMap((area) => listOf(area?.checks).flatMap(heavyOf(textOr(area?.label, '') ? ` (${area.label})` : '')));
  return [...listOf(checks?.always).flatMap(heavyOf('')), ...areas];
}

const sameWords = (words, run) => words.length === run.length && words.every((word, index) => word === run[index]);

/** The kinds of `checks` that a part of `command` runs with exactly their words, one per such part. */
export function pastKinds(command, checks, escape) {
  return partsOf(command, escape).flatMap((words) => checks.filter((check) => sameWords(words, check.run)).slice(0, 1).map((check) => check.kind));
}

/** The main folder of the repository `root` is in, as run lines name it; none outside a repository. */
function repoOf(root) {
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: GIT_WAIT_MS, windowsHide: true }).trim();
    return common ? plainFolder(dirname(common)) : undefined;
  } catch {
    return undefined;
  }
}

const defined = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

/** The `past` lines the hook input `text` gives, appended to the history of the machine; none, and nothing written, when the input, the configuration or the history cannot be used. It never throws. */
export async function recordPast(text, { env = process.env, now = Date.now } = {}) {
  try {
    const input = JSON.parse(text);
    const escape = ESCAPES[input?.tool_name];
    const command = input?.tool_input?.command;
    const root = textOr(env.CLAUDE_PROJECT_DIR, textOr(input?.cwd, null));
    if (escape === undefined || typeof command !== 'string' || root === null) return [];
    const config = JSON.parse(readFileSync(join(root, CONFIG_FILE), 'utf8'));
    const kinds = pastKinds(command, heavyChecks(config), escape);
    if (kinds.length === 0) return [];
    const at = new Date(now()).toISOString();
    const project = textOr(config?.repository, '').split('/').at(-1) || undefined;
    const fields = defined({ repo: repoOf(root), project, holder: textOr(input.session_id, undefined) });
    const lines = kinds.map((kind) => ({ at, event: PAST_EVENT, kind, ...fields }));
    const { resourcesDir } = await import('../store.mjs');
    const dir = resourcesDir(env);
    mkdirSync(monthsFolder(dir), { recursive: true });
    appendToMonth(dir, monthOf(at), lines.map((line) => Buffer.from(JSON.stringify(line))), { attempt: once });
    return lines;
  } catch {
    return [];
  }
}
