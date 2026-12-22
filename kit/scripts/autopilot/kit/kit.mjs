#!/usr/bin/env node
// Installs the autopilot kit into a project from a tag of its source, or updates it to another tag, keeping a lock of every kit file it wrote.

import * as nodeFs from 'node:fs';
import { existsSync, mkdirSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lockedKit } from '../resources/machine/place.mjs';
import { installLines } from '../resources/machine/placement.mjs';
import { UndoFailed, applyPlan } from './apply.mjs';
import { documentLine, stopped } from './command/answer.mjs';
import { parse, usageLines } from './command/arguments.mjs';
import { Refusal, git, refuse } from './git.mjs';
import { handOver } from './hand-over/hand-over.mjs';
import { heldInIndex } from './in-way/respelled.mjs';
import { isKitFileChanged, replacedLines } from './in-way/refusal.mjs';
import { comparedWithTags } from './in-way/shipped.mjs';
import { planInstall, planSameTag, planUpdate } from './plan.mjs';
import { HOOKS_FOLDER, LOCK_FILE, plainHooks, readLock, remoteImage } from './project.mjs';
import { checkNames, readTag } from './source.mjs';

const KIT_FILE_WAYS = "a kit file is changed only in the kit: either make it a kit task, the same for every project, that reaches this project with a kit tag, or move the behaviour into the project's own files and put the kit file back as the kit ships it (see .claude/rules/autopilot-kit.md)";

function projectRoot(folder) {
  const top = git(['rev-parse', '--show-toplevel'], { cwd: folder });
  return top.ok ? resolve(String(top.stdout).trim()) : folder;
}

const listed = (label, paths) => paths.map((path) => `${label} ${path}`);

const IMAGE_FOLDER = 'scripts/autopilot/checks/remote/image/';

/** The line that names the files of the check image an update touched and the image of the project's remote section built from them, none without that section. */
function imageLines(paths, image) {
  const touched = paths.filter((path) => path.startsWith(IMAGE_FOLDER));
  if (touched.length === 0 || !image) return [];
  return [`the check image's files changed: ${touched.join(', ')}; every image built from that folder, ${image}, is to be built again under a new tag, and copies of these files beside a Dockerfile are refreshed from the installed ones first (see The image in .claude/skills/autopilot/references/remote-checks.md)`];
}

/** The line of the machine's copy of the queue command, placed from `kit()`; a placement never fails the kit command. */
function machineLines(tag, kit) {
  try {
    return installLines(tag, kit());
  } catch (error) {
    return [`machine command not placed: ${error.message}`];
  }
}

const shellWord = (path) => (/^[\w./@+-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`);

/** The line that names the kit's git hooks the next commit would leave without their execute bit, with the command that gives it. */
function hookLines(root, paths) {
  const { plain, fromDisk, error } = plainHooks(root, paths);
  if (error) return [`the modes of the git hooks could not be read: ${error}; git ls-files -s -- ${HOOKS_FOLDER} must show 100755 for each`];
  if (plain.length === 0) return [];
  const words = plain.map(shellWord).join(' ');
  return [`not executable in git, so a clone on Linux or macOS skips them: ${plain.join(', ')}; before the next commit run in the project's root: ${fromDisk ? `chmod +x ${words} && ` : ''}git add --chmod=+x -- ${words}`];
}

/** The line that gives the `git mv` of every file renamed only by letter case, which git does not record by itself on a disk that ignores the case. */
function renameLines(root, renamed) {
  const held = heldInIndex(root, renamed);
  if (held.length === 0) return [];
  const commands = held.map(({ from, to }) => `git mv ${shellWord(from)} ${shellWord(to)}`).join(' && ');
  return [`renamed only by letter case, while git keeps the old name, so a clone on Linux gets that one: ${held.map(({ to }) => to).join(', ')}; before the next commit run in the project's root: ${commands}`];
}

function summary(mode, lock, tag, report, image) {
  if (mode === 'install') {
    return [`installed ${tag}: ${report.written.length + report.replaced.length} kit files written, ${report.seeded.length} seeds written, ${report.kept.length} kept as the project's`, ...listed('replaced', report.replaced), ...listed('seeded', report.seeded)];
  }
  const { changed, added, removed, released } = report;
  return [`updated ${lock.tag} -> ${tag}: ${changed.length} changed, ${added.length} added, ${removed.length} removed`, ...listed('changed', changed), ...listed('added', added), ...listed('removed', removed), ...listed('left to the project', released), ...imageLines([...changed, ...added, ...removed], image)];
}

/** The lines that say why a kit command stopped and whether it left the project as it was. */
export function failureLines(mode, error) {
  if (error instanceof Refusal) return [`kit: ${mode} refused, nothing changed:`, ...error.causes.map((cause) => `- ${cause}`), ...(error.causes.some(isKitFileChanged) ? [KIT_FILE_WAYS] : [])];
  if (error instanceof UndoFailed) return [`kit: ${mode} failed and could not put everything back: ${error.cause.message}`, ...error.failed.map((step) => `- could not ${step}`)];
  return [`kit: ${mode} failed and changed nothing: ${error.message}`];
}

/** Answers which tag of `source` shipped each file it is given, by path; `seen` takes why the tags could not be read, before the planner line. */
const comparing = (source, staging, seen) => (files) => {
  const { tagOf, notCompared } = comparedWithTags(source, staging, files);
  seen.notCompared = notCompared;
  if (notCompared) seen.lines.unshift(notCompared);
  return tagOf;
};

/** Carries out a parsed command and answers its `{result, lines, replaced, err}`, or `{handed}`, the answer of the installer it handed over to; `seen` takes what a failure still reports. */
function carryOut(command, { cwd, executable, fs, seen, makeStaging }) {
  const { mode, ref: tag, flags } = command;
  const allowed = flags.includes('--allow-replace');
  const folder = resolve(cwd, command.project ?? '.');
  if (!existsSync(folder) || !statSync(folder).isDirectory()) refuse(`the project folder ${folder} does not exist`);
  const root = projectRoot(folder);
  const lock = readLock(root);
  seen.from = lock?.tag ?? null;
  if (mode === 'update' && !lock) refuse(`no ${LOCK_FILE} in the project: run install first`);
  const source = command.from ?? lock?.source;
  checkNames(source, tag);
  if (mode === 'install' && lock && (lock.tag !== tag || lock.source !== source)) refuse(`the kit is already installed at ${lock.tag} from ${lock.source}: run update`);
  const staging = makeStaging();
  const backups = join(staging, 'backups');
  mkdirSync(backups);
  const compare = comparing(source, staging, seen);
  if (lock && lock.tag === tag && lock.source === source) {
    const plan = planSameTag(root, { lock, tag, allowed, offers: flags.length > 0, compare, fetchKit: () => readTag(source, tag, staging).kit });
    applyPlan(root, plan, backups, fs);
    return { result: 'already', lines: [`already at ${tag}`, ...replacedLines(plan.replaced), ...plan.notes, ...machineLines(tag, () => lockedKit(root, lock)), ...seen.lines], replaced: plan.replaced, err: hookLines(root, Object.keys(lock.files)) };
  }
  const fetched = readTag(source, tag, staging);
  const handed = handOver({ mode, source, tag, root, flags, fetched, staging, executable });
  if (handed.answer) return { handed: handed.answer };
  if (handed.line) seen.lines.push(handed.line);
  const plan = (mode === 'install' ? planInstall : planUpdate)(root, { source, tag, fetched, lock, allowed, compare, fs });
  const image = remoteImage(root);
  applyPlan(root, plan, backups, fs);
  const replaced = plan.replaced ?? [];
  const placed = machineLines(tag, () => new Map([...fetched.kit].map(([path, entry]) => [path, entry.bytes])));
  return { result: 'updated', lines: [...summary(mode, lock, tag, plan.report, image), ...replacedLines(replaced), ...plan.notes, ...placed, ...seen.lines], replaced, err: [...renameLines(root, plan.renamed ?? []), ...hookLines(root, [...fetched.kit.keys()])] };
}

/** Removes the temp folder of a run and answers the line that names it when it stays. */
function removalLines(fs, staging) {
  try {
    if (staging) fs.rmSync(staging, { recursive: true, force: true, maxRetries: 3 });
    return [];
  } catch (error) {
    return [`the temp folder ${staging} could not be removed (${error.code ?? error.message}): remove it by hand`];
  }
}

/** Runs one kit command in `cwd` and answers its exit code with the lines it printed; `executable` starts the installer of a tag it hands over to, and `fs` reads and writes the project in an update and removes the temp folder, replaced only by tests. */
export function runKit(argv, cwd = process.cwd(), { executable, fs = nodeFs } = {}) {
  let command;
  try {
    command = parse(argv);
  } catch (error) {
    return { code: 2, out: [], err: usageLines(error) };
  }
  const seen = { from: null, notCompared: null, lines: [] };
  const printed = ({ lines, ...answer }) => (command.flags.includes('--json') ? [documentLine({ ...answer, from: seen.from, to: command.ref, notCompared: seen.notCompared, lines })] : lines);
  let staging = null;
  const makeStaging = () => (staging = mkdtempSync(join(tmpdir(), 'autopilot-kit-')));
  const answered = () => {
    try {
      const { handed, err, ...answer } = carryOut(command, { cwd, executable, fs, seen, makeStaging });
      return handed ?? { code: 0, out: printed(answer), err };
    } catch (error) {
      return { code: 1, out: printed({ ...stopped(error), lines: seen.lines }), err: failureLines(command.mode, error) };
    }
  };
  const { code, out, err } = answered();
  return { code, out, err: [...err, ...removalLines(fs, staging)] };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { code, out, err } = runKit(process.argv.slice(2));
  if (out.length > 0) console.log(out.join('\n'));
  if (err.length > 0) console.error(err.join('\n'));
  process.exitCode = code;
}
