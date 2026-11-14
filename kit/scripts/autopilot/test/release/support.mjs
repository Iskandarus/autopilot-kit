// The release tests' world: the kit repository's committed HEAD as a bare clone tagged v0-test, a sample project, and the real kit command run on it.

import { TEMP } from '../support/temp.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const KIT_FOLDER = join(HERE, '..', '..', '..', '..');
const KIT_CLI = join(KIT_FOLDER, 'scripts', 'autopilot', 'kit', 'kit.mjs');

export const TAG = 'v0-test';
export const LOCK_FILE = 'autopilot-kit.lock.json';

export { TEMP };

export const git = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export const PROJECT_FILES = {
  'CLAUDE.md': '# The sample project\n',
  '.claude/agents/backend.md': '# Backend\n',
  'autopilot.config.json': `${JSON.stringify({
    repository: 'sample/python-service',
    project: { owner: 'sample', number: 1 },
    service: { urlVariable: 'SAMPLE_URL', tokenVariable: 'SAMPLE_TOKEN' },
    roles: { backend: { folders: ['api/'], description: 'Works in api/ on the service' } },
    checks: { form: { name: 'check-repo-form', run: ['node', 'scripts/check-repo-form.mjs'] }, areas: [{ folder: 'api', paths: ['api/'], checks: [{ run: ['ruff', 'check', '.'] }, { run: ['pytest', '-q'] }] }] },
    testCases: { folders: ['api/tests/'] },
    deviceCheck: { kind: 'none' },
    worktrees: { folder: '../sample-wt' },
  }, null, 2)}\n`,
};

/** A bare clone of the kit repository's committed HEAD, tagged `v0-test`, and its file URL. */
export function releaseSource() {
  const bare = join(mkdtempSync(join(TEMP, 'release-source-')), 'kit.git');
  git(['clone', '-q', '--bare', '--no-local', pathToFileURL(git(['rev-parse', '--show-toplevel'], KIT_FOLDER).trim()).href, bare], TEMP);
  git(['tag', TAG, 'HEAD'], bare);
  return { bare, url: pathToFileURL(bare).href };
}

export function sampleProject() {
  const root = join(mkdtempSync(join(TEMP, 'release-project-')), 'project');
  for (const [path, text] of Object.entries(PROJECT_FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git(['init', '-q'], root);
  git(['add', '-A'], root);
  git(['commit', '-q', '-m', 'init'], root);
  return root;
}

export function install(root, url) {
  const result = spawnSync(process.execPath, [KIT_CLI, 'install', '--from', url, '--ref', TAG, '--project', root], { encoding: 'utf8', windowsHide: true });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

export const lockOf = (root) => JSON.parse(readFileSync(join(root, LOCK_FILE), 'utf8'));

export const bytesOf = (root, path) => readFileSync(join(root, path));

/** The blob of `path` as the bare source holds it. */
export const sourceBlob = (bare, path) => execFileSync('git', ['cat-file', 'blob', `${TAG}:kit/${path}`], { cwd: bare, maxBuffer: 64 * 1024 * 1024 });
