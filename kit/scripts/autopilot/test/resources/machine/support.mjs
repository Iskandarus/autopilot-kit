// The machine command tests' world: a kit source whose tags carry this checkout's scripts/autopilot/ tree, projects to install it into and a machine folder of its own per test.

import { TEMP } from '../../support/sandbox.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { commitAll, run, sampleProject, snapshot } from '../../kit/support.mjs';

export { TEMP, sampleProject, snapshot };

const SCRIPTS = fileURLToPath(new URL('../../../', import.meta.url));
const KIT_CLI = join(SCRIPTS, 'kit', 'kit.mjs');
export const CHECKOUT_COMMAND = join(SCRIPTS, 'resources', 'resources.mjs');

export const MANIFEST = { root: 'kit/', files: ['scripts/autopilot/'], exclude: ['scripts/autopilot/test/', 'scripts/autopilot/live/'] };
export const QUEUE = 'scripts/autopilot/resources/queue.mjs';
export const DROPPED_IN_V12 = 'scripts/autopilot/newer-kit/notice.mjs';
export const OWNER_FILES = { 'leftovers.mjs': '// the owner ledger\n', 'history.mjs': '// the owner history\n', 'common.mjs': '// the owner common\n', 'watch.mjs': '// the owner watch\n' };

process.env.AUTOPILOT_RESOURCES_DIR = join(TEMP, 'machine');

function treeFiles(folder = SCRIPTS) {
  const files = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    const name = relative(SCRIPTS, path).split(sep).join('/');
    if (entry.isDirectory() && name !== 'test' && name !== 'live') files.push(...treeFiles(path));
    else if (entry.isFile() && !name.endsWith('.test.mjs')) files.push(name);
  }
  return files;
}

function writeTree(work, files) {
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(work, 'kit', path)), { recursive: true });
    writeFileSync(join(work, 'kit', path), bytes);
  }
}

/** The bytes of every file of this checkout's scripts/autopilot/ tree a tag ships, keyed by its path in a project. */
export const checkoutTree = () => Object.fromEntries(treeFiles().map((name) => [`scripts/autopilot/${name}`, readFileSync(join(SCRIPTS, name))]));

/** A bare source at `file://` with v10 (no queue command), v11 (this checkout) and v12 (queue.mjs changed, one module dropped). */
export function checkoutSource() {
  const work = mkdtempSync(join(TEMP, 'machine-work-'));
  run(['init', '-q'], work);
  writeFileSync(join(work, 'autopilot-kit.json'), JSON.stringify(MANIFEST));
  const tree = checkoutTree();
  const withoutCommand = { ...tree };
  delete withoutCommand['scripts/autopilot/resources/resources.mjs'];
  writeTree(work, withoutCommand);
  commitAll(work, 'v10');
  run(['tag', 'v10'], work);
  writeTree(work, tree);
  commitAll(work, 'v11');
  run(['tag', 'v11'], work);
  const queueV12 = Buffer.concat([tree[QUEUE], Buffer.from('export const QUEUE_RELEASE = 12;\n')]);
  writeTree(work, { [QUEUE]: queueV12 });
  rmSync(join(work, 'kit', DROPPED_IN_V12));
  commitAll(work, 'v12');
  run(['tag', 'v12'], work);
  const bare = join(mkdtempSync(join(TEMP, 'machine-source-')), 'kit.git');
  run(['clone', '-q', '--bare', work, bare], TEMP);
  return { url: pathToFileURL(bare).href, tree, queueV12 };
}

/** A fresh machine folder: its `resources/` folder, the entry of the copy and its stamp. */
export function machine() {
  const root = mkdtempSync(join(TEMP, 'machine-'));
  const dir = join(root, 'resources');
  return { root, dir, entry: join(dir, 'resources.mjs'), stamp: join(dir, 'autopilot-kit', 'stamp.json') };
}

export const stampOf = (place) => JSON.parse(readFileSync(place.stamp, 'utf8'));

/** Runs this checkout's kit command in `root` with the machine folder of `place`. */
export function kitWith(place, root, ...args) {
  const result = spawnSync(process.execPath, [KIT_CLI, ...args], { cwd: root, encoding: 'utf8', windowsHide: true, env: { ...process.env, AUTOPILOT_RESOURCES_DIR: place.root } });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, lines: result.stdout.split(/\r?\n/).filter(Boolean) };
}

/** A project installed at `tag` from `source`, with the copy placed in `place`. */
export function installed(place, source, tag = 'v11') {
  const root = sampleProject();
  const result = kitWith(place, root, 'install', '--from', source.url, '--ref', tag, '--project', root);
  if (result.code !== 0) throw new Error(`install failed: ${result.stderr}`);
  return { root, result };
}

/** Runs `node <script> ...args` in `cwd` with `env` added and answers its exit code and output. */
export function node(script, args, { cwd, env = {} }) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env } });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

export const placedLine = (tag, place) => `machine command placed ${tag}: ${place.entry}`;

export const fileBytes = (path) => (existsSync(path) ? readFileSync(path) : null);
