// The configurations the configuration tests load: this repository's own and a temp project of another stack.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_FILE } from '../../config/load.mjs';

export const OWN_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

export const sandboxConfig = () => ({
  repository: 'example-owner/example-sandbox',
  project: { owner: 'example-owner', number: 3 },
  service: { urlVariable: 'AUTOPILOT_SANDBOX_URL', tokenVariable: 'AUTOPILOT_SANDBOX_TOKEN' },
  roles: { backend: { folders: ['api/'], description: 'Works in api/ on the service' }, docs: { folders: ['docs/'], description: 'Works on the docs' } },
  checks: {
    priority: 'normal',
    form: { name: 'check-repo-form', run: ['node', 'scripts/check-repo-form.mjs'] },
    areas: [{ folder: 'api', paths: ['api/'], checks: [{ run: ['ruff', 'check', '.'] }, { run: ['pytest', '-q'] }] }],
  },
  testCases: { folders: ['api/tests/'] },
  deviceCheck: { kind: 'none' },
  worktrees: { folder: '../sandbox-wt' },
});

export function writeFiles(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

export const writeConfig = (root, value) => writeFiles(root, { [CONFIG_FILE]: typeof value === 'string' ? value : JSON.stringify(value, null, 2) });

export function committedRepo(root, files) {
  writeFiles(root, files);
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init'], { cwd: root });
  return root;
}
