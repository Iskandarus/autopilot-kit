import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { kitTree } from '../description/checker/tree.mjs';
import { copyWithoutGit } from '../release/source/copy.mjs';
import { VARIABLE } from './support.mjs';

const OWN_FOLDER = 'scripts/autopilot/runtime/claude-code/';
const copy = copyWithoutGit();

after(() => copy.remove());

/** The shipped files of the kit under `root`, documentation aside, that hold the name of the variable. */
function holders(root) {
  const tree = kitTree(root);
  return [...tree.kit.keys(), ...tree.seeds.keys()].filter((path) => !path.endsWith('.md') && tree.read(path).includes(VARIABLE));
}

test('TC-runtime-session-05 only the code of Claude Code holds the name of its session variable', () => {
  const found = holders();

  assert.ok(found.length > 0);
  assert.deepEqual(found.filter((path) => !path.startsWith(OWN_FOLDER)), []);
});

test('TC-runtime-session-05 the search reports another module that holds it', () => {
  const planted = 'scripts/autopilot/run/continue.mjs';
  appendFileSync(join(copy.root, 'kit', planted), `\nexport const planted = process.env.${VARIABLE};\n`);

  assert.deepEqual(holders(copy.root).filter((path) => !path.startsWith(OWN_FOLDER)), [planted]);
});
