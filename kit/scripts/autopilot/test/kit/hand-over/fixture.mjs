// The hand-over's world: a kit source at file:// built from the working tree with the tags h1, h0, h1-old, hs, hs-old, hs-plain, hn, hb, hm and hm2, and a project at h0 to copy.

import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readTag } from '../../../kit/source.mjs';
import { copyWithoutGit } from '../../release/source/copy.mjs';
import { repositoryOfFiles } from '../../release/source/files-repository.mjs';
import { commitAll, sampleProject } from '../support.mjs';

export { TEMP };

export const KIT_AGENT = '.claude/agents/autopilot-read-only.md';
export const INSTALLER = 'scripts/autopilot/kit/kit.mjs';
export const WORKTREE_CLI = fileURLToPath(new URL('../../../kit/kit.mjs', import.meta.url));

const PLAN = 'scripts/autopilot/kit/plan.mjs';
const MARKER = 'scripts/autopilot/kit/hand-over/contract.json';
const SHIPPED_OWNED = '[...kit.keys()].filter(owns)';
const SHIPPED_OWNED_BEFORE = '[...kit.keys()].filter((path) => path === KIT_AGENT || owns(path))';
const MANIFEST = 'autopilot-kit.json';
const FIXED_DATE = { GIT_AUTHOR_DATE: '946684800 +0000', GIT_COMMITTER_DATE: '946684800 +0000' };

const STUB = [
  "import { createHash } from 'node:crypto';",
  "import { readFileSync } from 'node:fs';",
  'const entry = process.argv[1];',
  "const seen = { args: process.argv.slice(2), entry, entrySha256: createHash('sha256').update(readFileSync(entry)).digest('hex'), execArgv: process.execArgv, cwd: process.cwd(), env: { ...process.env } };",
  'process.stdout.write(`${JSON.stringify(seen)}\\n`);',
  "process.stderr.write('stub stderr\\n');",
  'process.exitCode = 3;',
  '',
].join('\n');

const WRAPPER = [
  "import { execFileSync, spawnSync } from 'node:child_process';",
  "import { fileURLToPath } from 'node:url';",
  'const args = process.argv.slice(2);',
  "const bare = fileURLToPath(args[args.indexOf('--from') + 1]);",
  "const moved = execFileSync('git', ['rev-parse', 'refs/tags/hm2^{commit}'], { cwd: bare, encoding: 'utf8' }).trim();",
  "execFileSync('git', ['update-ref', 'refs/tags/hm', moved], { cwd: bare });",
  "const installer = spawnSync(process.execPath, [fileURLToPath(new URL('./installer.mjs', import.meta.url)), ...args], { stdio: 'inherit' });",
  'process.exitCode = installer.status ?? 1;',
  '',
].join('\n');

const gitIn = (bare, args, input) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: bare, input, encoding: 'utf8', env: { ...process.env, ...FIXED_DATE }, maxBuffer: 64 * 1024 * 1024 }).trim();

function treeWith(bare, tree, [name, ...rest], blob) {
  const listing = gitIn(bare, ['ls-tree', '-z', tree]).split('\0').filter(Boolean);
  const named = (line) => line.slice(line.indexOf('\t') + 1) === name;
  const kept = listing.filter((line) => !named(line));
  const entry = rest.length > 0 ? `040000 tree ${treeWith(bare, listing.find(named).split(/[ \t]/)[2], rest, blob)}` : blob && `100644 blob ${blob}`;
  return gitIn(bare, ['mktree', '-z'], [...kept, ...(entry ? [`${entry}\t${name}`] : []), ''].join('\0'));
}

/** Tags `name` at a commit of `base`'s tree with each path of `changes` (relative to the source root) set to a blob id, or taken out for null. */
function tagged(bare, name, base, changes = {}) {
  let tree = gitIn(bare, ['rev-parse', `${base}^{tree}`]);
  for (const [path, blob] of Object.entries(changes)) tree = treeWith(bare, tree, path.split('/'), blob);
  gitIn(bare, ['update-ref', `refs/tags/${name}`, gitIn(bare, ['commit-tree', tree, '-m', name])]);
}

const kitPath = (path) => `kit/${path}`;

function buildSource() {
  const copy = copyWithoutGit();
  let bare;
  try {
    bare = repositoryOfFiles(copy.root);
  } finally {
    copy.remove();
  }
  const blob = (text) => gitIn(bare, ['hash-object', '-w', '--stdin'], text);
  const text = (tag, path) => gitIn(bare, ['cat-file', 'blob', `${tag}:${path}`]);
  gitIn(bare, ['update-ref', 'refs/tags/h1', 'refs/heads/main']);
  const plan = text('h1', kitPath(PLAN));
  assert.ok(plan.includes(SHIPPED_OWNED), 'the installer of h1 asks what the project owns of the files a tag ships');
  const manifest = JSON.parse(text('h1', MANIFEST));
  assert.ok(manifest.files.includes(KIT_AGENT), 'h1 ships the kit agent');
  const h0Manifest = `${JSON.stringify({ ...manifest, files: manifest.files.filter((path) => path !== KIT_AGENT) })}\n`;
  tagged(bare, 'h0', 'h1', { [kitPath(PLAN)]: blob(`${plan.replace(SHIPPED_OWNED, SHIPPED_OWNED_BEFORE)}\n`), [MANIFEST]: blob(h0Manifest) });
  const stub = blob(STUB);
  tagged(bare, 'h1-old', 'h1', { [kitPath(MARKER)]: null });
  tagged(bare, 'hs', 'h1', { [kitPath(INSTALLER)]: stub });
  tagged(bare, 'hs-old', 'h0', { [kitPath(INSTALLER)]: stub, [kitPath(MARKER)]: null });
  const { options, ...plainContract } = JSON.parse(text('h1', kitPath(MARKER)));
  tagged(bare, 'hs-plain', 'hs', { [kitPath(MARKER)]: blob(`${JSON.stringify(plainContract)}\n`) });
  tagged(bare, 'hn', 'h1', { [kitPath(INSTALLER)]: null });
  tagged(bare, 'hb', 'h1', { [kitPath(INSTALLER)]: blob("throw new Error('boom from hb');\n") });
  tagged(bare, 'hm2', 'hs');
  tagged(bare, 'hm', 'h1', { [kitPath(INSTALLER)]: blob(WRAPPER), [kitPath('scripts/autopilot/kit/installer.mjs')]: gitIn(bare, ['rev-parse', `h1:${kitPath(INSTALLER)}`]) });
  return { bare, url: pathToFileURL(bare).href };
}

export const source = buildSource();

/** The bytes of `path` of the kit as the tag holds them. */
export const blobOf = (tag, path) => execFileSync('git', ['cat-file', 'blob', `${tag}:${kitPath(path)}`], { cwd: source.bare, maxBuffer: 64 * 1024 * 1024 });

export const commitOf = (tag) => gitIn(source.bare, ['rev-parse', `refs/tags/${tag}^{commit}`]);

/** How many kit files the tag ships, by the kit's own reading of it. */
export function kitFileCount(tag) {
  const folder = mkdtempSync(join(TEMP, 'count-'));
  try {
    return readTag(source.url, tag, folder).kit.size;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Runs a kit CLI with `args` in `cwd` and answers its code, stdout and stderr. */
export function cli(entry, args, { cwd, env = process.env } = {}) {
  const result = spawnSync(process.execPath, [entry, ...args], { cwd, env, encoding: 'utf8', windowsHide: true });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

export const projectCli = (root) => join(root, INSTALLER);

/** A committed sample project with the kit installed at `tag` by the working tree's installer. */
export function installedProject(tag) {
  const root = sampleProject();
  const install = cli(WORKTREE_CLI, ['install', '--from', source.url, '--ref', tag], { cwd: root });
  assert.equal(install.code, 0, install.stderr);
  commitAll(root, `install the kit at ${tag}`);
  return root;
}

const atH0 = installedProject('h0');

/** A copy of the committed project at h0, in a folder named `name`. */
export function projectAtH0(name = 'project') {
  const root = join(mkdtempSync(join(TEMP, 'kit-project-')), name);
  cpSync(atH0, root, { recursive: true });
  return root;
}

export const tempListing = () => readdirSync(TEMP).sort();

export const linesOf = (text) => text.trimEnd().split(/\r?\n/);
