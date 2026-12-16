// What the autopilot checks itself before it hands a pull request to the owner, and on main before it hands out a task.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { commandLine, runOne } from './checks/run.mjs';
import { config } from './config/active.mjs';
import { matchesPattern } from './config/patterns.mjs';
import { pullPaths, pullRead } from './gh-rest/pulls.mjs';
import { historyOf } from './heavy/history/store.mjs';
import { limitOf } from './heavy/lessons/apply.mjs';
import { lessonsOf } from './heavy/lessons/store.mjs';
import { git, run } from './shell.mjs';

export { commandLine };

const MINUTE_MS = 60 * 1000;
const UNTICKED = /^[ \t]*[-*][ \t]+\[ \][ \t]*(.*)$/gm;

export function cleanTree(root) {
  return git(['status', '--porcelain', '--untracked-files=normal'], root) === '';
}

/** The pull request as ready gates it: `{number, open, branch, head, mergeable, paths, body, url}` from its REST read and its file pages. */
export function pullRequest(number, root) {
  const { open, branch, head, mergeable, body, url } = pullRead(root, number);
  return { number: Number(number), open, branch, head, mergeable, paths: pullPaths(root, number), body, url };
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
  return run('git', ['merge-base', '--is-ancestor', 'refs/remotes/origin/main', 'HEAD'], { cwd: folder }).ok;
}

export function logPath(folder, name) {
  const directory = join(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], folder), 'autopilot', 'logs');
  mkdirSync(directory, { recursive: true });
  return join(directory, name);
}

export function shortHead(folder) {
  return git(['rev-parse', '--short', 'HEAD'], folder);
}

export const checkIn = (cwd, suffix = '') => ({ name, run: [command, ...args], ownTemp, timeoutMinutes, cheap, local, short, shared }) => ({
  name: `${name}${suffix}`,
  command,
  args,
  cwd,
  timeoutMs: Math.round(timeoutMinutes * MINUTE_MS),
  ...(ownTemp ? { ownTemp } : {}),
  ...(cheap ? { cheap } : {}),
  ...(local ? { local } : {}),
  ...(short ? { short } : {}),
  ...(shared ? { shared } : {}),
});

export const formCheck = (folder) => ({ ...checkIn(folder)(config().checks.form), cheap: true });

export const scriptChecks = (folder) => config().checks.always.map(checkIn(folder));

export const areaChecks = (folder, area) => area.checks.map(checkIn(join(folder, area.folder), area.label ? ` (${area.label})` : ''));

/** The areas of the configuration with a file among `paths`. */
export const touchedAreas = (paths) => config().checks.areas.filter((area) => paths.some((path) => area.paths.some((pattern) => matchesPattern(pattern, path))));

/** The checks of `ready` for a pull request that changes `paths`: the form check, those of every area it touches, then the ones that always run. */
export function readyChecks(folder, paths) {
  return [formCheck(folder), ...touchedAreas(paths).flatMap((area) => areaChecks(folder, area)), ...scriptChecks(folder)];
}

/** The checks of `baseline` on main: every area whose marker file is there, the ones that always run, then the form check. */
export function baselineChecks(root) {
  const present = config().checks.areas.filter(({ baselineWhenExists }) => !baselineWhenExists || existsSync(join(root, baselineWhenExists)));
  return [...present.flatMap((area) => areaChecks(root, area)), ...scriptChecks(root), formCheck(root)];
}

/** Runs the checks not named in `skip` one after another into `log` under `header`, or after what it holds with `append`, each to the limit its `history` allows; records every run in it, records a lesson from a run that failed by its method, and names those that failed and, of them, those that timed out, with `runs`, what runOne answered for each in order. */
export function runChecks(checks, log, { skip = new Set(), header = '', append = false, runner = run, now = Date.now, history = null, lessons = null } = {}) {
  if (!append) writeFileSync(log, header);
  const failures = [];
  const timedOut = [];
  const runs = [];
  for (const check of checks.filter((candidate) => !skip.has(candidate.name))) {
    const ran = runOne(check, log, { runner, now, history, lessons });
    if (ran.failed) failures.push(check.name);
    if (ran.timedOut) timedOut.push(check.name);
    runs.push(ran);
  }
  return { failures, timedOut, runs };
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

/** The checks of `ready` for `pr` in `folder` but those named in `skip`, cheap and heavy apart in run order, with the one log they share and the stores of their runs, the history opened with `runs` as `historyOf` takes them. */
export function readyPlan(folder, pr, issue, skip = new Set(), runs = {}) {
  const checks = readyChecks(folder, pr.paths).filter(({ name }) => !skip.has(name));
  return {
    cheap: checks.filter(({ cheap }) => cheap),
    heavy: checks.filter(({ cheap }) => !cheap),
    log: logPath(folder, `ready-${issue}-${shortHead(folder)}.log`),
    history: historyOf(folder, { commit: pr.head, ...runs }),
    lessons: lessonsOf(folder),
  };
}

/** The minutes a place for `check` claims: what its passing runs in `stores` say it takes, never above the limit its run gets, and that limit with no passing run. */
export function claimMinutes(check, stores) {
  const limitMs = limitOf(check, stores);
  return stores.history ? stores.history.claim(check, limitMs) : limitMs / MINUTE_MS;
}
