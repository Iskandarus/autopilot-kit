import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { kitTree } from '../../description/checker/tree.mjs';
import { copyWithoutGit } from '../../release/source/copy.mjs';

const OWN_FOLDER = 'scripts/autopilot/runtime/claude-code/';
const BUILDERS = [
  /['"`/](subagents|tool-results)['"`/]/,
  /\.claude(['"`]\s*,\s*['"`]|\/|\\\\)projects/,
  /\$\{[\w.]*(session|sessionId)\}\.jsonl/i,
  /(tmpdir\(\)|\b\w*te?mp\w*)(\}\/|\s*,\s*['"`])claude['"`/]/i,
];
const FOLDER_IMPORT = /\b(import|export)\s*\{[^}]*\b(projectFolder|transcriptsFolder|projectsFolder|tempFolder)\b[^}]*\}\s*from\s*['"][^'"]*(claude-code\/[^'"]*|folders\.mjs)['"]/;
const RE_EXPORT = 'scripts/autopilot/analyze/read/folders.mjs';
const copy = copyWithoutGit();

after(() => copy.remove());

/** The shipped modules of the kit under `root`, Claude Code's own aside, that build a path to a transcript or a task output or take the folder of one. */
function builders(root) {
  const tree = kitTree(root);
  const breaks = (path, text) => BUILDERS.some((pattern) => pattern.test(text)) || (path !== RE_EXPORT && FOLDER_IMPORT.test(text));
  return [...tree.kit.keys()].filter((path) => path.endsWith('.mjs') && !path.startsWith(OWN_FOLDER) && breaks(path, tree.read(path)));
}

test('TC-runtime-agents-usage-06 no shipped module outside the code of Claude Code builds a path to a transcript or a task output', () => {
  assert.deepEqual(builders(), []);
});

const expression = (value) => `export const planted = () => ${value};`;

for (const planted of [
  "join(projects, session, 'subagents')",
  "join(projects, session, 'tool-results')",
  "join(home, '.claude', 'projects', name)",
  '`${home}/.claude/projects/${name}`',
  '`${session}.jsonl`',
  "join(tmpdir(), 'claude', name)",
  "join(temp, 'claude', name, session, 'tasks')",
  '`${tmpdir()}/claude/${name}`',
].map(expression).concat(
  "import { transcriptsFolder } from '../runtime/claude-code/folders.mjs';",
  "import { PLAIN_ID, projectsFolder as projects } from '../analyze/read/folders.mjs';",
  "import {\n  tempFolder,\n} from '../runtime/claude-code/folders.mjs';",
)) {
  test(`TC-runtime-agents-usage-06 the search reports ${planted}`, () => {
    const path = 'scripts/autopilot/run/continue.mjs';
    const file = join(copy.root, 'kit', path);
    const original = readFileSync(file, 'utf8');
    appendFileSync(file, `\n${planted}\n`);

    try {
      assert.deepEqual(builders(copy.root), [path]);
    } finally {
      writeFileSync(file, original);
    }
  });
}
