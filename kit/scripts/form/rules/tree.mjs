// A sandbox repository for the form check tests: the files of the cases, committed, with a configuration whose form section the test chooses.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { committedRepo, sandboxConfig } from '../../autopilot/test/config/support.mjs';
import { CONFIG_FILE, OWN_ROOT } from './own-config.mjs';

export const CHECK = join(OWN_ROOT, 'scripts', 'check-repo-form.mjs');

const RUSSIAN = '\u041f\u0440\u0438\u0432\u0435\u0442';
export const lines = (count) => `${Array.from({ length: count }, (_, index) => `line ${index + 1}`).join('\n')}\n`;
const numbered = (folder, count) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`${folder}f${index + 1}.md`, 'x\n']));

export const CASE_FILES = {
  'docs/a.md': lines(351),
  'docs/edge.md': lines(350),
  'app/lib/a.dart': `// ${RUSSIAN}\n`,
  'docs/b.md': 'a \u2014 b\n',
  'docs/c.md': `see #${123}\n`,
  'app/pubspec.lock': lines(400),
  'app/lib/l10n/app_ru.arb': `{ "hello": "${RUSSIAN}" }\n`,
  ...numbered('docs/x/', 8),
  ...numbered('supabase/migrations/', 8),
};

export function sandboxTree(form, { board = true, files = {}, standing = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'form-tree-'));
  const given = sandboxConfig();
  const config = { ...given, ...(board ? {} : { project: { owner: given.project.owner } }), ...(form === undefined ? {} : { form }) };
  committedRepo(root, { ...(standing ? CASE_FILES : {}), ...files, [CONFIG_FILE]: JSON.stringify(config, null, 2) });
  return { root, remove: () => rmSync(root, { recursive: true, force: true }) };
}
