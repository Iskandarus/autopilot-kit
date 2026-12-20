// The kit tests' world: a kit source as a local bare repository with tags v1 to v5, a sample project, and the kit command run on it.

import { TEMP } from '../support/temp.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sandboxConfig, writeFiles } from '../config/support.mjs';

export { TEMP };

const KIT_CLI = fileURLToPath(new URL('../../kit/kit.mjs', import.meta.url));

export const LOCK_FILE = 'autopilot-kit.lock.json';

export const MANIFEST_V1 = { files: ['scripts/autopilot/', '.githooks/'], exclude: ['scripts/autopilot/test/'], seeds: ['.github/pull_request_template.md', 'docs/workflow/test-cases.md'] };

export const KIT_V1 = {
  'scripts/autopilot/gates.mjs': 'export const gates = 1;\n',
  'scripts/autopilot/skill.mjs': 'export const skill = 1;\n',
  'scripts/autopilot/dropped/old.mjs': 'export const old = 1;\n',
  '.githooks/commit-msg': '#!/bin/sh\nexit 0\n',
};

export const SEEDS = { '.github/pull_request_template.md': '## Kit template\n', 'docs/workflow/test-cases.md': '# Test cases of the kit\n' };

export const SOURCE_ONLY = { 'scripts/autopilot/gates.test.mjs': 'test\n', 'scripts/autopilot/test/support.mjs': 'support\n', 'README.md': '# The kit\n' };

export const KIT_V2 = { ...KIT_V1, 'scripts/autopilot/gates.mjs': 'export const gates = 2;\n', 'scripts/autopilot/run/next.mjs': 'export const next = 2;\n' };
delete KIT_V2['scripts/autopilot/dropped/old.mjs'];

export const PROJECT_FILES = {
  'autopilot.config.json': `${JSON.stringify(sandboxConfig(), null, 2)}\n`,
  '.claude/agents/backend.md': '# Backend\n',
  'CLAUDE.md': '# The project\n',
  '.github/pull_request_template.md': '## The project template\n',
};

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

export const run = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });

export function commitAll(root, message = 'change') {
  run(['add', '-A'], root);
  run(['commit', '-q', '--allow-empty', '-m', message], root);
}

export const TEAM_RECORD = '.claude/autopilot-team.lock.json';

/** Files of a team the creator writes, as v4 ships them with other bytes than the project's. */
export const TEAM_FILES_V4 = { '.claude/settings.json': '{ "kit": 4 }\n', 'docs/workflow/team.md': '# The team of the kit\n' };

/** A bare kit source at `file://` with v1, v2 (one change, one file added, one dropped), v3 (v2 shipping project-owned files), v4 (v2 shipping two team files) and v5 (v2 shipping the team record). */
export function kitSource() {
  const work = mkdtempSync(join(TEMP, 'kit-work-'));
  run(['init', '-q'], work);
  writeFiles(work, { 'autopilot-kit.json': JSON.stringify(MANIFEST_V1), ...KIT_V1, ...SEEDS, ...SOURCE_ONLY });
  run(['add', '-A'], work);
  run(['update-index', '--chmod=+x', '.githooks/commit-msg'], work);
  run(['commit', '-q', '-m', 'v1'], work);
  run(['tag', 'v1'], work);
  writeFiles(work, KIT_V2);
  rmSync(join(work, 'scripts/autopilot/dropped/old.mjs'));
  commitAll(work, 'v2');
  run(['tag', '-a', 'v2', '-m', 'v2'], work);
  writeFiles(work, { 'autopilot-kit.json': JSON.stringify({ ...MANIFEST_V1, files: [...MANIFEST_V1.files, 'autopilot.config.json', '.claude/agents/'] }), 'autopilot.config.json': '{}\n', '.claude/agents/backend.md': '# Kit backend\n' });
  commitAll(work, 'v3');
  run(['tag', 'v3'], work);
  for (const path of ['autopilot.config.json', '.claude/agents/backend.md']) rmSync(join(work, path));
  writeFiles(work, { 'autopilot-kit.json': JSON.stringify({ ...MANIFEST_V1, files: [...MANIFEST_V1.files, ...Object.keys(TEAM_FILES_V4)] }), ...TEAM_FILES_V4 });
  commitAll(work, 'v4');
  run(['tag', 'v4'], work);
  writeFiles(work, { 'autopilot-kit.json': JSON.stringify({ ...MANIFEST_V1, files: [...MANIFEST_V1.files, TEAM_RECORD] }), [TEAM_RECORD]: '{ "files": {} }\n' });
  for (const path of Object.keys(TEAM_FILES_V4)) rmSync(join(work, path));
  commitAll(work, 'v5');
  run(['tag', 'v5'], work);
  const bare = join(mkdtempSync(join(TEMP, 'kit-source-')), 'kit.git');
  run(['clone', '-q', '--bare', work, bare], TEMP);
  const commits = Object.fromEntries(['v1', 'v2', 'v3', 'v4', 'v5'].map((tag) => [tag, run(['rev-parse', `${tag}^{commit}`], work).trim()]));
  return { bare, url: pathToFileURL(bare).href, commits };
}

const gitIn = (bare, args, input) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: bare, input, encoding: 'utf8' }).trim();

function withEntry(bare, tree, [name, ...rest], mode, blob) {
  const listing = tree ? gitIn(bare, ['ls-tree', '-z', tree]).split('\0').filter(Boolean) : [];
  const named = (line) => line.slice(line.indexOf('\t') + 1) === name;
  const kept = listing.filter((line) => !named(line));
  if (rest.length === 0 && blob === null) return gitIn(bare, ['mktree', '-z'], [...kept, ''].join('\0'));
  const entry = rest.length === 0 ? `${mode} blob ${blob}` : `040000 tree ${withEntry(bare, listing.find(named)?.split(/[ \t]/)[2], rest, mode, blob)}`;
  return gitIn(bare, ['mktree', '-z'], [...kept, `${entry}\t${name}`, ''].join('\0'));
}

/** Tags in the bare source a commit of v1's tree with `entries` put in by plumbing, which takes paths and modes a commit from a work tree refuses; an entry with no text is taken out. */
export function tagCrafted(bare, tag, entries) {
  let tree = gitIn(bare, ['rev-parse', 'v1^{tree}']);
  for (const { path, mode = '100644', text } of entries) tree = withEntry(bare, tree, path.split('/'), mode, text === undefined ? null : gitIn(bare, ['hash-object', '-w', '--stdin'], text));
  gitIn(bare, ['update-ref', `refs/tags/${tag}`, gitIn(bare, ['commit-tree', tree, '-m', tag])]);
}

/** A committed sample project holding its configuration, an agent, CLAUDE.md and its own pull request template. */
export function sampleProject(extra = {}) {
  const root = join(mkdtempSync(join(TEMP, 'kit-project-')), 'project');
  writeFiles(root, { ...PROJECT_FILES, ...extra });
  run(['init', '-q'], root);
  commitAll(root, 'init');
  return root;
}

export function kit(root, ...args) {
  const result = spawnSync(process.execPath, [KIT_CLI, ...args], { cwd: root, encoding: 'utf8', windowsHide: true });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

export const read = (root, path) => readFileSync(join(root, path), 'utf8');

/** Every folder, link and file of the project outside .git, a file with its bytes. */
export function snapshot(root, folder = '') {
  const files = {};
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    const path = folder ? `${folder}/${entry.name}` : entry.name;
    if (path === '.git') continue;
    if (entry.isSymbolicLink()) files[path] = 'link';
    else if (entry.isDirectory()) Object.assign(files, { [`${path}/`]: 'folder' }, snapshot(root, path));
    else files[path] = readFileSync(join(root, path)).toString('base64');
  }
  return files;
}

export const porcelain = (root) => run(['status', '--porcelain', '--untracked-files=all'], root).split('\n').filter(Boolean).sort();

export const lockOf = (root) => JSON.parse(read(root, LOCK_FILE));

export const hashes = (files) => Object.fromEntries(Object.entries(files).map(([path, text]) => [path, sha256(text)]));
