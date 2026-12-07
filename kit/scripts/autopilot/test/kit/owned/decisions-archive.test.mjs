import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { sandboxRun } from '../../journal/support.mjs';
import { commitAll, kit, kitSource, sampleProject, sha256 } from '../support.mjs';

void TEMP;
let run;

afterEach(() => run.close());

const source = kitSource();
const entries = (count) => Array.from({ length: count }, (_, index) => `- entry ${index + 1}\n`).join('');
const sized = (letter, bytes) => `- ${letter.repeat(bytes - 3)}\n`;

const OLD = {
  'common.md': `${entries(39)}- ${'p'.repeat(4096 - Buffer.byteLength(entries(39)) - 3)}\n`,
  'qa.md': sized('q', 4075),
  'lead.md': sized('l', 3957),
  'design.md': sized('d', 3920),
  'app.md': '- one\n- Never run flutter integration test on the emulator, it uninstalls the app\n',
};

const hashesIn = (folder) => Object.fromEntries(readdirSync(folder, { recursive: true }).map((name) => [name, (statSync(join(folder, name)).isDirectory() ? 'folder' : sha256(readFileSync(join(folder, name), 'utf8')))]));

test('TC-decisions-archive-05 an update of the kit keeps the decisions files of a project as they are, and the new code makes no archive on start or ask', async () => {
  run = await sandboxRun();
  const root = sampleProject();
  const decisions = join(run.folder, 'decisions');
  mkdirSync(decisions, { recursive: true });
  for (const [name, text] of Object.entries(OLD)) writeFileSync(join(decisions, name), text);
  assert.equal(Buffer.byteLength(OLD['common.md']), 4096);
  const before = hashesIn(decisions);

  assert.equal(kit(root, 'install', '--from', source.url, '--ref', 'v1').code, 0);
  commitAll(root, 'install the kit at v1');
  assert.equal(kit(root, 'update', '--ref', 'v2').code, 0);
  const started = await steps.start(run.context);
  const asked = await steps.ask(run.context, ['7012', 'May the flutter integration test run on the emulator?']);

  assert.deepEqual(started.decisions, [join(decisions, 'common.md'), join(decisions, 'lead.md')]);
  assert.equal(asked.ok, false);
  assert.equal(asked.decisions.length, 1);
  assert.deepEqual(hashesIn(decisions), before);
});
