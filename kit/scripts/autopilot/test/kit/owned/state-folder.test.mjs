import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import * as nodeFs from 'node:fs';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { applyPlan } from '../../../kit/apply.mjs';
import { failureLines } from '../../../kit/kit.mjs';
import { planInstall } from '../../../kit/plan.mjs';
import { readTag } from '../../../kit/source.mjs';
import { writeFiles } from '../../config/support.mjs';
import { LOCK_FILE, PROJECT_FILES, commitAll, kit, kitSource, lockOf, porcelain, read, run, sampleProject, snapshot } from '../support.mjs';

const IGNORED = 'ignored .autopilot/ in .gitignore';
const EMPTY_CONFIG = join(TEMP, 'empty.gitconfig');
const EMPTY_HOME = join(TEMP, 'empty-config-home');
const MACHINE_EXCLUDES = join(TEMP, 'machine-excludes');
const EXCLUDING_CONFIG = join(TEMP, 'excluding.gitconfig');
const EXCLUDING_HOME = join(TEMP, 'excluding-config-home');

mkdirSync(EMPTY_HOME);
writeFileSync(EMPTY_CONFIG, '');
writeFileSync(MACHINE_EXCLUDES, '.autopilot/\n');
writeFileSync(EXCLUDING_CONFIG, `[core]\n\texcludesFile = ${MACHINE_EXCLUDES.replaceAll('\\', '/')}\n`);
writeFiles(EXCLUDING_HOME, { 'git/ignore': '.autopilot/\n' });

const useMachine = ({ config = EMPTY_CONFIG, home = EMPTY_HOME } = {}) => Object.assign(process.env, { GIT_CONFIG_GLOBAL: config, XDG_CONFIG_HOME: home });

useMachine();
beforeEach(() => useMachine());

const source = kitSource();

const linesOf = (result) => result.stdout.trim().split(/\r?\n/);
const ignoredLines = (result) => linesOf(result).filter((line) => line.startsWith('ignored '));

function ran(root, ...args) {
  const result = kit(root, ...args);
  assert.equal(result.code, 0, result.stderr);
  return result;
}

const install = (root) => ran(root, 'install', '--from', source.url, '--ref', 'v1');

/** A project with the kit at v1 and no line for the state folder, as a kit older than that line left it. */
function installedByOlderKit() {
  const root = sampleProject();
  install(root);
  rmSync(join(root, '.gitignore'), { force: true });
  commitAll(root, 'install the kit at v1');
  return root;
}

test('TC-ignore-state-folder-01 install ignores the state folder, a state file leaves git status empty, and a second install changes nothing', () => {
  const root = sampleProject();

  const first = install(root);

  assert.equal(read(root, '.gitignore'), '.autopilot/\n');
  assert.deepEqual(ignoredLines(first), [IGNORED]);
  assert.equal('.gitignore' in lockOf(root).files, false);

  commitAll(root, 'install the kit at v1');
  writeFiles(root, { '.autopilot/field-values-Status.json': '{}\n' });
  assert.equal(run(['status', '--porcelain'], root), '');

  const second = install(root);

  assert.deepEqual(linesOf(second), ['already at v1']);
  assert.equal(read(root, '.gitignore'), '.autopilot/\n');
});

const otherLines = [
  { name: 'closed with LF', before: 'build/\n', after: 'build/\n.autopilot/\n' },
  { name: 'LF, last line open', before: 'build/', after: 'build/\n.autopilot/\n' },
  { name: 'closed with CRLF', before: 'build/\r\n*.so\r\n', after: 'build/\r\n*.so\r\n.autopilot/\r\n' },
  { name: 'CRLF, last line open', before: 'build/\r\n*.so', after: 'build/\r\n*.so\r\n.autopilot/\r\n' },
  { name: 'empty', before: '', after: '.autopilot/\n' },
];

for (const { name, before, after } of otherLines) {
  test(`TC-ignore-state-folder-02 install adds only the line to a .gitignore with other lines, in its own line end: ${name}`, () => {
    const root = sampleProject({ '.gitignore': before });

    const result = install(root);

    assert.equal(read(root, '.gitignore'), after);
    assert.deepEqual(ignoredLines(result), [IGNORED]);
  });
}

for (const rule of ['.autopilot/', '/.autopilot/', '.autopilot', '.autopilot/*']) {
  test(`TC-ignore-state-folder-03 a project whose root .gitignore ignores the folder keeps its bytes over install and update: ${rule}`, () => {
    const own = `build/\n${rule}\n`;
    const root = sampleProject({ '.gitignore': own });

    const installed = install(root);
    const afterInstall = read(root, '.gitignore');
    commitAll(root, 'install the kit at v1');
    const updated = ran(root, 'update', '--ref', 'v2');

    assert.equal(afterInstall, own);
    assert.equal(read(root, '.gitignore'), own);
    assert.deepEqual([...ignoredLines(installed), ...ignoredLines(updated)], []);
  });
}

const ignoredElsewhere = [
  { name: "the machine's excludes file", machine: { config: EXCLUDING_CONFIG } },
  { name: "the machine's default excludes file", machine: { home: EXCLUDING_HOME } },
  { name: '.git/info/exclude', files: { '.git/info/exclude': '.autopilot/\n' } },
  { name: '.autopilot/.gitignore', files: { '.autopilot/.gitignore': '*\n' } },
];

for (const { name, machine, files = {} } of ignoredElsewhere) {
  test(`TC-ignore-state-folder-03 a folder ignored only elsewhere gets the line once, at install: ${name}`, () => {
    useMachine(machine);
    const root = sampleProject();
    writeFiles(root, { ...files, '.autopilot/service.json': '{}\n' });
    assert.deepEqual(porcelain(root), []);

    const installed = install(root);
    commitAll(root, 'install the kit at v1');
    const updated = ran(root, 'update', '--ref', 'v2');

    assert.deepEqual(ignoredLines(installed), [IGNORED]);
    assert.deepEqual(ignoredLines(updated), []);
    assert.equal(read(root, '.gitignore'), '.autopilot/\n');
  });
}

test('TC-ignore-state-folder-03 a rule a later line takes back gets the line once, at the end', () => {
  const root = sampleProject({ '.gitignore': '.autopilot/\n!.autopilot/\n' });

  const installed = install(root);
  commitAll(root, 'install the kit at v1');
  const updated = ran(root, 'update', '--ref', 'v2');

  assert.deepEqual(ignoredLines(installed), [IGNORED]);
  assert.deepEqual(ignoredLines(updated), []);
  assert.equal(read(root, '.gitignore'), '.autopilot/\n!.autopilot/\n.autopilot/\n');
});

test('TC-ignore-state-folder-04 an update of a project an older kit installed adds the line once and names it', () => {
  const root = installedByOlderKit();

  const updated = ran(root, 'update', '--ref', 'v2');

  assert.deepEqual(ignoredLines(updated), [IGNORED]);
  assert.equal(read(root, '.gitignore'), '.autopilot/\n');
});

test('TC-ignore-state-folder-04 an update to the same tag adds the line, and run again prints only that it is at the tag', () => {
  const root = installedByOlderKit();

  assert.deepEqual(linesOf(ran(root, 'update', '--ref', 'v1')), ['already at v1', IGNORED]);
  assert.equal(read(root, '.gitignore'), '.autopilot/\n');
  assert.deepEqual(linesOf(ran(root, 'update', '--ref', 'v1')), ['already at v1']);
  assert.equal(read(root, '.gitignore'), '.autopilot/\n');
});

test('TC-ignore-state-folder-05 install refuses a .gitignore that is a folder and changes nothing', () => {
  const root = sampleProject({ '.gitignore/keep.txt': 'keep\n' });
  const before = snapshot(root);

  const result = kit(root, 'install', '--from', source.url, '--ref', 'v1');

  assert.equal(result.code, 1, result.stdout);
  assert.deepEqual(result.stderr.trim().split(/\r?\n/), ['kit: install refused, nothing changed:', '- .gitignore is a folder or lies under a file in the project']);
  assert.deepEqual(snapshot(root), before);
  assert.equal(existsSync(join(root, LOCK_FILE)), false);
});

function plannedInstall(root) {
  const fetched = readTag(source.url, 'v1', mkdtempSync(join(TEMP, 'kit-fetched-')));
  return planInstall(root, { source: source.url, tag: 'v1', fetched });
}

function diskFullAtLock(root) {
  const seen = {};
  const fs = {
    ...nodeFs,
    writeFileSync(path, ...rest) {
      if (path.startsWith(join(root, LOCK_FILE))) {
        seen.ignoreFile = read(root, '.gitignore');
        throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      }
      return nodeFs.writeFileSync(path, ...rest);
    },
  };
  return { fs, seen };
}

const beforeTheFailure = [
  { name: 'old bytes', files: { '.gitignore': 'build/\r\n*.so' }, written: 'build/\r\n*.so\r\n.autopilot/\r\n' },
  { name: 'no file before', files: {}, written: '.autopilot/\n' },
];

for (const { name, files, written } of beforeTheFailure) {
  test(`TC-ignore-state-folder-05 a change that fails with ENOSPC at the lock puts .gitignore back: ${name}`, () => {
    const root = sampleProject(files);
    const before = snapshot(root);
    const plan = plannedInstall(root);
    const { fs, seen } = diskFullAtLock(root);

    assert.throws(() => applyPlan(root, plan, mkdtempSync(join(TEMP, 'kit-backups-')), fs), { code: 'ENOSPC' });

    assert.equal(seen.ignoreFile, written);
    assert.deepEqual(snapshot(root), before);
  });
}

const changedMeanwhile = [
  { name: 'edited', files: { '.gitignore': 'build/\n' }, change: (file) => writeFileSync(file, 'build/\n*.so\n') },
  { name: 'created', files: {}, change: (file) => writeFileSync(file, '*.so\n') },
  { name: 'created empty', files: {}, change: (file) => writeFileSync(file, '') },
  { name: 'removed', files: { '.gitignore': 'build/\n' }, change: (file) => rmSync(file) },
];

for (const { name, files, change } of changedMeanwhile) {
  test(`a .gitignore ${name} between the plan and the write stays as it is, and the run fails and changes nothing`, () => {
    const root = sampleProject(files);
    const plan = plannedInstall(root);
    change(join(root, '.gitignore'));
    const before = snapshot(root);
    let failure;

    try {
      applyPlan(root, plan, mkdtempSync(join(TEMP, 'kit-backups-')));
    } catch (error) {
      failure = error;
    }

    assert.deepEqual(snapshot(root), before);
    assert.deepEqual(failureLines('install', failure), ['kit: install failed and changed nothing: .gitignore changed while the kit ran: run the command again']);
  });
}

test('TC-ignore-state-folder-06 install names the state files git tracks and leaves them tracked and on disk', () => {
  const root = sampleProject({ '.autopilot/service.json': '{}\n' });

  const result = install(root);

  assert.deepEqual(ignoredLines(result), [IGNORED]);
  assert.equal(read(root, '.gitignore'), '.autopilot/\n');
  const named = linesOf(result).filter((line) => line.startsWith('.autopilot/ holds files git tracks'));
  assert.equal(named.length, 1, result.stdout);
  assert.ok(named[0].includes('.autopilot/service.json'), named[0]);
  assert.ok(named[0].includes('git rm -r --cached .autopilot'), named[0]);
  assert.equal(read(root, '.autopilot/service.json'), '{}\n');
  assert.equal(run(['ls-files', '--', '.autopilot'], root), '.autopilot/service.json\n');
});

test('a folder that is not a git repository gets the line by its text, once', () => {
  const root = join(mkdtempSync(join(TEMP, 'kit-plain-')), 'project');
  writeFiles(root, PROJECT_FILES);

  assert.deepEqual(ignoredLines(install(root)), [IGNORED]);
  assert.deepEqual(linesOf(install(root)), ['already at v1']);
  assert.equal(read(root, '.gitignore'), '.autopilot/\n');
});

test('a state folder that is a symlink, which git answers nothing about, gets the line once', () => {
  const root = sampleProject();
  symlinkSync(mkdtempSync(join(TEMP, 'kit-state-')), join(root, '.autopilot'), 'junction');

  assert.deepEqual(ignoredLines(install(root)), [IGNORED]);
  assert.deepEqual(linesOf(install(root)), ['already at v1']);
  assert.equal(read(root, '.gitignore'), '.autopilot/\n');
});
