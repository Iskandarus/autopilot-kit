// What the autopilot checks itself before it hands a pull request to the owner, and on main before it hands out a task.

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from './config/active.mjs';
import { matchesPattern } from './config/patterns.mjs';
import { historyOf } from './heavy/history/store.mjs';
import { limitOf } from './heavy/lessons/apply.mjs';
import { lessonsOf } from './heavy/lessons/store.mjs';
import { gh, git, run } from './shell.mjs';

const MINUTE_MS = 60 * 1000;
const UNTICKED = /^[ \t]*[-*][ \t]+\[ \][ \t]*(.*)$/gm;

export function cleanTree(root) {
  return git(['status', '--porcelain'], root) === '';
}

export function pullRequest(number, root) {
  const raw = gh(['pr', 'view', String(number), '--json', 'state,headRefName,headRefOid,mergeable,files,body,url'], root);
  const data = JSON.parse(raw);
  return {
    number: Number(number),
    open: data.state === 'OPEN',
    branch: data.headRefName,
    head: data.headRefOid,
    mergeable: data.mergeable !== 'CONFLICTING',
    paths: data.files.map((file) => file.path),
    body: data.body ?? '',
    url: data.url,
  };
}

const HTML_COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
const FENCE = /^[ \t]*(`{3,}|~{3,})/;

function withoutFences(body) {
  let open = null;
  return body
    .split('\n')
    .map((line) => {
      const fence = FENCE.exec(line)?.[1];
      if (open) {
        if (fence && fence[0] === open[0] && fence.length >= open.length) open = null;
        return '';
      }
      if (fence) {
        open = fence;
        return '';
      }
      return line;
    })
    .join('\n');
}

export function untickedItems(body) {
  const visible = withoutFences(body).replace(HTML_COMMENT, '');
  return [...visible.matchAll(UNTICKED)].map((match) => `- [ ] ${match[1]}`.trim());
}

export function containsMain(folder) {
  git(['fetch', 'origin'], folder);
  return run('git', ['merge-base', '--is-ancestor', 'origin/main', 'HEAD'], { cwd: folder }).ok;
}

export function logPath(folder, name) {
  const directory = join(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], folder), 'autopilot', 'logs');
  mkdirSync(directory, { recursive: true });
  return join(directory, name);
}

export function shortHead(folder) {
  return git(['rev-parse', '--short', 'HEAD'], folder);
}

export const checkIn = (cwd, suffix = '') => ({ name, run: [command, ...args], ownTemp, timeoutMinutes, cheap }) => ({
  name: `${name}${suffix}`,
  command,
  args,
  cwd,
  timeoutMs: Math.round(timeoutMinutes * MINUTE_MS),
  ...(ownTemp ? { ownTemp } : {}),
  ...(cheap ? { cheap } : {}),
});

export const formCheck = (folder) => ({ ...checkIn(folder)(config().checks.form), cheap: true });

export const scriptChecks = (folder) => config().checks.always.map(checkIn(folder));

export const areaChecks = (folder, area) => area.checks.map(checkIn(join(folder, area.folder), area.label ? ` (${area.label})` : ''));

/** The checks of `ready` for a pull request that changes `paths`: the form check, those of every area it touches, then the ones that always run. */
export function readyChecks(folder, paths) {
  const touched = config().checks.areas.filter((area) => paths.some((path) => area.paths.some((pattern) => matchesPattern(pattern, path))));
  return [formCheck(folder), ...touched.flatMap((area) => areaChecks(folder, area)), ...scriptChecks(folder)];
}

/** The checks of `baseline` on main: every area whose marker file is there, the ones that always run, then the form check. */
export function baselineChecks(root) {
  const present = config().checks.areas.filter(({ baselineWhenExists }) => !baselineWhenExists || existsSync(join(root, baselineWhenExists)));
  return [...present.flatMap((area) => areaChecks(root, area)), ...scriptChecks(root), formCheck(root)];
}

const runCheck = (command, args, options, runner = run) => runner(command, args, { ...options, endTree: true });

function runInOwnTemp(command, args, options, runner) {
  const temp = mkdtempSync(join(tmpdir(), 'autopilot-check-'));
  const env = { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp };
  const result = runCheck(command, args, { ...options, env }, runner);
  const leftovers = readdirSync(temp);
  try {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    leftovers.push(`${temp} itself, still held (${error.code})`);
  }
  return { result, leftovers };
}

const span = (ms, limitMs) => (limitMs % MINUTE_MS === 0 ? `${Math.floor(ms / MINUTE_MS)} min` : `${Math.floor(ms / 100) / 10} s`);

function outcomeOf(result, timeoutMs, ranMs) {
  if (result.ok) return 'passed';
  if (result.timedOut) return `timed out after ${span(ranMs, timeoutMs)} (limit ${span(timeoutMs, timeoutMs)})`;
  return `failed with ${result.status}`;
}

export const commandLine = ({ command, args }) => [command, ...args].join(' ');

const outcomeName = (result) => (result.ok ? 'passed' : result.timedOut ? 'timedOut' : 'failed');

/** Runs the checks not named in `skip` one after another into `log` under `header`, or after what it holds with `append`, each to the limit its `history` allows; records every run in it, records a lesson from a run that failed by its method, and names those that failed and, of them, those that timed out, with each run's exit code and duration. */
export function runChecks(checks, log, { skip = new Set(), header = '', append = false, runner = run, now = Date.now, history = null, lessons = null } = {}) {
  if (!append) writeFileSync(log, header);
  const failures = [];
  const timedOut = [];
  const results = [];
  for (const check of checks.filter((candidate) => !skip.has(candidate.name))) {
    const { name, command, args, cwd, ownTemp } = check;
    const timeoutMs = limitOf(check, { history, lessons });
    const started = now();
    const { result, leftovers } = ownTemp ? runInOwnTemp(command, args, { cwd, timeoutMs }, runner) : { result: runCheck(command, args, { cwd, timeoutMs }, runner), leftovers: [] };
    const ranMs = result.durationMs ?? now() - started;
    history?.record(check, { outcome: outcomeName(result), ms: Math.max(0, Math.round(result.timedOut ? timeoutMs : ranMs)), at: new Date(now()).toISOString() });
    const left = leftovers.length > 0 ? `, and left in its temp folder: ${leftovers.join(', ')}` : '';
    appendFileSync(log, `$ ${command} ${args.join(' ')}\n${result.stdout}${result.stderr}\n=> ${name} ${outcomeOf(result, timeoutMs, ranMs)}${left}\n\n`);
    lessons?.record(check, { result, leftovers, limitMs: timeoutMs, stopped: result.stopped === true, what: `${outcomeOf(result, timeoutMs, ranMs)}${left}`, at: now() });
    if (!result.ok || leftovers.length > 0) failures.push(name);
    if (!result.ok && result.timedOut) timedOut.push(name);
    results.push({ name, command: commandLine({ command, args }), exitCode: result.status ?? null, durationMs: Math.max(0, Math.round(ranMs)), ...(result.timedOut ? { timedOut: true } : {}), ...(leftovers.length > 0 ? { leftovers } : {}) });
  }
  return { failures, timedOut, results };
}

/** Runs the checks as runChecks does and names only those that failed and those that timed out. */
export function runGate(checks, log, options) {
  const { failures, timedOut } = runChecks(checks, log, options);
  return { failures, timedOut };
}

export function checksPass(folder, pr, issue, skip = new Set()) {
  const checks = readyChecks(folder, pr.paths);
  const log = logPath(folder, `ready-${issue}-${shortHead(folder)}.log`);
  return { ...runGate(checks, log, { skip, history: historyOf(folder), lessons: lessonsOf(folder) }), log };
}

/** The checks of `ready` for `pr` in `folder` but those named in `skip`, cheap and heavy apart in run order, with the one log they share and the stores of their runs. */
export function readyPlan(folder, pr, issue, skip = new Set()) {
  const checks = readyChecks(folder, pr.paths).filter(({ name }) => !skip.has(name));
  return {
    cheap: checks.filter(({ cheap }) => cheap),
    heavy: checks.filter(({ cheap }) => !cheap),
    log: logPath(folder, `ready-${issue}-${shortHead(folder)}.log`),
    history: historyOf(folder),
    lessons: lessonsOf(folder),
  };
}

/** The minutes `checks` may take one after another: the sum of the limits their runs get from `stores`. */
export const claimMinutes = (checks, stores) => checks.reduce((sum, check) => sum + limitOf(check, stores), 0) / MINUTE_MS;
