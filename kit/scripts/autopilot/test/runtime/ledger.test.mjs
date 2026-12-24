import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../config/active.mjs';
import { ledgerPath } from '../../leftovers/ledger.mjs';
import { main } from '../../leftovers/leftovers.mjs';
import { noteLeftovers } from '../../run/handoff/leftovers.mjs';
import { emptyTemplate } from '../../run/sections.mjs';
import { steps } from '../../skill.mjs';
import { entry, exampleProject, ledgerEntries, ledgerText, leftover, writeLedger } from '../clean/ledger/support.mjs';
import { sandboxConfig, writeConfig } from '../config/support.mjs';
import { TEMP, folderWith, machine, repository, run } from '../leftovers/support.mjs';
import { FAKE, FAKE_VARIABLE, addFake, removeFake, restoreSession, sessionIs } from './support.mjs';

let project;

afterEach(() => {
  project?.restore();
  project = null;
  removeFake();
  restoreSession();
});

const clean = (...args) => steps.clean({ root: project.repos.root, now: Date.now() }, args);
const notKnown = (variable) => `the current session is not known: ${variable} is not set, so nothing of ${ledgerPath()} is listed`;

for (const id of [undefined, '']) {
  const state = id === undefined ? 'unset' : 'empty';

  test(`TC-runtime-session-04 with the variable ${state} clean lists and removes nothing of the ledger and names the variable`, async () => {
    project = exampleProject();
    writeLedger([entry(leftover(project, 'qa-old'))]);
    const before = ledgerText();
    sessionIs(id);

    for (const answer of [await clean(), await clean('--yes')]) {
      assert.equal(answer.ledgerReason, notKnown('CLAUDE_CODE_SESSION_ID'));
      assert.equal(answer.ledger, undefined);
    }
    assert.equal(ledgerText(), before);
  });

  test(`TC-runtime-session-04 with the variable ${state} leftovers add writes an entry with no session`, () => {
    const m = machine();

    const added = run(m.dir, ['add', folderWith('no-session', 1)], { CLAUDE_CODE_SESSION_ID: id });

    assert.equal(added.code, 0, added.err);
    assert.equal(m.read().length, 1);
    assert.equal(Object.hasOwn(m.read()[0], 'session'), false);
  });
}

test('TC-runtime-session-04 with no session id the handoff drops the gone entries of no session and leaves the rest', () => {
  project = exampleProject();
  const { session, ...loose } = entry(join(TEMP, 'gone-loose'));
  const other = entry(join(TEMP, 'gone-other'), { session });
  writeLedger([loose, other]);
  writeFileSync(project.journal, emptyTemplate('2026-10-16').replace('## This session\n', '## This session\n\n- did a thing\n'));
  sessionIs(undefined);

  assert.equal(noteLeftovers(project.journal), true);

  assert.deepEqual(ledgerEntries(), [other]);
});

test('TC-runtime-session-03 clean names the variable of the runtime the configuration names', async () => {
  project = exampleProject();
  writeLedger([entry(leftover(project, 'qa-old'))]);
  addFake({ session: '' });
  useConfig({ ...config(), runtime: FAKE });

  assert.equal((await clean()).ledgerReason, notKnown(FAKE_VARIABLE));
});

test('TC-runtime-session-03 leftovers takes the session from the runtime of the project it is called in, from a folder inside it too', () => {
  addFake();
  const m = machine();
  const { root } = repository('fake-runtime');
  writeConfig(root, { ...sandboxConfig(), runtime: FAKE });
  const inside = join(root, 'api');
  mkdirSync(inside);
  const path = folderWith('of-fake', 1);
  const env = { ...process.env, AUTOPILOT_RESOURCES_DIR: m.dir, CLAUDE_CODE_SESSION_ID: 'S1' };
  const command = (...args) => main(args, env, () => {}, () => {}, { cwd: inside });

  assert.deepEqual([command('add', path), command('done', path)], [0, 0]);

  const [written] = m.read();
  assert.deepEqual([written.path, written.session, written.refusal.by], [resolve(path), 'F1', 'F1']);
});

const FOLDERS = [
  ['with no autopilot.config.json and no repository', () => folderWith('nowhere', 1)],
  ['with no autopilot.config.json in a repository', () => repository('no-config').root],
  ['whose autopilot.config.json is not JSON', () => brokenProject('{')],
  ['whose autopilot.config.json names an unknown runtime', () => brokenProject({ ...sandboxConfig(), runtime: 'codex' })],
];

function brokenProject(value) {
  const { root } = repository('broken');
  writeConfig(root, value);
  return root;
}

for (const [name, folder] of FOLDERS) {
  test(`TC-runtime-session-06 leftovers add in a folder ${name} exits 0 and writes the session`, () => {
    const m = machine();

    const added = run(m.dir, ['add', folderWith('kept', 1)], { CLAUDE_CODE_SESSION_ID: 'sess-1' }, folder());

    assert.equal(added.code, 0, added.err);
    assert.equal(added.err, '');
    assert.equal(m.read()[0].session, 'sess-1');
  });
}
