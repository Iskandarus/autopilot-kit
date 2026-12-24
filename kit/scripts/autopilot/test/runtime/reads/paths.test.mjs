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
];
const copy = copyWithoutGit();

after(() => copy.remove());

/** The shipped modules of the kit under `root`, Claude Code's own aside, that build a path to a transcript. */
function builders(root) {
  const tree = kitTree(root);
  return [...tree.kit.keys()].filter((path) => path.endsWith('.mjs') && !path.startsWith(OWN_FOLDER) && BUILDERS.some((pattern) => pattern.test(tree.read(path))));
}

test('TC-runtime-agents-usage-06 no shipped module outside the code of Claude Code builds a path to a transcript', () => {
  assert.deepEqual(builders(), []);
});

for (const planted of [
  "join(projects, session, 'subagents')",
  "join(projects, session, 'tool-results')",
  "join(home, '.claude', 'projects', name)",
  '`${home}/.claude/projects/${name}`',
  '`${session}.jsonl`',
]) {
  test(`TC-runtime-agents-usage-06 the search reports ${planted}`, () => {
    const path = 'scripts/autopilot/run/continue.mjs';
    const file = join(copy.root, 'kit', path);
    const original = readFileSync(file, 'utf8');
    appendFileSync(file, `\nexport const planted = () => ${planted};\n`);

    try {
      assert.deepEqual(builders(copy.root), [path]);
    } finally {
      writeFileSync(file, original);
    }
  });
}
