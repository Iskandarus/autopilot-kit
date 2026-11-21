#!/usr/bin/env node
// The language and shape rules of the repository, as one check over the files git knows.
// Fails on a character past the configured code point, a task reference (#<n> or PHA-<n>),
// a file past the configured length and a folder past the configured file count; the limits,
// the exemptions and the owners are the form section of autopilot.config.json, and
// form/task-references.mjs says what counts as a task reference. A form section that does not
// fit stops the check with one line and the exit code 2. It also fails when the committed
// .claude/settings.json enables a plugin of the repository marketplace. Untracked scratch is
// invisible to it by design.
// Needs: node 18+ and git on PATH. Run it from anywhere inside the repository:
//   node scripts/check-repo-form.mjs

import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { characterFindings } from './form/characters.mjs';
import { CONFIG_FILE, ConfigError, loadConfig } from './autopilot/config/load.mjs';
import { exemptionOf, extensionOf, forbiddenDocsExtension, ownerOf } from './form/rules/exemptions.mjs';
import { taskReferences } from './form/task-references.mjs';
import { teamPluginFindings } from './team-plugin/enabled-team-plugins.mjs';

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.pdf', '.zip', '.jar',
  '.so', '.dll', '.a', '.dylib', '.ttf', '.otf', '.woff', '.woff2', '.keystore', '.jks',
]);

function repoRoot() {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
}

function trackedFiles(root) {
  const raw = execFileSync('git', ['-C', root, 'ls-files', '-z'], { maxBuffer: 1 << 28 });
  return raw.toString('utf8').split('\0').filter((line) => line.length > 0);
}

function readText(root, file) {
  const absolute = `${root}/${file}`;
  try {
    statSync(absolute);
  } catch {
    return { missing: true };
  }
  if (BINARY_EXTENSIONS.has(extensionOf(file))) return { binary: true };
  const bytes = readFileSync(absolute);
  if (bytes.includes(0)) return { binary: true };
  return { text: bytes.toString('utf8') };
}

function lineCount(text) {
  const lines = text.split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines.length;
}

function readJson(root, file) {
  try {
    return JSON.parse(readFileSync(`${root}/${file}`, 'utf8'));
  } catch {
    return null;
  }
}

function committedTeamPluginFindings(root) {
  const marketplace = readJson(root, '.claude-plugin/marketplace.json');
  const settings = readJson(root, '.claude/settings.json');
  return teamPluginFindings('.claude/settings.json', settings, marketplace);
}

function formRules(root) {
  try {
    const { form } = loadConfig(root, { boardToCome: true });
    if (!form) throw new ConfigError(`${CONFIG_FILE}: form is missing.`);
    return form;
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    console.error(error.message);
    process.exit(2);
  }
}

function report(title, findings, limit) {
  console.log('');
  console.log(`== ${title}`);
  if (findings.length === 0) {
    console.log('clean');
    return;
  }
  for (const finding of findings.slice(0, limit)) console.log(finding);
  if (findings.length > limit) console.log(`... and ${findings.length - limit} more`);
}

function docsSectionTitle(docs) {
  const kinds = docs.forbiddenExtensions.map((extension) => extension.slice(1).toUpperCase());
  return `${kinds.join(', ')} files forbidden in ${docs.folder}`;
}

const root = repoRoot();
const form = formRules(root);
const MAX_LINES = form.maxFileLines;
const MAX_FILES_PER_FOLDER = form.maxFilesPerFolder;
const exemption = (file, rule) => exemptionOf(form, file, rule);
const files = trackedFiles(root);
const commit = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();

const asciiFindings = [];
const taskFindings = [];
const lengthFindings = [];
const docsFindings = [];
const skipped = [];
const folderCounts = new Map();
const owners = new Set();

for (const file of files) {
  const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '.';
  folderCounts.set(folder, (folderCounts.get(folder) ?? 0) + 1);

  const content = readText(root, file);
  if (content.missing) {
    skipped.push(`${file} (in the index, not on disk)`);
    continue;
  }
  if (forbiddenDocsExtension(form, file)) {
    docsFindings.push(`${file}`);
    owners.add(ownerOf(form, file));
  }
  if (content.binary) continue;

  if (!exemption(file, 'non-ascii')) {
    const hits = characterFindings(file, content.text, { maxCodePoint: form.maxCodePoint });
    if (hits.length > 0) {
      asciiFindings.push(...hits);
      owners.add(ownerOf(form, file));
    }
  }
  if (!exemption(file, 'task-ref')) {
    const hits = taskReferences(file, content.text);
    if (hits.length > 0) {
      taskFindings.push(...hits);
      owners.add(ownerOf(form, file));
    }
  }
  if (!exemption(file, 'file-length')) {
    const lines = lineCount(content.text);
    if (lines > MAX_LINES) {
      lengthFindings.push(`${file} ${lines} lines (ceiling ${MAX_LINES})`);
      owners.add(ownerOf(form, file));
    }
  }
}

const teamFindings = committedTeamPluginFindings(root);

const folderFindings = [];
for (const [folder, count] of [...folderCounts].sort()) {
  if (count <= MAX_FILES_PER_FOLDER) continue;
  if (exemption(`${folder}/`, 'folder-size')) continue;
  folderFindings.push(`${folder}/ ${count} files (ceiling ${MAX_FILES_PER_FOLDER})`);
  owners.add(ownerOf(form, `${folder}/`));
}

console.log(`repo form check, commit ${commit}, ${files.length} files known to git`);
if (skipped.length > 0) report('skipped', skipped, 20);
report('non-ASCII characters (first three per file)', asciiFindings, 40);
report('task references (#<n>, PHA-<n>)', taskFindings, 40);
report(`files past ${MAX_LINES} lines`, lengthFindings, 40);
report(`folders past ${MAX_FILES_PER_FOLDER} files`, folderFindings, 40);
report('team plugins enabled in the committed settings', teamFindings, 40);
if (form.docs.forbiddenExtensions.length > 0) report(docsSectionTitle(form.docs), docsFindings, 40);

const total = asciiFindings.length + taskFindings.length + lengthFindings.length + folderFindings.length + docsFindings.length + teamFindings.length;
console.log('');
if (total === 0) {
  console.log('Repo form is clean.');
  process.exit(0);
}
console.log(`FAILED: repo form, ${total} finding(s).`);
console.log(`Owners of the files above: ${[...owners].sort().join(', ')}.`);
console.log(`Exceptions live in the form section of ${CONFIG_FILE}, each with its reason.`);
process.exit(1);
