import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { readNames, resolveName } from '../../live/part/imports.mjs';

const AUTOPILOT = join(import.meta.dirname, '..', '..');
const RELAY = /^(?:relay\/|relay-drivers\/|relay\.mjs$)/;
const NOT_A_STEP = /^(?:live|test)\/|\.test\.mjs$/;

const importsOf = (root, file) => readNames('javascript', readFileSync(join(root, file), 'utf8')).names
  .map((name) => resolveName('javascript', file, name))
  .filter((path) => path?.endsWith('.mjs'));

/** The files the scripts of the steps reach by their imports, and each import of a relay file among them as `<file> imports <relay file>`. */
function sessionSide(root) {
  const scripts = readdirSync(root, { recursive: true }).map((path) => path.replaceAll('\\', '/')).filter((path) => path.endsWith('.mjs'));
  const pending = scripts.filter((path) => !RELAY.test(path) && !NOT_A_STEP.test(path));
  const reached = new Set(pending);
  const relayImports = [];
  while (pending.length > 0) {
    const file = pending.pop();
    for (const target of importsOf(root, file)) {
      if (RELAY.test(target)) relayImports.push(`${file} imports ${target}`);
      else if (!reached.has(target) && existsSync(join(root, target))) {
        reached.add(target);
        pending.push(target);
      }
    }
  }
  return { reached, relayImports };
}

test('TC-session-side-folders-01 no script of the steps reaches a file of the relay by its imports', () => {
  const { reached, relayImports } = sessionSide(AUTOPILOT);

  assert.deepEqual(relayImports, []);
  for (const file of ['skill.mjs', 'entry/start.mjs', 'run/in-flight/recover.mjs', 'process-tree/table/processes.mjs']) assert.ok(reached.has(file), file);
});

for (const [form, line, relayFile] of [
  ['a static import', "import { warn } from './relay/limits/warn.mjs';", 'relay/limits/warn.mjs'],
  ['a dynamic import', "export const load = async () => await import('./relay/x.mjs');", 'relay/x.mjs'],
  ['a re-export', "export { a } from './relay/x.mjs';", 'relay/x.mjs'],
]) {
  test(`TC-session-side-folders-02 ${form} of a relay file behind another file is named with the file that holds it`, () => {
    const root = mkdtempSync(join(TEMP, 'session-side-'));
    const files = { 'steps.mjs': "import './middle.mjs';\n", 'middle.mjs': `${line}\n`, [relayFile]: 'export const a = 1;\n' };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }

    assert.deepEqual(sessionSide(root).relayImports, [`middle.mjs imports ${relayFile}`]);
  });
}
